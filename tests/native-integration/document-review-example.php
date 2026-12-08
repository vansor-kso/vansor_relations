<?php
declare(strict_types=1);

/** Seed two explicitly fictional, folder-free examples in the disposable native review. */
define('OC_CONSOLE', 1);
$_SERVER['HTTP_X_VANSOR_WORKSPACE'] = $argv[3] ?? '';
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\Service\DocumentWorkspaceService;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\App\IAppManager;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

$server = realpath($argv[1]); $userId = $argv[2] ?? ''; $workspaceId = $argv[3] ?? ''; $manifest = $argv[4] ?? '';
check($server !== false && is_file(dirname($server) . '/server-download.json'), 'Use only the disposable review runtime.');
check($workspaceId !== '' && $manifest !== '' && !is_file($manifest), 'Supply a workspace and a new private fixture manifest.');
$user = Server::get(IUserManager::class)->get($userId);
check($user !== null, 'Choose an existing review user.');
Server::get(IUserSession::class)->setUser($user);
Server::get(IAppManager::class)->loadApp('vansor_relations');
$context = Server::get(WorkspaceService::class)->context();
check($context['workspaceId'] === $workspaceId, 'Refuse to add fixtures to a different workspace.');
$records = Server::get(RecordService::class); $documents = Server::get(DocumentWorkspaceService::class); $created = [];
$requirements = [
    ['id' => 'guidance', 'label' => 'Programme guidance', 'category' => 'background', 'required' => false, 'expectedFileName' => 'programme-guidance.txt', 'notes' => 'Fictional review example. Verify the actual programme guidance before a real application.'],
    ['id' => 'eligibility', 'label' => 'Eligibility evidence', 'category' => 'supporting', 'required' => true, 'expectedFileName' => 'eligibility-evidence.txt'],
    ['id' => 'proposal', 'label' => 'Proposal draft', 'category' => 'proposal', 'required' => true, 'expectedFileName' => 'proposal-draft.txt', 'notes' => 'Open the draft and check its contents before marking it reviewed.'],
    ['id' => 'budget', 'label' => 'Budget appendix', 'category' => 'proposal', 'required' => true, 'expectedFileName' => 'budget-appendix.csv'],
];
foreach (['Example', 'Example Programme'] as $name) {
    $data = ['description' => 'Fictional document-workflow example only. These are sample requirements, not verified requirements of the named funding programme. No real application is being submitted.',
        'stage' => 'researching', 'documentChecklist' => $requirements];
    if ($name === 'Example') {
        $data['applications'] = [['id' => 'document-demo-draft', 'name' => 'Fictional document preparation round', 'status' => 'draft', 'currency' => 'EUR']];
    }
    $record = $records->create(['kind' => 'funding', 'name' => '[Document demo] ' . $name,
        'tags' => ['REVIEW EXAMPLE', 'DOCUMENT WORKFLOW'], 'status' => 'active', 'priority' => 'high', 'data' => $data])['record'];
    $state = $documents->record($record['id']);
    check(!$state['initialized'], 'Reading a new demo must not create its folder.');
    $created[] = ['id' => $record['id'], 'name' => $record['name'], 'initialized' => false];
}
$state = ['server' => $server, 'userId' => $userId, 'workspaceId' => $workspaceId, 'records' => $created, 'createdAt' => gmdate(DATE_ATOM)];
check(file_put_contents($manifest, json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n") !== false, 'Could not save fixture manifest.');
chmod($manifest, 0600);
echo json_encode(['status' => 'seeded', 'records' => $created, 'foldersCreated' => 0], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
