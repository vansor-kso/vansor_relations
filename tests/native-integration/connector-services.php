<?php
declare(strict_types=1);

/** Real Deck/DAV service round trips in an isolated, rolled-back Nextcloud database. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\DAV\CalDAV\CalDavBackend;
use OCA\Deck\Service\AssignmentService;
use OCA\Deck\Service\BoardService;
use OCA\Deck\Service\CardService;
use OCA\Deck\Service\LabelService;
use OCA\Deck\Service\StackService;
use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\CalendarEventMapper;
use OCA\VansorRelations\Domain\DeckSnapshot;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\CalendarExchangeService;
use OCA\VansorRelations\Service\CalendarIntegrationService;
use OCA\VansorRelations\Service\DeckExchangeService;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationService;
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

/** Extract exactly the native fields used by the browser's cardSnapshot adapter. */
function nativeDeckSnapshot(CardService $cards, int $id): array {
    $card = json_decode(json_encode($cards->find($id), JSON_THROW_ON_ERROR), true, 512, JSON_THROW_ON_ERROR);
    return DeckSnapshot::normalize([
        'title' => $card['title'], 'description' => preg_replace('/\n*\[Open the source record in (?:Relations|Workspace)\]\([^\n]*\)\s*\n<!-- vansor-relations:[a-f0-9]{64} -->\s*$/u', '', $card['description'] ?? ''),
        'startdate' => $card['startdate'] ?? null, 'duedate' => $card['duedate'] ?? null, 'done' => !empty($card['done']),
        'tags' => array_column($card['labels'] ?? [], 'title'),
        'assignees' => array_values(array_map(static fn(array $user): string => $user['participant']['uid'],
            array_filter($card['assignedUsers'] ?? [], static fn(array $user): bool => empty($user['type'])))),
    ]);
}

$db = Server::get(IDBConnection::class); $repo = new Repository($db);
$session = Server::get(IUserSession::class); $previousUser = $session->getUser();
$admin = Server::get(IUserManager::class)->get('admin');
check($admin !== null, 'This harness requires the disposable admin fixture account.');
$session->setUser($admin);
$apps = Server::get(IAppManager::class);
foreach (['vansor_relations', 'deck', 'dav', 'calendar'] as $app) { $apps->loadApp($app); }
$checks = []; $suffix = bin2hex(random_bytes(6));
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; };
$db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Connector fixture ' . $suffix, 'admin', []);
    $request = clone Server::get(IRequest::class);
    $property = new ReflectionProperty($request, 'items'); $requestItems = $property->getValue($request);
    $requestItems['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $property->setValue($request, $requestItems);
    $workspaces = clone Server::get(WorkspaceService::class);
    (new ReflectionProperty($workspaces, 'request'))->setValue($workspaces, $request); $workspaces->invalidate();
    $store = Server::get(IntegrationStore::class); $calendar = Server::get(CalendarIntegrationService::class);
    $records = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), $store);
    $integrations = new IntegrationService($store, $calendar, $apps, $session, Server::get(IURLGenerator::class), $records);
    $context = $workspaces->context(); $locks = Server::get(ILockingProvider::class);
    $deck = new DeckExchangeService($store, $records, $calendar, $locks, $workspaces);
    $exchange = new CalendarExchangeService($calendar, $store, $records, Server::get(IURLGenerator::class), $locks);
    $boards = Server::get(BoardService::class); $boards->setUserId('admin');
    $stacks = Server::get(StackService::class); $cards = Server::get(CardService::class);
    $labels = Server::get(LabelService::class); $assignments = Server::get(AssignmentService::class);
    $board = $boards->create('Fictional connector fixture ' . $suffix, 'admin', '0082c9');
    $boardId = $board->getId(); $stackId = $stacks->create('Prepare', $boardId, 0)->getId();
    $nextStackId = $stacks->create('Submitted', $boardId, 1)->getId();
    $task = $records->create(['kind' => 'task', 'name' => 'Fictional proposal preparation', 'visibility' => 'workspace', 'tags' => ['Proposal', '2027'],
        'data' => ['description' => 'Fictional native service fixture.', 'startAt' => '2027-01-02T09:00:00Z', 'dueAt' => '2027-01-06T15:00:00+01:00', 'assigneeId' => 'admin']])['record'];
    $private = $records->create(['kind' => 'task', 'name' => 'Fictional restricted task', 'visibility' => 'restricted', 'data' => []])['record'];
    $privateParent = $records->create(['kind' => 'organization', 'name' => 'Fictional restricted parent', 'visibility' => 'restricted', 'data' => []])['record'];
    $inherited = $records->create(['kind' => 'task', 'name' => 'Fictional inherited restricted task', 'visibility' => 'workspace', 'data' => ['relatedId' => $privateParent['id']]])['record'];
    $integrations->saveSettings($context, ['deckEnabled' => true, 'deckBoardId' => $boardId, 'deckStackId' => $stackId]);
    check($integrations->pendingDeck($context, $records->readable())['automaticDeckRecordIds'] === [], 'Enabling Deck silently enabled automatic creation.');
    $integrations->saveSettings($context, ['deckAutoLink' => true]);
    check($integrations->pendingDeck($context, $records->readable())['automaticDeckRecordIds'] === [$task['id']], 'Automatic discovery included private tasks or missed the owned open task.');
    rejects(fn() => $integrations->deckPlan($context, $private, ['automatic' => true]), 409, 'deck_automation_not_applicable');
    rejects(fn() => $integrations->deckPlan($context, $inherited, ['automatic' => true]), 409, 'deck_automation_not_applicable');
    $plan = $integrations->deckPlan($context, $task, ['automatic' => true, 'boardId' => 999999, 'stackId' => 999999]);
    check($plan['boardId'] === $boardId && $plan['stackId'] === $stackId && $plan['status'] === 'pending', 'An automatic caller redirected the configured destination.');
    $passed('Deck automation is opt-in, discovers only eligible owned tasks, excludes restricted records and uses the configured destination');

    $integrations->deckResult($context, $task['id'], ['status' => 'error', 'error' => 'Fictional unavailable board']);
    check($integrations->recordStatus($context, $task['id'])['deck']['error'] === 'Fictional unavailable board', 'A failed automatic attempt lost its visible error.');
    $integrations->saveSettings($context, ['deckAutoLink' => false]);
    check($integrations->pendingDeck($context, $records->readable())['automaticDeckRecordIds'] === [], 'Disabled automation continued retrying.');
    $integrations->saveSettings($context, ['deckAutoLink' => true]);
    check($integrations->pendingDeck($context, $records->readable())['automaticDeckRecordIds'] === [$task['id']], 'A recoverable automatic failure could not retry.');
    $passed('Automatic failure is visible, retries remain scoped and disabling the option stops pending automatic attempts');

    $snapshot = DeckSnapshot::task($task);
    $card = $cards->create($snapshot['title'], $stackId, 'plain', 999, 'admin', $snapshot['description'], $snapshot['duedate'], $snapshot['startdate']);
    $cardId = $card->getId();
    foreach ($snapshot['tags'] as $tag) { $cards->assignLabel($cardId, $labels->create($tag, '0082c9', $boardId)->getId()); }
    $assignments->assignUser($cardId, 'admin');
    $remote = nativeDeckSnapshot($cards, $cardId);
    check($remote === $snapshot, 'Real Deck labels, assigned user, dates or text differ from the task snapshot.');
    $binding = ['boardId' => $boardId, 'stackId' => $stackId, 'cardId' => $cardId];
    $preview = $deck->preview($context, $task['id'], [...$binding, 'snapshot' => $remote]);
    $connected = $deck->commit($context, $task['id'], ['token' => $preview['token'], 'action' => 'connect', 'importFields' => true, 'snapshot' => $remote]);
    $task = $connected['record'];
    check($connected['connection']['status'] === 'linked' && $task['data']['customFields']['deckSource'] === 'deck:' . $boardId . ':' . $cardId, 'The saved task lost its stable native card identity.');
    $late = $integrations->deckResult($context, $task['id'], ['status' => 'error', 'error' => 'Fictional late failed request', 'automatic' => true, 'requestId' => $plan['requestId']]);
    check($late['deck']['status'] === 'linked' && $late['deck']['error'] === null, 'A delayed automatic failure overwrote a newer successful connection.');
    check($integrations->pendingDeck($context, $records->readable())['automaticDeckRecordIds'] === [], 'A connected task was offered for duplicate export.');
    $passed('Real Deck card fields, labels, assigned user and exact dates establish the full two-way exchange baseline');

    $count = count($records->readable());
    $reimported = $deck->import($context, [...$binding, 'snapshot' => $remote]);
    check($reimported['status'] === 'existing' && $reimported['record']['id'] === $task['id'] && count($records->readable()) === $count, 'Reimport duplicated an exported task.');
    $otherCard = $cards->create('Fictional external Deck task', $stackId, 'plain', 10, 'admin', 'Imported only after selection.', '2027-02-01T10:00:00Z');
    $external = [...$binding, 'cardId' => $otherCard->getId(), 'snapshot' => nativeDeckSnapshot($cards, $otherCard->getId())];
    $imported = $deck->import($context, $external); $importedAgain = $deck->import($context, $external);
    check($imported['status'] === 'imported' && $imported['record']['visibility'] === 'restricted' && $importedAgain['record']['id'] === $imported['record']['id'], 'A selected card import was duplicated or changed visibility defaults.');
    $passed('Exported and external Deck card imports reuse stable identities and preserve deliberate visibility choices');

    $cards->update($cardId, 'Fictional Deck title changed', $stackId, 'plain', 'admin', 'Changed in Deck.', 1, '2027-01-08T10:00:00Z', startdate: '2027-01-03T08:00:00Z');
    $cards->done($cardId); $assignments->unassignUser($cardId, 'admin');
    foreach ($cards->find($cardId)->getLabels() as $label) { $cards->removeLabel($cardId, $label->getId()); }
    $remote = nativeDeckSnapshot($cards, $cardId);
    $preview = $deck->preview($context, $task['id'], [...$binding, 'snapshot' => $remote]);
    $pulled = $deck->commit($context, $task['id'], ['token' => $preview['token'], 'action' => 'pull', 'snapshot' => $remote]);
    $task = $pulled['record'];
    check($task['name'] === 'Fictional Deck title changed' && $task['status'] === 'completed' && $task['tags'] === [] && $task['data']['assigneeIds'] === []
        && $task['data']['dueAt'] === '2027-01-08T10:00:00.000Z', 'A native Deck edit did not flow back into its task.');
    $passed('Native Deck changes pull title, description, completion, deadlines and cleared users/tags back into Relations');

    $task['name'] = 'Fictional Relations edit'; $task['status'] = 'open'; $task['data']['completedAt'] = null; $task['data']['dueAt'] = '2027-01-12T11:00:00Z';
    $task = $records->update($task['id'], $task)['record']; $snapshot = DeckSnapshot::task($task);
    $preview = $deck->preview($context, $task['id'], [...$binding, 'snapshot' => $remote]);
    $cards->update($cardId, $snapshot['title'], $stackId, 'plain', 'admin', $snapshot['description'], 1, $snapshot['duedate'], startdate: $snapshot['startdate']);
    $cards->undone($cardId); $remote = nativeDeckSnapshot($cards, $cardId);
    $deck->commit($context, $task['id'], ['token' => $preview['token'], 'action' => 'push', 'snapshot' => $remote]);
    check($remote === DeckSnapshot::task($records->get($task['id'])), 'The native Deck object did not retain the outgoing task changes.');
    $cards->reorder($cardId, $nextStackId, 1); $binding['stackId'] = $nextStackId;
    $preview = $deck->preview($context, $task['id'], [...$binding, 'snapshot' => nativeDeckSnapshot($cards, $cardId)]);
    $moved = $deck->commit($context, $task['id'], ['token' => $preview['token'], 'action' => 'observe', 'snapshot' => $remote]);
    check($moved['connection']['stackId'] === $nextStackId && $moved['connection']['cardId'] === $cardId, 'A native same-board move lost the card identity.');
    $passed('Outgoing edits update the real Deck card and a same-board list move retains its identity');

    $preview = $deck->preview($context, $task['id'], [...$binding, 'snapshot' => $remote]);
    $task = $records->get($task['id']); $task['name'] = 'Later local task edit'; $task = $records->update($task['id'], $task)['record'];
    rejects(fn() => $deck->commit($context, $task['id'], ['token' => $preview['token'], 'action' => 'pull', 'snapshot' => $remote]), 409, 'revision_conflict');
    $viewer = array_replace($context, ['role' => 'viewer']);
    rejects(fn() => $deck->preview($viewer, $task['id'], [...$binding, 'snapshot' => $remote]), 403, 'read_only');
    rejects(fn() => $integrations->deckPlan($viewer, $task, ['boardId' => $boardId, 'stackId' => $stackId]), 403, 'read_only');
    $passed('Stale Deck previews and viewer attempts cannot overwrite newer task content or create card plans');

    $dav = Server::get(CalDavBackend::class); $calendarUri = 'relations-fixture-' . $suffix;
    $calendarId = $dav->createCalendar('principals/users/admin', $calendarUri, ['{DAV:}displayname' => 'Fictional connector calendar']);
    $calendarKey = (string)$calendarId;
    $integrations->saveSettings($context, ['calendarEnabled' => true, 'calendarKey' => $calendarKey]);
    $funding = $records->create(['kind' => 'funding', 'name' => 'Fictional funding calendar fixture', 'visibility' => 'workspace',
        'data' => ['deadlines' => [
            ['id' => 'outline', 'name' => 'Outline', 'dueAt' => '2027-03-01', 'dateStatus' => 'confirmed'],
            ['id' => 'full', 'name' => 'Full proposal', 'dueAt' => '2027-03-15', 'time' => '17:00', 'timezone' => 'Europe/Stockholm', 'dateStatus' => 'confirmed'],
        ]]])['record'];
    $writePlan = static function (array $record) use ($calendar, $context, $dav, $calendarId): array {
        $plan = $calendar->plan($context, $record['id'], $record);
        foreach ($plan['operations'] as $operation) {
            $uri = rawurldecode(basename($operation['url'])); $before = $dav->getCalendarObject($calendarId, $uri);
            if ($operation['method'] === 'DELETE') {
                if ($before !== null) { $dav->deleteCalendarObject($calendarId, $uri, forceDeletePermanently: true); }
                $etag = null;
            } elseif ($before === null) { $etag = $dav->createCalendarObject($calendarId, $uri, $operation['ics']); }
            else { $etag = $dav->updateCalendarObject($calendarId, $uri, $operation['ics']); }
            $calendar->acknowledge($context, $record['id'], ['operationId' => $operation['id'], 'status' => 'synced', 'etag' => $etag]);
        }
        return $plan;
    };
    $readEvents = static function (string $id) use ($store, $context, $dav, $calendarId): array {
        $events = [];
        foreach ($store->state($context, $id)['calendar']['events'] as $event) {
            $remote = $dav->getCalendarObject($calendarId, rawurldecode(basename($event['url'])));
            $events[] = ['url' => $event['url'], ...($remote === null ? ['missing' => true] : ['ics' => $remote['calendardata'], 'etag' => $remote['etag']])];
        }
        return $events;
    };
    $first = $writePlan($funding);
    check(count($first['operations']) === 2 && count($dav->getCalendarObjects($calendarId)) === 2, 'Multiple funding dates did not produce two real Calendar objects.');
    $linkedEvents = $store->state($context, $funding['id'])['calendar']['events'];
    $full = array_values(array_filter($linkedEvents, static fn(array $event): bool => $event['deadlineId'] === 'funding.full'))[0];
    check(CalendarEventMapper::fields($full['ics'])['start'] === '2027-03-15T16:00:00+00:00', 'The Stockholm cutoff lost its time-zone conversion.');
    check(str_contains($calendar->sourceUrl($funding), '#funding-overview/'), 'The Calendar link opens an obsolete funding map.');
    check($writePlan($funding)['operations'] === [] && count($dav->getCalendarObjects($calendarId)) === 2, 'A repeated Calendar plan duplicated objects.');
    $passed('Two funding dates create two stable native Calendar objects, preserve the cutoff instant and return to the Funding page');

    $uri = rawurldecode(basename($full['url']));
    $changedIcs = str_replace('DTSTART:20270315T160000Z', 'DTSTART:20270317T163000Z', $full['ics']);
    $dav->updateCalendarObject($calendarId, $uri, $changedIcs);
    $pulled = $exchange->reconcile($context, $funding['id'], ['direction' => 'auto', 'events' => $readEvents($funding['id'])]);
    $funding = $records->get($funding['id']);
    check($pulled['changed'] && $funding['data']['deadlines'][1]['dueAt'] === '2027-03-17' && $funding['data']['deadlines'][1]['time'] === '17:30'
        && $funding['data']['deadlines'][0]['dueAt'] === '2027-03-01', 'A native Calendar edit changed the wrong funding phase or cutoff zone.');
    $writePlan($funding);
    $passed('External Calendar edits update the matching funding phase while preserving sibling dates and local cutoff time');

    $funding['data']['deadlines'][1]['dueAt'] = '2027-03-20'; $funding = $records->update($funding['id'], $funding)['record'];
    $full = array_values(array_filter($store->state($context, $funding['id'])['calendar']['events'], static fn(array $event): bool => $event['deadlineId'] === 'funding.full'))[0];
    $dav->updateCalendarObject($calendarId, $uri, str_replace('DTSTART:20270317T163000Z', 'DTSTART:20270319T163000Z', $full['ics']));
    $conflict = $exchange->reconcile($context, $funding['id'], ['direction' => 'auto', 'events' => $readEvents($funding['id'])]);
    check($conflict['status'] === 'conflict' && !$conflict['changed'] && $calendar->plan($context, $funding['id'], $funding)['operations'] === [], 'Simultaneous Calendar/local edits were silently overwritten.');
    $resolved = $exchange->reconcile($context, $funding['id'], ['direction' => 'pull', 'events' => $readEvents($funding['id'])]);
    check($resolved['changed'] && $records->get($funding['id'])['data']['deadlines'][1]['dueAt'] === '2027-03-19', 'Explicit Calendar conflict resolution did not apply the reviewed source.');
    $funding = $records->get($funding['id']); $writePlan($funding);
    $passed('Concurrent Calendar edits pause writes and only a deliberate conflict choice resolves the changed date');

    $beforeCount = count($dav->getCalendarObjects($calendarId));
    $exchange->connection($context, $funding['id'], ['revision' => $funding['revision']], false);
    check($calendar->plan($context, $funding['id'], $funding)['operations'] === [] && count($dav->getCalendarObjects($calendarId)) === $beforeCount, 'Disconnect deleted or recreated a Calendar event.');
    $exchange->connection($context, $funding['id'], ['revision' => $funding['revision']], true);
    check(count($exchange->exchange($context, $funding['id'])['events']) === 2, 'Reconnect lost former Calendar identities.');
    $passed('Calendar disconnect keeps native events and explicit reconnect restores both original resource identities');

    $externalUri = 'external-' . $suffix . '.ics';
    $externalIcs = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Fictional fixture//EN\r\nBEGIN:VEVENT\r\nUID:external-" . $suffix . "@example.invalid\r\nDTSTART;TZID=Europe/Stockholm:20270401T100000\r\nDTEND;TZID=Europe/Stockholm:20270401T113000\r\nSUMMARY:Fictional external meeting\r\nDESCRIPTION:Imported on explicit selection.\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    $etag = $dav->createCalendarObject($calendarId, $externalUri, $externalIcs);
    $input = ['calendarKey' => $calendarKey, 'uri' => $externalUri, 'ics' => $externalIcs, 'etag' => $etag];
    $imported = $exchange->import($context, $input); $again = $exchange->import($context, $input);
    check($imported['created'] && !$again['created'] && $again['record']['id'] === $imported['record']['id'] && $imported['record']['visibility'] === 'restricted'
        && $imported['record']['data']['endAt'] === '2027-04-01T11:30:00+02:00', 'Calendar import duplicated the event, changed visibility or lost its duration/timezone.');
    $passed('Explicit native Calendar import is idempotent and keeps event duration, timezone and restricted task defaults');
} finally {
    $db->rollBack();
    $session->setUser($previousUser);
}
$report = ['nextcloud' => implode('.', array_slice(\OCP\Util::getVersion(), 0, 3)), 'deck' => $apps->getAppVersion('deck'), 'calendar' => $apps->getAppVersion('calendar'),
    'database' => Server::get(\OCP\IConfig::class)->getSystemValue('dbtype'),
    'fixturePolicy' => 'Native Deck and DAV services with actual database objects, inside one rolled-back isolated fixture transaction. No production data or external email connections.',
    'scope' => 'Service and persistence round trips. Does not replace real browser/HTTP acceptance of REST authorization, CSRF, CalDAV conditional headers or UI polling.',
    'passed' => count($checks), 'failed' => 0, 'checks' => $checks];
if (isset($argv[2])) { file_put_contents($argv[2], json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"); }
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
