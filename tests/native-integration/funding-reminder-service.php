<?php
declare(strict_types=1);

/** Funding reminder settings and real DAV writes in a rolled-back disposable fixture. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\DAV\CalDAV\CalDavBackend;
use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\CalendarEventMapper;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\CalendarExchangeService;
use OCA\VansorRelations\Service\CalendarIntegrationService;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\App\IAppManager;
use OCP\IDBConnection;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Lock\ILockingProvider;
use OCP\Server;

$db = Server::get(IDBConnection::class); $repo = new Repository($db);
$session = Server::get(IUserSession::class); $previousUser = $session->getUser();
$admin = Server::get(IUserManager::class)->get('admin');
check($admin !== null, 'Requires the disposable admin fixture.'); $session->setUser($admin);
foreach (['vansor_relations', 'dav', 'calendar'] as $app) { Server::get(IAppManager::class)->loadApp($app); }
$checks = []; $suffix = bin2hex(random_bytes(6));
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; };
$db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Fictional reminder fixture ' . $suffix, 'admin', []);
    $request = clone Server::get(IRequest::class);
    $property = new ReflectionProperty($request, 'items'); $requestItems = $property->getValue($request);
    $requestItems['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $property->setValue($request, $requestItems);
    $workspaces = clone Server::get(WorkspaceService::class);
    (new ReflectionProperty($workspaces, 'request'))->setValue($workspaces, $request); $workspaces->invalidate();
    $store = Server::get(IntegrationStore::class); $calendar = Server::get(CalendarIntegrationService::class);
    $records = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), $store);
    $exchange = new CalendarExchangeService($calendar, $store, $records, Server::get(IURLGenerator::class), Server::get(ILockingProvider::class));
    $context = $workspaces->context();
    check($context['settings']['fundingReminders'] === ['enabled' => true, 'daysBefore' => 7], 'Existing workspace did not expose defaults.');
    $dav = Server::get(CalDavBackend::class);
    $calendarId = $dav->createCalendar('principals/users/admin', 'relations-reminder-' . $suffix, ['{DAV:}displayname' => 'Fictional reminder fixture']);
    $store->saveSettings($context, ['calendarEnabled' => true, 'calendarKey' => (string)$calendarId]);
    $fund = $records->create(['kind' => 'funding', 'name' => 'Fictional funding reminder fixture', 'visibility' => 'workspace', 'data' => ['deadlines' => [
        ['id' => 'outline', 'name' => 'Outline', 'dueAt' => '2027-03-01', 'dateStatus' => 'confirmed'],
        ['id' => 'full', 'name' => 'Full proposal', 'dueAt' => '2027-03-15', 'time' => '17:00', 'timezone' => 'Europe/Stockholm', 'dateStatus' => 'confirmed'],
    ]]])['record'];
    $read = static function () use ($store, &$context, $fund, $dav, $calendarId): array {
        return array_map(static function (array $event) use ($dav, $calendarId): array {
            $actual = $dav->getCalendarObject($calendarId, rawurldecode(basename($event['url'])));
            return ['url' => $event['url'], 'ics' => $actual['calendardata'], 'etag' => $actual['etag']];
        }, array_values($store->state($context, $fund['id'])['calendar']['events'] ?? []));
    };
    $write = static function () use ($calendar, &$context, &$fund, $dav, $calendarId): array {
        $plan = $calendar->plan($context, $fund['id'], $fund);
        foreach ($plan['operations'] as $operation) {
            check($operation['method'] === 'PUT', 'Policy update deleted a deadline event.');
            $uri = rawurldecode(basename($operation['url']));
            $before = $dav->getCalendarObject($calendarId, $uri);
            $etag = $before === null ? $dav->createCalendarObject($calendarId, $uri, $operation['ics']) : $dav->updateCalendarObject($calendarId, $uri, $operation['ics']);
            $calendar->acknowledge($context, $fund['id'], ['operationId' => $operation['id'], 'status' => 'synced', 'etag' => $etag]);
        }
        return $plan;
    };
    check(count($write()['operations']) === 2, 'Expected one native event per deadline.');
    foreach ($read() as $event) { check((string)CalendarEventMapper::read($event['ics'])->VEVENT->VALARM->TRIGGER === '-P7D', 'Native event has no default reminder.'); }
    check($calendar->pending($context, [$fund['id'] => $fund]) === [], 'Initial acknowledgement remained pending.');
    $passed('Old workspace defaults create and acknowledge two real DAV events with seven-day display alarms');

    $recordRevision = $fund['revision']; $workspaceRevision = $context['revision'];
    $workspaces->saveSettings(['fundingReminders' => ['enabled' => true, 'daysBefore' => 14]]); $context = $workspaces->context();
    check($context['revision'] > $workspaceRevision && $records->get($fund['id'])['revision'] === $recordRevision, 'Policy edit incorrectly changed the funding record.');
    check($calendar->pending($context, [$fund['id'] => $fund]) === [$fund['id']], 'Changed policy did not queue existing unchanged funding.');
    $timeoutPlan = $calendar->plan($context, $fund['id'], $fund);
    check(count($timeoutPlan['operations']) === 2, 'Policy edit did not plan both events.');
    $exchange->reconcile($context, $fund['id'], ['events' => $read()]);
    check($calendar->pending($context, [$fund['id'] => $fund]) === [$fund['id']], 'Unwritten reminders were falsely acknowledged after timeout.');
    check(count($write()['operations']) === 2, 'Unwritten reminders were lost after timeout recovery.');
    foreach ($read() as $event) { check((string)CalendarEventMapper::read($event['ics'])->VEVENT->VALARM->TRIGGER === '-P14D', 'New policy did not reach actual DAV content.'); }
    $passed('A manager policy revision queues unchanged funding records and timeout recovery verifies the actual alarm before success');

    $events = $read(); $event = $events[0]; $calendarObject = CalendarEventMapper::read($event['ics']);
    $calendarObject->VEVENT->add('VALARM', ['ACTION' => 'DISPLAY', 'TRIGGER' => '-PT1H', 'DESCRIPTION' => 'Human reminder']);
    $dav->updateCalendarObject($calendarId, rawurldecode(basename($event['url'])), $calendarObject->serialize());
    $exchange->reconcile($context, $fund['id'], ['events' => $read()]);
    $workspaces->saveSettings(['fundingReminders' => ['enabled' => false, 'daysBefore' => 14]]); $context = $workspaces->context();
    $write(); $remaining = 0;
    foreach ($read() as $event) { foreach (CalendarEventMapper::read($event['ics'])->VEVENT->select('VALARM') as $alarm) { check((string)$alarm->TRIGGER === '-PT1H', 'Owned alarm survived disabled policy.'); $remaining++; } }
    check($remaining === 1 && count($dav->getCalendarObjects($calendarId)) === 2, 'Policy disabled a human alarm or removed an event.');
    $passed('Disabling updates both native events while preserving the separately added human reminder and event identities');

    $viewerService = clone $workspaces;
    (new ReflectionProperty($viewerService, 'contextCache'))->setValue($viewerService, array_replace($context, ['role' => 'viewer']));
    rejects(fn() => $viewerService->saveSettings(['fundingReminders' => ['enabled' => true, 'daysBefore' => 7]]), 403, 'manager_required');
    check($write()['operations'] === [], 'A read-only attempt changed the policy or no-op synchronization repeated writes.');
    $passed('Viewers cannot change reminder policy and repeated synchronized plans have no duplicate writes');
} finally {
    $db->rollBack(); $session->setUser($previousUser);
}
echo json_encode(['passed' => count($checks), 'failed' => 0, 'scope' => 'Native workspace settings and actual DAV persistence in rolled-back fixtures; not browser/HTTP notification delivery.', 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
