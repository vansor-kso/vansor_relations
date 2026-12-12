<?php
declare(strict_types=1);

/** CLI-only isolated fictional browser user/workspace; cleanup never scans other workspaces. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\RecordValidator;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

Server::get(IAppManager::class)->loadApp('vansor_relations');
$phase = $argv[2] ?? '';
$manifestPath = $argv[3] ?? '';
$nonce = $argv[4] ?? '';
if (!preg_match('/^[a-f0-9]{24}$/D', $nonce) || !in_array($phase, ['seed', 'verify', 'cleanup'], true)) {
    throw new RuntimeException('Invalid browser fixture invocation.');
}
$userId = 'browser_' . $nonce;
$name = 'Fictional browser acceptance ' . $nonce;
$users = Server::get(IUserManager::class);
$repository = Server::get(Repository::class);
$db = Server::get(IDBConnection::class);
$manifest = ['nonce' => $nonce, 'username' => $userId, 'workspaceName' => $name];
$write = static function (array $value) use ($manifestPath): void {
    file_put_contents($manifestPath, json_encode($value, JSON_THROW_ON_ERROR));
    chmod($manifestPath, 0600);
};

if ($phase === 'seed') {
    $password = getenv('VANSOR_BROWSER_PASSWORD');
    if (!$password || strlen($password) < 24 || file_exists($manifestPath) || $users->userExists($userId)) {
        throw new RuntimeException('Browser fixture must start with a new identity and private password.');
    }
    $user = $users->createUser($userId, $password);
    if ($user === false) { throw new RuntimeException('Browser fixture user was not created.'); }
    $write($manifest);
    $user->setDisplayName('Fictional Browser Tester');
    $config = Server::get(IConfig::class);
    $config->setUserValue($userId, 'core', 'lang', 'en');
    // Nextcloud 35 stores the last seen server version, not a boolean.
    // Only the disposable test account has completed onboarding.
    $config->setUserValue($userId, 'firstrunwizard', 'show', '35.0.3');
    Server::get(IUserSession::class)->setUser($user);
    $validator = new RecordValidator();
    $workspaceId = $repository->createWorkspace($name, $userId, $validator->settings([]));
    $manifest['workspaceId'] = $workspaceId;
    $write($manifest);
    $members = [['userId' => $userId, 'displayName' => 'Fictional Browser Tester', 'role' => 'admin']];
    $insert = static function (string $kind, string $recordName, array $data = [], array $extra = []) use ($validator, $repository, $members, $workspaceId, $userId): array {
        $record = $validator->normalize(array_merge(['kind' => $kind, 'name' => $recordName, 'data' => $data], $extra), $workspaceId, $userId, $members);
        $repository->insertRecord($record);
        return $record;
    };
    $partner = $insert('organization', 'Fictional browser partner', ['email' => 'browser@example.invalid'], ['roles' => ['Partner']]);
    $site = $insert('site', 'Fictional browser site', ['organizationId' => $partner['id'], 'city' => 'Copenhagen',
        'country' => 'Denmark', 'latitude' => 55.68, 'longitude' => 12.57, 'precision' => 'city']);
    $funding = $insert('funding', 'Fictional browser funding', ['organizationId' => $partner['id'],
        'currency' => 'EUR', 'documentChecklist' => [['id' => 'browser-proposal', 'label' => 'Fictional proposal',
            'category' => 'proposal', 'required' => true, 'workflowState' => 'untouched']],
        'scheduledDates' => [['label' => 'Fictional application date', 'dueAt' => '2027-06-01']]]);
    $product = $insert('initiative', 'Fictional browser product', ['initiativeType' => 'product', 'stage' => 'evaluating',
        'startAt' => '2027-01-01', 'endAt' => '2027-06-01', 'relatedIds' => [$site['id'], $funding['id']]]);
    $manifest += ['fundingId' => $funding['id'], 'productId' => $product['id'],
        'recordIds' => [$partner['id'], $site['id'], $funding['id'], $product['id']]];
    $write($manifest);
    echo json_encode(['status' => 'seeded', 'records' => 4], JSON_THROW_ON_ERROR) . "\n";
    exit;
}

$manifest = json_decode(file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
if (($manifest['nonce'] ?? '') !== $nonce || ($manifest['username'] ?? '') !== $userId || ($manifest['workspaceName'] ?? '') !== $name) {
    throw new RuntimeException('The browser fixture does not own this identity.');
}
$workspaceId = $manifest['workspaceId'] ?? null;
$owned = array_values(array_filter($repository->workspacesFor($userId), static fn(array $item): bool => $item['id'] === $workspaceId && $item['name'] === $name));
if ($workspaceId !== null && count($owned) !== 1) {
    throw new RuntimeException('The browser fixture workspace identity changed; cleanup stopped.');
}
if ($phase === 'verify') {
    $records = $repository->baseReadable($workspaceId, $userId, 'admin', true);
    if (($records[$manifest['productId']]['data']['stage'] ?? null) !== 'planned'
        || ($records[$manifest['fundingId']]['data']['documentChecklist'][0]['workflowState'] ?? null) !== 'done') {
        throw new RuntimeException('Browser changes did not persist in the native database.');
    }
    echo json_encode(['status' => 'passed', 'nativePersistenceVerified' => true], JSON_THROW_ON_ERROR) . "\n";
    exit;
}
if ($workspaceId !== null) {
    $records = $repository->recordIds($workspaceId, 20);
    $repository->transaction(static function () use ($db, $workspaceId, $records, $name): void {
        foreach ($records as $recordId) {
            $q = $db->getQueryBuilder();
            $q->delete('vr_access')->where($q->expr()->eq('record_id', $q->createNamedParameter($recordId)))->executeStatement();
        }
        foreach (['vr_references', 'vr_audit', 'vr_workspace_grants', 'vr_records', 'vr_members'] as $table) {
            $q = $db->getQueryBuilder();
            $q->delete($table)->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))->executeStatement();
        }
        $q = $db->getQueryBuilder();
        $q->delete('vr_workspaces')->where($q->expr()->eq('id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('name', $q->createNamedParameter($name)))->executeStatement();
    });
}
$user = $users->get($userId);
if ($user !== null && !$user->delete()) { throw new RuntimeException('Browser fixture user cleanup failed.'); }
if ($users->userExists($userId) || ($workspaceId !== null && $repository->countRecords($workspaceId) !== 0)) {
    throw new RuntimeException('Browser fixture cleanup could not be verified.');
}
echo json_encode(['status' => 'cleaned', 'cleanupVerified' => true], JSON_THROW_ON_ERROR) . "\n";
