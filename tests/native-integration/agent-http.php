<?php
declare(strict_types=1);

/** Exercise the real HTTP transport with a short-lived, in-memory app password. */
$server = realpath($argv[1] ?? '');
$origin = rtrim($argv[2] ?? 'http://127.0.0.1:4173', '/');
$userId = $argv[3] ?? 'admin';
// Accept the current setup.py fixture contract, not an arbitrary installed
// server carrying an old download marker or an unrelated user's account.
$fixture = $server ? dirname($server) : '';
$setupPath = $fixture . '/setup-report.json';
$credentialsPath = $fixture . '/credentials.json';
if (!$server || realpath($fixture . '/nextcloud') !== $server
    || !is_file($setupPath) || !is_file($credentialsPath)
    || !in_array($userId, ['admin', 'editor', 'viewer', 'outsider'], true)
    || preg_match('~^http://(127\.0\.0\.1|localhost):[0-9]+$~', $origin) !== 1) {
    fwrite(STDERR, "This fixture requires a setup.py-created disposable instance, generated fixture account and loopback HTTP origin.\n");
    exit(1);
}
$setup = json_decode(file_get_contents($setupPath), true);
$credentialKeys = array_keys(json_decode(file_get_contents($credentialsPath), true) ?? []);
sort($credentialKeys);
if (($setup['appId'] ?? null) !== 'vansor_relations' || ($setup['database'] ?? null) !== 'sqlite'
    || preg_match('/^[0-9]+(?:\.[0-9]+)+$/', $setup['nextcloud'] ?? '') !== 1
    || preg_match('/^[a-f0-9]{64}$/', $setup['officialArchiveSha256'] ?? '') !== 1
    || $credentialKeys !== ['admin', 'editor', 'outsider', 'viewer']
    || (fileperms($credentialsPath) & 0077) !== 0
    || realpath($fixture . '/data') === false) {
    fwrite(STDERR, "The disposable fixture metadata or private generated accounts do not match setup.py.\n");
    exit(1);
}
define('OC_CONSOLE', 1);
require $server . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OC\Authentication\Token\IProvider;
use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\RecordValidator;
use OCP\App\IAppManager;
use OCP\Authentication\Token\IToken;
use OCP\IDBConnection;
use OCP\IConfig;
use OCP\IUserManager;
use OCP\Server;

check(extension_loaded('curl'), 'The native HTTP fixture requires PHP curl.');
check(in_array(Server::get(IConfig::class)->getSystemValue('dbtype'), ['sqlite', 'sqlite3'], true)
    && realpath(Server::get(IConfig::class)->getSystemValue('datadirectory')) === realpath($fixture . '/data'),
    'The fixture must use its own local SQLite database and data directory.');
check(Server::get(IUserManager::class)->get($userId) !== null, 'Choose an existing review user.');
Server::get(IAppManager::class)->loadApp('vansor_relations');
$db = Server::get(IDBConnection::class); $repo = new Repository($db);
$provider = Server::get(IProvider::class);
$token = bin2hex(random_bytes(40));
$clientName = 'Relations agent HTTP fixture ' . bin2hex(random_bytes(8));
$workspaceId = ''; $tokenId = null; $checks = []; $failure = null;
$base = $origin . '/index.php/apps/vansor_relations/api/v1';

/** Return JSON or guide bytes without redirects, credential logs or session cookies. */
$request = static function (string $method, string $path, ?array $body = null, bool $authenticate = true, bool $apiHeader = true, ?string $workspace = null)
    use ($base, $token, $userId, $clientName, &$workspaceId): array {
    $headers = ['Accept: application/json', 'X-Vansor-Workspace: ' . ($workspace ?? $workspaceId)];
    if ($apiHeader) { $headers[] = 'OCS-APIRequest: true'; }
    if ($body !== null) { $headers[] = 'Content-Type: application/json'; }
    $handle = curl_init($base . $path);
    $options = [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_USERAGENT => $clientName, CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => 30, CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROXY => ''];
    if ($authenticate) { $options[CURLOPT_USERPWD] = $userId . ':' . $token; $options[CURLOPT_HTTPAUTH] = CURLAUTH_BASIC; }
    if ($body !== null) { $options[CURLOPT_POSTFIELDS] = json_encode($body, JSON_THROW_ON_ERROR); }
    curl_setopt_array($handle, $options); $raw = curl_exec($handle); $status = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    $error = curl_errno($handle); curl_close($handle);
    check($raw !== false && $error === 0, 'HTTP fixture transport failed without returning a response.');
    return ['status' => $status, 'body' => json_decode($raw, true), 'raw' => $raw];
};
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; };

try {
    // Passwordless test token does not read or change the review user's login password.
    $createdToken = $provider->generateToken($token, $userId, $userId, null, $clientName,
        IToken::PERMANENT_TOKEN, IToken::DO_NOT_REMEMBER, null, time() + 300);
    $tokenId = $createdToken->getId();
    $workspaceId = $repo->createWorkspace($clientName, $userId, (new RecordValidator())->settings([]));

    $anonymous = $request('GET', '/bootstrap', null, false);
    check($anonymous['status'] >= 300 && $anonymous['status'] < 500, 'Anonymous API request was not rejected.');
    $passed('Anonymous access is rejected by Nextcloud');

    $boot = $request('GET', '/bootstrap');
    check($boot['status'] === 200 && ($boot['body']['user']['id'] ?? null) === $userId
        && ($boot['body']['workspace']['id'] ?? null) === $workspaceId, 'App-password bootstrap failed.');
    $passed('Basic app-password authentication resolves the explicit workspace');

    $capabilities = $request('GET', '/agents/capabilities');
    $capabilityData = $capabilities['body'];
    check($capabilities['status'] === 200 && ($capabilityData['contractVersion'] ?? null) === 5
        && ($capabilityData['capabilities']['publicMailApiQueryPlans'] ?? null) === true
        && ($capabilityData['capabilities']['indexedMailReads'] ?? null) === false
        && ($capabilityData['mail']['execution'] ?? null) === 'client-public-ocs'
        && ($capabilityData['mail']['serverIncludesMessages'] ?? null) === false,
        'HTTP discovery returned stale Mail capabilities.');
    $unauthedGuide = $request('GET', '/agents/capabilities', null, false);
    check($unauthedGuide['status'] >= 300 && $unauthedGuide['status'] < 500,
        'Agent discovery unexpectedly allows anonymous HTTP access.');
    $passed('Authenticated HTTP discovery advertises contract 5 and the public Mail query-plan boundary');

    $resources = $request('GET', '/agents/resources');
    $resourceIndex = $resources['body'];
    check($resources['status'] === 200 && ($resourceIndex['contractVersion'] ?? null) === 5
        && count($resourceIndex['files'] ?? []) > 0, 'HTTP skill manifest is missing or stale.');
    foreach ($resourceIndex['files'] as $entry) {
        $resource = $request('GET', '/agents/resource?path=' . rawurlencode($entry['path']));
        check($resource['status'] === 200 && strlen($resource['raw']) === $entry['sizeBytes']
            && hash('sha256', $resource['raw']) === $entry['sha256'],
            'An authenticated resource differs from its manifest hash or length.');
    }
    $passed('Every manifest-listed skill resource is retrievable over app-password HTTP with its exact hash');

    $bundle = $request('GET', '/agents/skill');
    check($bundle['status'] === 200 && strlen($bundle['raw']) === $resourceIndex['bundle']['sizeBytes']
        && hash('sha256', $bundle['raw']) === $resourceIndex['bundle']['sha256'],
        'Authenticated skill archive does not match the advertised manifest.');
    $passed('The complete skill ZIP downloads through app-password HTTP with its advertised hash');

    $unsafeResource = $request('GET', '/agents/resource?path=' . rawurlencode('../config.php'));
    check($unsafeResource['status'] === 404, 'HTTP resource delivery accepted a path outside the skill manifest.');
    $passed('Authenticated HTTP resource requests cannot escape the skill manifest');

    $invalidWorkspace = $request('GET', '/records', null, true, true, 'not-a-workspace-' . bin2hex(random_bytes(4)));
    check($invalidWorkspace['status'] === 404, 'Unknown workspace was not denied.');
    $passed('An unavailable workspace does not fall back to another workspace');

    $input = ['kind' => 'funding', 'name' => $clientName, 'status' => 'active', 'tags' => ['HTTP FIXTURE'],
        'data' => ['description' => 'Fictional, temporary HTTP transport test.', 'stage' => 'researching',
            'applications' => [['id' => 'round-test', 'name' => 'Fictional draft', 'status' => 'draft',
                'currency' => 'EUR', 'requestedAmount' => 1000]],
            'documentChecklist' => [['id' => 'proposal', 'label' => 'Fictional proposal',
                'category' => 'proposal', 'required' => true, 'expectedFileName' => 'proposal.txt']]]];
    $denied = $request('POST', '/records', $input, true, false);
    check($denied['status'] === 412 || $denied['status'] === 403, 'Mutation without CSRF/API header was not rejected.');
    $passed('Mutations still require the Nextcloud CSRF or API request header');

    $created = $request('POST', '/records', $input);
    $record = $created['body']['record'] ?? null;
    check($created['status'] === 201 && is_array($record) && $record['revision'] === 1, 'HTTP creation failed.');
    $list = $request('GET', '/records?kind=funding&limit=1&offset=0');
    check($list['status'] === 200 && ($list['body']['total'] ?? null) === 1
        && ($list['body']['items'][0]['id'] ?? null) === $record['id'], 'Created fixture was not listed.');
    $passed('JSON record creation and paginated listing work through HTTP');

    $record['data']['description'] = 'Updated by the isolated HTTP fixture.';
    $updated = $request('PUT', '/records/' . $record['id'], $record);
    check($updated['status'] === 200 && ($updated['body']['record']['revision'] ?? null) === 2
        && ($updated['body']['record']['data']['applications'][0]['requestedAmount'] ?? null) === 1000,
        'Revisioned full-record update failed or lost application data.');
    $stale = $request('PUT', '/records/' . $record['id'], $record);
    check($stale['status'] === 409, 'Stale HTTP record revision was not rejected.');
    $passed('Revisioned updates preserve unrelated fields and reject stale writes');

    $manifest = $request('GET', '/document-workspaces/records/' . $record['id'] . '/manifest');
    check($manifest['status'] === 200 && ($manifest['body']['recordRevision'] ?? null) === 2
        && ($manifest['body']['initialized'] ?? null) === false
        && ($manifest['body']['record']['id'] ?? null) === $record['id'], 'Current document manifest was not available.');
    $passed('The current record and lazy document manifest are readable by the agent');
} catch (Throwable $error) {
    // Report assertion text only. Never dump a request, response or authentication token.
    $failure = get_class($error) . ': ' . $error->getMessage();
} finally {
    // This committed HTTP fixture cannot use a CLI database rollback. Delete only its own isolated IDs.
    if ($workspaceId !== '') {
        $ids = $db->getQueryBuilder();
        $ids->select('id')->from('vr_records')->where($ids->expr()->eq('workspace_id', $ids->createNamedParameter($workspaceId)));
        $createdIds = array_column($ids->executeQuery()->fetchAllAssociative(), 'id');
        foreach ($createdIds as $id) {
            $q = $db->getQueryBuilder();
            $q->delete('vr_access')->where($q->expr()->eq('record_id', $q->createNamedParameter($id)))->executeStatement();
        }
        foreach (['vr_references', 'vr_audit', 'vr_records', 'vr_members', 'vr_workspaces'] as $table) {
            $q = $db->getQueryBuilder();
            $q->delete($table)->where($q->expr()->eq($table === 'vr_workspaces' ? 'id' : 'workspace_id', $q->createNamedParameter($workspaceId)))->executeStatement();
        }
    }
    // Revoke the fixture app password and any token carrying this unique test-only client name.
    if ($tokenId !== null) { $provider->invalidateTokenById($userId, $tokenId); }
    foreach ($provider->getTokenByUser($userId) as $ownedToken) {
        if ($ownedToken->getName() === $clientName) {
            $provider->invalidateTokenById($userId, $ownedToken->getId());
        }
    }
    $token = '';
}
$report = ['suite' => 'native-agent-http', 'nextcloud' => implode('.', array_slice(OCP\Util::getVersion(), 0, 3)),
    'transport' => 'HTTP loopback fixture; Basic app password with OCS-APIRequest:true; no session cookies',
    'fixturePolicy' => 'Five-minute in-memory token revoked; isolated fictional workspace and its rows removed; no documents or production data created.',
    'passed' => count($checks), 'failed' => $failure === null ? 0 : 1, 'checks' => $checks, 'cleanupCompleted' => true];
if ($failure !== null) { $report['failure'] = $failure; }
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
exit($failure === null ? 0 : 1);
