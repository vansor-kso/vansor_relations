<?php
declare(strict_types=1);

/** Prove linked CSV/JSON mindmap imports persist new, connected identities in a disposable runtime. */
$server = realpath($argv[1] ?? '');
if ($server === false || !is_file(dirname($server) . '/server-download.json') || !isset($argv[2], $argv[3])) {
    fwrite(STDERR, "Usage: php mindmap-import.php DISPOSABLE_NEXTCLOUD planned-mindmaps.json report.json\n");
    exit(2);
}
define('OC_CONSOLE', 1);
require $server . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\App\IAppManager;
use OCP\IDBConnection;
use OCP\IRequest;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

$batches = json_decode(file_get_contents($argv[2]), true, 64, JSON_THROW_ON_ERROR);
check(count($batches) === 2, 'Expected one CSV-planned batch and one JSON-planned batch.');
$session = Server::get(IUserSession::class); $previousUser = $session->getUser();
$user = Server::get(IUserManager::class)->get('admin');
check($user !== null, 'Disposable runtime requires its admin fixture user.');
$session->setUser($user);
Server::get(IAppManager::class)->loadApp('vansor_relations');
$db = Server::get(IDBConnection::class); $repo = new Repository($db); $checks = []; $createdTotal = 0;
$db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Mindmap import fixture ' . bin2hex(random_bytes(6)), 'admin', []);
    $request = clone Server::get(IRequest::class);
    $property = new ReflectionProperty($request, 'items'); $requestItems = $property->getValue($request);
    $requestItems['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $property->setValue($request, $requestItems);
    $workspaces = clone Server::get(WorkspaceService::class);
    (new ReflectionProperty($workspaces, 'request'))->setValue($workspaces, $request); $workspaces->invalidate();
    $service = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
    foreach ($batches as $batch) {
        $rows = $batch['records']; $before = $repo->countRecords($workspaceId);
        check(count($rows) === 4, 'Expected organisation, person, relationship and saved view.');
        $preview = $service->previewImport($rows);
        check($preview['valid'] && $preview['counts']['valid'] === 4 && $preview['counts']['invalid'] === 0, 'Native preview rejected a named-map batch: ' . json_encode($preview));
        check($repo->countRecords($workspaceId) === $before, 'Preview created records.');
        $committed = $service->commitImport($rows, true);
        check($committed['created'] === 4 && count($committed['ids']) === 4, 'Commit did not create all named-map records.');
        $created = [];
        foreach ($committed['ids'] as $id) { $record = $service->fresh($id); $created[$record['kind']] = $record; }
        check(array_intersect($committed['ids'], array_column($rows, 'id')) === [], 'Source IDs were reused as destination identities.');
        $expectedMembers = [$created['organization']['id'], $created['person']['id']]; sort($expectedMembers);
        $actualMembers = $created['view']['data']['relatedIds']; sort($actualMembers);
        check($actualMembers === $expectedMembers, 'Saved mindmap membership did not point to the created stakeholders.');
        check($created['person']['data']['organizationId'] === $created['organization']['id'], 'Person organisation link was not remapped.');
        check($created['relationship']['data']['sourceId'] === $created['person']['id'] && $created['relationship']['data']['targetId'] === $created['organization']['id'], 'Explicit relationship endpoints were not remapped.');
        $sourceView = array_values(array_filter($rows, static fn(array $row): bool => $row['kind'] === 'view'))[0];
        check($created['view']['data']['viewType'] === 'stakeholder-mindmap' && $created['view']['data']['filters'] === $sourceView['data']['filters'], 'View type or neighbourhood setting was lost.');
        check($repo->countRecords($workspaceId) === $before + 4, 'Native destination count is incorrect.');
        $checks[] = ['name' => $batch['name'], 'recordsCreated' => 4, 'previewReadOnly' => true, 'newIdentities' => true, 'membershipRemapped' => true, 'personAndRelationshipRemapped' => true, 'passed' => true];
        $createdTotal += 4;
    }
} finally {
    $db->rollBack();
    $session->setUser($previousUser);
}
$report = ['suite' => 'native-named-mindmap-import', 'nextcloud' => implode('.', array_slice(\OCP\Util::getVersion(), 0, 3)),
    'database' => Server::get(\OCP\IConfig::class)->getSystemValue('dbtype'), 'passed' => count($checks), 'failed' => 0,
    'recordsCreatedAndRolledBack' => $createdTotal, 'checks' => $checks,
    'scope' => 'Current frontend CSV/JSON import planning followed by real native RecordService preview, commit and persisted-record reads. Not HTTP/browser.',
    'fixturePolicy' => 'One isolated fictional workspace and all its records/audits rolled back in a surrounding database transaction. No existing records or Files were modified.'];
file_put_contents($argv[3], json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
