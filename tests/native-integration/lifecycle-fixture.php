<?php
declare(strict_types=1);

/** CLI-only fictional data for an isolated upgrade/restore fixture; never sends mail. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\DocumentWorkspaceStore;
use OCA\VansorRelations\Service\IntegrationStore;
use OCP\App\IAppManager;
use OCP\Files\IRootFolder;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

Server::get(IAppManager::class)->loadApp('vansor_relations');
$admin = Server::get(IUserManager::class)->get('admin');
if ($admin === null) { throw new RuntimeException('Disposable admin fixture is missing.'); }
Server::get(IUserSession::class)->setUser($admin);
$repository = Server::get(Repository::class);
$files = Server::get(IRootFolder::class)->getUserFolder('admin');
$integrations = Server::get(IntegrationStore::class);
$documents = Server::get(DocumentWorkspaceStore::class);
$phase = $argv[2];
$manifestPath = $argv[3];

if ($phase === 'seed') {
    $workspaceId = $repository->createWorkspace('Fictional upgrade fixture', 'admin', ['defaultCurrency' => 'EUR']);
    $repository->setMember($workspaceId, 'editor', 'editor');
    $members = [['userId' => 'admin', 'displayName' => 'Admin', 'role' => 'admin'],
                ['userId' => 'editor', 'displayName' => 'Editor', 'role' => 'editor']];
    $folder = $files->newFolder('Release fixture ' . bin2hex(random_bytes(6)));
    $file = $folder->newFile('proposal.txt', 'Fictional proposal before upgrade.');
    $validator = new RecordValidator();
    $insert = static function (string $kind, string $name, array $data = [], array $extra = []) use ($validator, $repository, $members, $workspaceId): array {
        $record = $validator->normalize(array_merge(['kind' => $kind, 'name' => $name, 'data' => $data], $extra), $workspaceId, 'admin', $members);
        $repository->insertRecord($record);
        return $record;
    };
    $partner = $insert('organization', 'Fictional lifecycle partner', ['email' => 'partner@example.invalid'],
                       ['tags' => ['Fixture'], 'visibility' => 'restricted', 'allowedUserIds' => ['editor']]);
    $funding = $insert('funding', 'Fictional lifecycle funding', ['organizationId' => $partner['id'], 'applications' => [[
        'name' => 'Fictional submitted round', 'status' => 'submitted', 'currency' => 'EUR', 'requestedAmount' => 50000,
        'scheduledDates' => [['label' => 'Report', 'dueAt' => '2027-06-01']],
    ]]]);
    $insert('initiative', 'Fictional lifecycle idea');
    $insert('task', 'Fictional report task', ['relatedId' => $funding['id'], 'dueAt' => '2027-06-01', 'assigneeId' => 'editor']);
    $insert('document', 'Fictional proposal', ['relatedIds' => [$funding['id']], 'fileId' => $file->getId()]);
    $context = ['userId' => 'admin', 'workspaceId' => $workspaceId];
    $integrations->saveSettings($context, ['calendarEnabled' => false, 'deckEnabled' => false]);
    $documents->configure($workspaceId, 0, 'funding', ['fileId' => $folder->getId(), 'ownerId' => 'admin', 'relativePath' => 'Funding']);
    file_put_contents($manifestPath, json_encode(['workspaceId' => $workspaceId, 'fundingId' => $funding['id'],
        'folder' => $folder->getName(), 'fileId' => $file->getId()], JSON_THROW_ON_ERROR));
}
$manifest = json_decode(file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
$workspaceId = $manifest['workspaceId'];
$context = ['userId' => 'admin', 'workspaceId' => $workspaceId];
$file = $files->get($manifest['folder'] . '/proposal.txt');
$records = $repository->baseReadable($workspaceId, 'admin', 'admin', true);
if ($phase === 'mutate') {
    $record = $records[$manifest['fundingId']];
    $revision = $record['revision'];
    $record['name'] = 'Fictional changed after backup';
    $record['revision']++;
    $repository->updateRecord($record, $revision);
    $file->putContent('Fictional file changed after backup.');
    $integrations->saveSettings($context, ['calendarEnabled' => true]);
    $records = $repository->baseReadable($workspaceId, 'admin', 'admin', true);
}
ksort($records);
$snapshot = ['records' => $records, 'members' => $repository->members($workspaceId),
    'fileId' => $file->getId(), 'fileHash' => hash('sha256', $file->getContent()),
    'integrationSettings' => $integrations->settings($context), 'documentSettings' => $documents->settings($workspaceId)];
echo json_encode($snapshot, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES) . "\n";
