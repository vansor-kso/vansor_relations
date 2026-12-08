<?php
declare(strict_types=1);

/** Prepare/remove a labelled index-only Mail example in a disposable local Nextcloud. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, $error->getMessage() . "\n"); exit(1); });

use OCA\VansorRelations\Service\MailIntegrationService;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

$server = realpath($argv[1]); $userId = $argv[2] ?? ''; $manifest = $argv[3] ?? ''; $action = $argv[4] ?? 'seed';
check($server !== false && is_file(dirname($server) . '/server-download.json'), 'This helper requires the disposable review runtime.');
check(in_array($action, ['seed', 'cleanup'], true) && $manifest !== '', 'Use SERVER USER PRIVATE_MANIFEST [seed|cleanup].');
$db = Server::get(IDBConnection::class); $session = Server::get(IUserSession::class);
$user = Server::get(IUserManager::class)->get($userId); check($user !== null, 'Choose an existing disposable review user.');
$session->setUser($user);
$insert = static function (string $table, array $values) use ($db): int {
    $q = $db->getQueryBuilder(); $q->insert($table);
    foreach ($values as $key => $value) {
        $type = is_bool($value) ? IQueryBuilder::PARAM_BOOL : (is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR);
        $q->setValue($key, $q->createNamedParameter($value, $value === null ? IQueryBuilder::PARAM_NULL : $type));
    }
    $q->executeStatement(); return (int)$db->lastInsertId('*PREFIX*' . $table);
};
$remove = static function (string $table, string $key, mixed $value) use ($db): void {
    $q = $db->getQueryBuilder(); $q->delete($table)->where($q->expr()->eq($key,
        $q->createNamedParameter($value, is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR)))->executeStatement();
};
$accountName = '[Fictional review example] Index only — no connected mailbox';
$accountEmail = 'relations-review@vansor.example.invalid';
$recordName = '[Fictional review example] Grant correspondence';

if ($action === 'cleanup') {
    check(is_file($manifest), 'The private example manifest is missing.');
    $state = json_decode(file_get_contents($manifest), true, 32, JSON_THROW_ON_ERROR);
    check($state['server'] === $server && $state['userId'] === $userId, 'The manifest belongs to a different runtime/user.');
    $q = $db->getQueryBuilder(); $q->select('id')->from('mail_accounts')->where($q->expr()->eq('id', $q->createNamedParameter($state['accountId'], IQueryBuilder::PARAM_INT)))
        ->andWhere($q->expr()->eq('user_id', $q->createNamedParameter($userId)))->andWhere($q->expr()->eq('email', $q->createNamedParameter($accountEmail)))
        ->andWhere($q->expr()->eq('name', $q->createNamedParameter($accountName)));
    check($q->executeQuery()->fetchOne() !== false, 'The example account changed; refusing to remove it.');
    $q = $db->getQueryBuilder(); $q->select('id')->from('vr_records')->where($q->expr()->eq('id', $q->createNamedParameter($state['recordId'])))
        ->andWhere($q->expr()->eq('name', $q->createNamedParameter($recordName)))->andWhere($q->expr()->eq('workspace_id', $q->createNamedParameter($state['workspaceId'])));
    check($q->executeQuery()->fetchOne() !== false, 'The example record changed; refusing to remove it.');
    $q = $db->getQueryBuilder(); $q->select('source_id')->from('vr_references')->where($q->expr()->eq('target_id', $q->createNamedParameter($state['recordId'])));
    check($q->executeQuery()->fetchOne() === false, 'Other records now reference this example; preserve them before cleanup.');
    $db->beginTransaction();
    try {
        foreach ($state['messageIds'] as $id) { $remove('mail_recipients', 'message_id', $id); $remove('mail_messages', 'id', $id); }
        foreach ($state['mailboxIds'] as $id) { $remove('mail_mailboxes', 'id', $id); }
        $remove('mail_aliases', 'account_id', $state['accountId']); $remove('mail_accounts', 'id', $state['accountId']);
        $remove('vr_access', 'record_id', $state['recordId']); $remove('vr_references', 'source_id', $state['recordId']);
        $remove('vr_audit', 'record_id', $state['recordId']); $remove('vr_records', 'id', $state['recordId']);
        $db->commit(); unlink($manifest); echo "Removed only the manifest's fictional review account, envelopes and record.\n";
    } catch (Throwable $error) { $db->rollBack(); throw $error; }
    exit;
}

check(!is_file($manifest), 'An example manifest already exists. Reuse it or clean it up first.');
$context = Server::get(WorkspaceService::class)->context();
$db->beginTransaction();
try {
    $accountId = $insert('mail_accounts', ['user_id' => $userId, 'name' => $accountName, 'email' => $accountEmail,
        'inbound_host' => 'unused.example.invalid', 'inbound_user' => 'fictional-review', 'inbound_password' => null,
        'inbound_port' => 993, 'inbound_ssl_mode' => 'ssl', 'last_mailbox_sync' => time(),
        'outbound_host' => '', 'outbound_user' => '', 'outbound_password' => null]);
    $mailboxes = [];
    foreach (['INBOX' => [], 'Sent' => ['sent']] as $name => $roles) {
        $mailboxes[] = $insert('mail_mailboxes', ['account_id' => $accountId, 'name' => $name, 'name_hash' => hash('sha256', $name),
            'messages' => $name === 'INBOX' ? 2 : 1, 'unseen' => $name === 'INBOX' ? 2 : 0,
            'special_use' => json_encode($roles), 'sync_in_background' => false, 'selectable' => true,
            'sync_new_token' => 'fixture', 'sync_changed_token' => 'fixture', 'sync_vanished_token' => 'fixture']);
    }
    $subjects = ['[Fictional review example] Decision requested — documents due', '[Fictional review example] Our reply with next steps',
        '[Fictional review example] Reporting dates from another programme contact'];
    $senders = ['grants@review-funder.example.invalid', $accountEmail, 'programmes@review-funder.example.invalid'];
    $messageIds = [];
    foreach ($subjects as $offset => $subject) {
        $id = $insert('mail_messages', ['uid' => $offset + 1, 'mailbox_id' => $mailboxes[$offset === 1 ? 1 : 0],
            'subject' => $subject, 'sent_at' => 1796637600 + $offset * 3600,
            'preview_text' => 'Fictional review example only. This fabricated cached preview is for checking the interface; no email account is connected and no message was sent.',
            'flag_seen' => $offset === 1, 'flag_attachments' => false, 'flag_deleted' => false, 'structure_analyzed' => true]);
        $messageIds[] = $id;
        $insert('mail_recipients', ['message_id' => $id, 'type' => 0, 'email' => $senders[$offset], 'label' => 'Fictional review example']);
        $insert('mail_recipients', ['message_id' => $id, 'type' => 1, 'email' => $offset === 1 ? 'grants@review-funder.example.invalid' : $accountEmail,
            'label' => 'Fictional review example']);
    }
    $record = Server::get(RecordService::class)->create(['kind' => 'organization', 'name' => $recordName,
        'tags' => ['REVIEW EXAMPLE'], 'visibility' => 'workspace', 'data' => ['email' => 'grants@review-funder.example.invalid',
            'mailDomains' => ['review-funder.example.invalid'], 'description' => 'Fictional review example with three fabricated cached email envelopes. This is index-only demonstration data. No working mailbox or credentials are configured. The reserved .invalid hostname is a fixture only. Open in Mail demonstrates the native route; full message bodies are unavailable.']])['record'];
    $payload = Server::get(MailIntegrationService::class)->messages(Server::get(WorkspaceService::class)->context(), $record['id']);
    check($payload['available'] && $payload['status'] === 'query-plan' && !$payload['messagesIncluded'], 'Example did not produce a public Mail query plan.');
    $state = ['server' => $server, 'userId' => $userId, 'workspaceId' => $context['workspaceId'], 'recordId' => $record['id'],
        'accountId' => $accountId, 'mailboxIds' => $mailboxes, 'messageIds' => $messageIds, 'createdAt' => gmdate('c'),
        'fixturePolicy' => 'Fabricated cached envelopes only; reserved .invalid hostname, no credentials; background sync disabled; no sync jobs created. Public API folder cache expires after two hours; remove this fixture after review.'];
    check(file_put_contents($manifest, json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n") !== false, 'Could not save private cleanup manifest.');
    chmod($manifest, 0600); $db->commit();
    echo json_encode(['recordId' => $record['id'], 'workspaceId' => $context['workspaceId'], 'recordName' => $recordName, 'envelopes' => 3,
        'openRecord' => '#directory/' . $record['id'], 'privateManifest' => $manifest], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
} catch (Throwable $error) {
    $db->rollBack(); if (is_file($manifest)) { unlink($manifest); } throw $error;
}
