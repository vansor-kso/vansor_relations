<?php
declare(strict_types=1);

/** Exercise Mail's real public controllers with rolled-back fictional cached fixtures; never sends. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCA\VansorRelations\Service\MailIntegrationService;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\App\IAppManager;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

$db = Server::get(IDBConnection::class); $repo = new Repository($db);
$checks = []; $suffix = bin2hex(random_bytes(6));
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; };
$insert = static function (string $table, array $values) use ($db): int {
    $q = $db->getQueryBuilder(); $q->insert($table);
    foreach ($values as $key => $value) {
        $type = is_bool($value) ? IQueryBuilder::PARAM_BOOL : (is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR);
        $q->setValue($key, $q->createNamedParameter($value, $value === null ? IQueryBuilder::PARAM_NULL : $type));
    }
    $q->executeStatement(); return (int)$db->lastInsertId('*PREFIX*' . $table);
};
$session = Server::get(IUserSession::class); $previousUser = $session->getUser();
$admin = Server::get(IUserManager::class)->get('admin');
check($admin !== null, 'Use the disposable review runtime with its admin fixture user.');
$session->setUser($admin); Server::get(IAppManager::class)->loadApp('mail'); $db->beginTransaction();
try {
    // Internal fixture setup is confined to this unshipped test, never the application adapter.
    $ownId = $insert('mail_accounts', ['user_id' => 'admin', 'name' => 'Fictional public API test',
        'email' => 'team@vansor.example.invalid', 'last_mailbox_sync' => time(),
        'inbound_host' => 'unused.example.invalid', 'inbound_port' => 993, 'inbound_user' => 'fixture', 'inbound_ssl_mode' => 'ssl']);
    $otherId = $insert('mail_accounts', ['user_id' => 'unrelated-fixture-' . $suffix, 'name' => 'Other user', 'email' => 'private@other.example.invalid']);
    $insert('mail_aliases', ['account_id' => $ownId, 'alias' => 'grants@vansor.example.invalid']);
    $mailbox = static fn(int $account, string $name, array $roles = []): int => $insert('mail_mailboxes', ['account_id' => $account,
        'name' => $name, 'name_hash' => hash('sha256', $name), 'messages' => 0, 'unseen' => 0, 'special_use' => json_encode($roles),
        'sync_new_token' => 'fixture', 'sync_changed_token' => 'fixture', 'sync_vanished_token' => 'fixture']);
    $inbox = $mailbox($ownId, 'INBOX', ['inbox']); $trash = $mailbox($ownId, 'Trash', ['trash']); $foreignInbox = $mailbox($otherId, 'INBOX');
    $messageId = $insert('mail_messages', ['uid' => 1, 'mailbox_id' => $inbox, 'subject' => 'Fictional public API confirmation',
        'sent_at' => 1796601600, 'preview_text' => 'Cached fixture only.', 'flag_seen' => false, 'flag_attachments' => false,
        'flag_deleted' => false, 'structure_analyzed' => true]);
    $insert('mail_recipients', ['message_id' => $messageId, 'type' => 0, 'email' => 'contact@grants.example.invalid', 'label' => 'Fictional sender']);
    $insert('mail_recipients', ['message_id' => $messageId, 'type' => 1, 'email' => 'team@vansor.example.invalid', 'label' => 'Fictional recipient']);

    $accountsApi = new \OCA\Mail\Controller\AccountApiController('mail', Server::get(IRequest::class), 'admin',
        Server::get(\OCA\Mail\Service\AccountService::class), Server::get(\OCA\Mail\Service\AliasesService::class), Server::get(\OCA\Mail\Service\DelegationService::class));
    $accounts = $accountsApi->list()->getData();
    check(in_array($ownId, array_column($accounts, 'id'), true) && !in_array($otherId, array_column($accounts, 'id'), true), 'Foreign account leaked through Mail public API.');
    $own = array_values(array_filter($accounts, static fn(array $a): bool => $a['id'] === $ownId))[0];
    check($own['aliases'][0]['email'] === 'grants@vansor.example.invalid' && !$own['isDelegated'], 'Public aliases/ownership not returned.');
    $passed('real public account API returns own identities and aliases without foreign accounts');

    $mailboxesApi = new \OCA\Mail\Controller\MailboxesApiController('mail', Server::get(IRequest::class), 'admin',
        Server::get(\OCA\Mail\Contracts\IMailManager::class), Server::get(\OCA\Mail\Service\AccountService::class),
        Server::get(\OCA\Mail\Contracts\IMailSearch::class), Server::get(\OCA\Mail\Service\DelegationService::class));
    $boxes = json_decode(json_encode($mailboxesApi->list($ownId)->getData()), true);
    check(count($boxes) === 2 && in_array($trash, array_column($boxes, 'databaseId'), true), 'Public mailbox list unavailable.');
    check($mailboxesApi->list($otherId)->getStatus() === 404, 'Foreign account mailbox list was not denied.');
    $passed('real public mailbox API exposes folder roles and denies another account');

    $messages = json_decode(json_encode($mailboxesApi->listMessages($inbox, null, 'from:%40grants.example.invalid', 100, 'singleton')->getData()), true);
    check(count($messages) === 1 && $messages[0]['databaseId'] === $messageId && $messages[0]['previewText'] === 'Cached fixture only.', 'Public singleton response differs from the client contract.');
    $foreignDenied = false;
    try { $foreignDenied = $mailboxesApi->listMessages($foreignInbox, null, 'from:grants', 100, 'singleton')->getStatus() === 403; }
    catch (\OCA\Mail\Exception\ClientException) { $foreignDenied = true; }
    check($foreignDenied, 'Foreign mailbox messages were not denied.');
    $passed('real public singleton message API supplies envelope fields and denies another mailbox');

    $workspaceId = $repo->createWorkspace('Rolled-back Mail test ' . $suffix, 'fixture-owner', []);
    $repo->setMember($workspaceId, 'admin', 'viewer');
    $context = ['userId' => 'admin', 'workspaceId' => $workspaceId, 'role' => 'viewer', 'members' => [], 'settings' => [], 'revision' => 1];
    $workspaces = clone Server::get(WorkspaceService::class);
    (new ReflectionProperty($workspaces, 'contextCache'))->setValue($workspaces, $context);
    $records = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
    $service = new MailIntegrationService($records, Server::get(IAppManager::class), $session, Server::get(IURLGenerator::class));
    $recordIds = [];
    foreach (['shared', 'restricted', 'paused', 'empty'] as $label) {
        $recordIds[$label] = Ids::uuid(); $data = ['mailDomains' => ['grants.example.invalid']];
        if ($label === 'paused') { $data['mailTrackingEnabled'] = false; }
        if ($label === 'empty') { $data = []; }
        $repo->insertRecord(record(['id' => $recordIds[$label], 'workspaceId' => $workspaceId, 'ownerId' => 'fixture-owner',
            'visibility' => $label === 'restricted' ? 'restricted' : 'workspace', 'data' => $data]));
    }
    $session->setUser($admin);
    $result = $service->messages($context, $recordIds['shared']);
    check($result['available'] && $result['status'] === 'query-plan' && $result['execution'] === 'client-public-ocs' && !$result['messagesIncluded'], 'The native endpoint did not explicitly return a query plan.');
    check($result['publicApi']['accountsUrl'] === '/ocs/v2.php/apps/mail/account/list', 'Incorrect public API URL.');
    check(str_contains($result['publicApi']['threadUrlTemplate'], '{mailboxId}') && str_contains($result['publicApi']['threadUrlTemplate'], '{messageId}'), 'Native thread URL placeholders missing.');
    check($result['recordRevision'] === 3 && $result['viewerId'] === 'admin', 'Plan lacks continuation identity.');
    $passed('Relations returns explicit record-scoped public API plans with native deep links');
    rejects(fn() => $service->messages($context, $recordIds['restricted']), 404, 'record_unavailable');
    rejects(fn() => $service->messages(array_replace($context, ['userId' => 'forged-user']), $recordIds['shared']), 401, 'authentication_required');
    rejects(fn() => $service->messages($context, $recordIds['shared'], 25, 'both', null, '1796601600:123'), 422, 'mail_client_pagination_required');
    check($service->messages($context, $recordIds['paused'])['status'] === 'disabled', 'Paused matching still active.');
    check($service->messages($context, $recordIds['empty'])['status'] === 'no-rules', 'Empty matching still active.');
    $passed('record ACL, viewer identity, paused tracking and explicit old-cursor migration enforced');
    $query = $db->getQueryBuilder(); $query->select('flag_seen')->from('mail_messages')->where($query->expr()->eq('id', $query->createNamedParameter($messageId, IQueryBuilder::PARAM_INT)));
    check(!$query->executeQuery()->fetchOne(), 'Read-only message list marked an email read.');
    check(Server::get(\OCA\Mail\IMAP\IMAPClientFactory::class)->getLoginStats() === [], 'Cached fixture unexpectedly made an IMAP login.');
    check(!array_key_exists('items', $records->get($recordIds['shared'])['data']), 'Mail content copied into shared record.');
    $passed('cached public API reads do not mark messages read, log into IMAP or copy messages into Relations');
} finally { $db->rollBack(); $session->setUser($previousUser); }
$report = ['nextcloud' => implode('.', array_slice(\OCP\Util::getVersion(), 0, 3)), 'mail' => Server::get(IAppManager::class)->getAppVersion('mail'),
    'database' => Server::get(\OCP\IConfig::class)->getSystemValue('dbtype'), 'fixturePolicy' => 'Fictional cached fixture in rolled-back transaction. Actual public controllers; no IMAP login or SMTP.',
    'passed' => count($checks), 'failed' => 0, 'checks' => $checks];
if (isset($argv[2])) { file_put_contents($argv[2], json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"); }
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
