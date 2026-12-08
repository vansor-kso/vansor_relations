<?php
declare(strict_types=1);

/** Exercise stale integration writes against a disposable, installed Nextcloud. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Service\IntegrationStore;
use OCP\Config\IUserConfig;
use OCP\Server;

$store = Server::get(IntegrationStore::class);
$config = Server::get(IUserConfig::class);
$context = ['userId' => 'admin', 'workspaceId' => 'integration-state-test-' . bin2hex(random_bytes(6))];
$recordId = 'isolated-test';
$key = 'int.' . substr(hash('sha256', $context['workspaceId']), 0, 16) . '.' . $recordId;
$settingsKey = 'settings.' . $context['workspaceId'];
$checks = [];
$passed = static function (string $name) use (&$checks): void {
    $checks[] = ['name' => $name, 'passed' => true];
    echo "PASS $name\n";
};

try {
    $deckRequest = $store->state($context, $recordId);
    $calendarRequest = $store->state($context, $recordId);
    $deckRequest['deck'] = ['status' => 'linked', 'cardId' => 101, 'baseline' => ['version' => 1]];
    $store->saveState($context, $recordId, $deckRequest);
    $calendarRequest['calendar'] = ['status' => 'pending', 'events' => [], 'pending' => ['op-1' => ['method' => 'PUT']]];
    $store->saveState($context, $recordId, $calendarRequest);
    $current = $store->state($context, $recordId);
    check($current['deck']['cardId'] === 101 && isset($current['calendar']['pending']['op-1']), 'Calendar overwrote a newly connected Deck card.');
    $passed('a delayed Calendar write preserves the concurrent Deck binding');

    $calendarRequest = $store->state($context, $recordId);
    $deckRequest = $store->state($context, $recordId);
    $calendarRequest['calendar']['events']['event-1'] = ['etag' => 'v1'];
    $store->saveState($context, $recordId, $calendarRequest);
    $deckRequest['deck']['pendingExchange'] = ['token' => 'review-token'];
    $store->saveState($context, $recordId, $deckRequest);
    $current = $store->state($context, $recordId);
    check(isset($current['calendar']['events']['event-1'], $current['deck']['pendingExchange']), 'Deck preview overwrote Calendar events.');
    $passed('a delayed Deck preview preserves Calendar events and pending operations');

    $first = $store->state($context, $recordId);
    $stale = $store->state($context, $recordId);
    $first['calendar']['events']['event-1']['etag'] = 'v2';
    $store->saveState($context, $recordId, $first);
    $stale['calendar']['status'] = 'error';
    rejects(fn() => $store->saveState($context, $recordId, $stale), 409, 'integration_state_changed');
    check($store->state($context, $recordId)['calendar']['events']['event-1']['etag'] === 'v2', 'Stale Calendar write replaced the latest event.');
    $passed('same-app stale writes return HTTP 409 without dropping acknowledged state');

    $store->saveState($context, $recordId, $first);
    check($store->state($context, $recordId)['calendar']['events']['event-1']['etag'] === 'v2', 'Identical retry changed the acknowledgement.');
    $raw = $config->getValueString('admin', Application::APP_ID, $key);
    check(!str_contains($raw, '_baseline'), 'Internal comparison metadata was persisted.');
    $passed('identical acknowledged retries are safe and comparison metadata stays internal');

    $store->saveSettings($context, ['calendarEnabled' => true, 'calendarKey' => 'calendar-current']);
    $store->connectDeck($context, ['boardId' => 11, 'stackId' => 12]);
    $settings = $store->settings($context);
    check($settings['calendarEnabled'] && $settings['calendarKey'] === 'calendar-current' && $settings['deckEnabled'], 'Deck connection replaced Calendar preferences.');
    $store->saveSettings($context, ['calendarKey' => 'calendar-updated']);
    check($store->settings($context)['deckBoardId'] === 11, 'Partial settings update erased Deck defaults.');
    $passed('per-app settings changes preserve the other integration choices');

    $store->changed($context, ['id' => $recordId, 'kind' => 'task', 'name' => 'Fictional task', 'status' => 'open', 'deletedAt' => null, 'data' => ['dueAt' => '2027-01-15']]);
    $current = $store->state($context, $recordId);
    check($current['calendar']['status'] === 'pending' && $current['deck']['cardId'] === 101 && isset($current['calendar']['events']['event-1']), 'Record dirty marker erased a connection.');
    $passed('record dirty markers preserve connected work and acknowledgements');
} finally {
    $config->deleteUserConfig('admin', Application::APP_ID, $key);
    $config->deleteUserConfig('admin', Application::APP_ID, $settingsKey);
}
echo json_encode(['passed' => count($checks), 'failed' => 0, 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
