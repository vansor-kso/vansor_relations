<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use DateTimeImmutable;
use DateTimeZone;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\CalendarEventMapper;
use OCA\VansorRelations\Domain\CalendarStateGuard;
use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Exception\ApiException;
use OCP\IURLGenerator;
use OCP\Lock\ILockingProvider;

/** Reconciles explicit Calendar links using record revisions and CalDAV ETags. */
final class CalendarExchangeService {
    public function __construct(private CalendarIntegrationService $calendar, private IntegrationStore $store,
        private RecordService $records, private IURLGenerator $urls, private ILockingProvider $locks) {
    }

    public function links(array $context): array {
        $readable = $this->records->readable();
        return ['recordIds' => array_values(array_filter($this->store->recordIds($context),
            fn(string $id): bool => isset($readable[$id]) && !empty($this->store->state($context, $id)['calendar']['events'])))];
    }

    /** Search only the authenticated user's writable calendar and an explicit bounded period. */
    public function events(array $context, string $key, string $from, string $to, string $timezone = 'UTC'): array {
        $calendar = $this->calendar->requireCalendar($context, $key);
        if (strlen($timezone) > 128 || !in_array($timezone, DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC), true)) {
            throw new ApiException(422, 'calendar_timezone_invalid', 'Choose a valid IANA timezone for the Calendar period.');
        }
        $zone = new DateTimeZone($timezone);
        $start = $this->date($from, $zone); $end = $this->date($to, $zone)->modify('+1 day');
        if ($end <= $start || $end->getTimestamp() - $start->getTimestamp() > 5 * 366 * 86400) {
            throw new ApiException(422, 'calendar_range_invalid', 'Choose a period of up to five years, with its end after its start.');
        }
        $matches = $calendar->search('', [], ['types' => ['VEVENT'], 'timerange' => ['start' => $start, 'end' => $end]], 201);
        $items = [];
        foreach (array_slice($matches, 0, 200) as $match) {
            $object = $match['objects'][0] ?? [];
            $when = $object['DTSTART'][0] ?? null;
            $allDay = (string)($object['DTSTART'][1]['VALUE'] ?? '') === 'DATE';
            // DATE values have no timezone: adjacent UTC dates must not leak into a local-day search.
            if ($allDay && $when instanceof \DateTimeInterface) {
                $until = $object['DTEND'][0] ?? null;
                $endDate = $until instanceof \DateTimeInterface ? $until->format('Y-m-d') : (new DateTimeImmutable($when->format('Y-m-d')))->modify('+1 day')->format('Y-m-d');
                if ($when->format('Y-m-d') > $to || $endDate <= $from) { continue; }
            }
            $items[] = ['uri' => $match['uri'], 'uid' => $match['uid'], 'calendarKey' => $key,
                'url' => $this->eventUrl($context, $calendar->getUri(), $match['uri']),
                'name' => (string)($object['SUMMARY'][0] ?? 'Calendar event'),
                'start' => $when instanceof \DateTimeInterface ? $when->format($allDay ? 'Y-m-d' : 'Y-m-d\TH:i:sP') : null, 'allDay' => $allDay,
                'recurring' => count($match['objects']) > 1 || isset($object['RRULE']) || isset($object['RECURRENCE-ID'])];
        }
        return ['items' => $items, 'truncated' => count($matches) > 200];
    }

    /** Read state only after the record and each current calendar permission have been checked. */
    public function exchange(array $context, string $id): array {
        $record = $this->records->get($id);
        $state = $this->store->state($context, $id)['calendar'];
        $events = [];
        foreach ($state['events'] ?? [] as $event) {
            $this->calendar->requireCalendar($context, $event['calendarKey']);
            $events[] = ['url' => $event['url'], 'deadlineId' => $event['deadlineId'], 'calendarKey' => $event['calendarKey'],
                'imported' => $event['imported'] ?? false, 'name' => CalendarEventMapper::fields($event['ics'])['name']];
        }
        return ['events' => $events, 'status' => $state['status'], 'creationEnabled' => $this->store->settings($context)['calendarEnabled'],
            'hasDeadline' => DeadlineEvents::items($record) !== [], 'suppressed' => $state['suppressed'] ?? false, 'reconnectAvailable' => !empty($state['disconnectedEvents']), 'error' => $state['error'] ?? null,
            'lastSynced' => $state['lastSynced'] ?? null];
    }

    /** Disconnect is non-destructive; explicit reconnection restores its former resource identities. */
    public function connection(array $context, string $id, array $input, bool $connect): array {
        AccessPolicy::requireEdit($context['role']);
        $record = $this->records->get($id);
        AccessPolicy::requireRevision($record, $input['revision'] ?? null);
        $state = $this->store->state($context, $id);
        if ($connect !== ($state['calendar']['suppressed'] ?? false)) {
            return ['status' => $state['calendar']['status'], 'changed' => false];
        }
        if ($connect) {
            foreach ($state['calendar']['disconnectedEvents'] ?? [] as $event) { $this->calendar->requireCalendar($context, $event['calendarKey']); }
            $state['calendar']['events'] = $state['calendar']['disconnectedEvents'] ?? [];
            unset($state['calendar']['disconnectedEvents']);
        } else {
            $state['calendar']['disconnectedEvents'] = $state['calendar']['events'] ?? [];
            $state['calendar']['events'] = [];
        }
        $state['calendar']['pending'] = []; $state['calendar']['suppressed'] = !$connect;
        $state['calendar']['status'] = $connect ? 'pending' : 'disconnected'; $state['calendar']['error'] = null;
        $this->store->saveState($context, $id, $state);
        return ['status' => $state['calendar']['status'], 'changed' => false];
    }

    /** A stable resource identity and server lock make import retries return the same task. */
    public function import(array $context, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $key = $this->text($input['calendarKey'] ?? '', 200);
        $uri = $this->text($input['uri'] ?? '', 1024);
        $calendar = $this->calendar->requireCalendar($context, $key);
        $matches = $calendar->search('', [], ['types' => ['VEVENT'], 'uri' => $uri], 1);
        if ($matches === []) { throw new ApiException(404, 'calendar_event_missing', 'This event is unavailable or your access changed.'); }
        $ics = $this->text($input['ics'] ?? '', 131072);
        $remote = CalendarEventMapper::fields($ics);
        if ($remote['uid'] !== $matches[0]['uid']) { throw new ApiException(409, 'calendar_event_changed', 'The selected event changed. Reload the Calendar list.'); }
        $etag = $this->etag($input['etag'] ?? null);
        $url = $this->eventUrl($context, $calendar->getUri(), $uri);
        $identity = hash('sha256', $context['userId'] . '/' . $context['workspaceId'] . $url);
        $lock = 'vansor-calendar-import/' . hash('sha256', $context['userId'] . '/' . $context['workspaceId'] . $url);
        $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        try {
            foreach ($this->store->recordIds($context) as $id) {
                if (isset($this->store->state($context, $id)['calendar']['events'][$url])) {
                    return ['record' => $this->records->get($id), 'created' => false];
                }
            }
            $visibility = $input['visibility'] ?? 'restricted';
            if (!in_array($visibility, ['restricted', 'workspace'], true)) { throw new ApiException(422, 'invalid_visibility', 'Choose private or workspace access.'); }
            $related = $input['relatedId'] ?? '';
            if ($related !== '') { $this->records->get($this->text($related, 64)); }
            $record = null;
            foreach ($this->records->readable() as $candidate) {
                if ($candidate['kind'] === 'task' && ($candidate['data']['customFields']['calendarSource'] ?? '') === $identity) { $record = $candidate; break; }
            }
            $created = $record === null;
            if ($created) {
                $record = ['kind' => 'task', 'name' => $remote['name'], 'status' => 'open', 'visibility' => $visibility,
                    'ownerId' => $context['userId'], 'tags' => [], 'data' => ['description' => '', 'relatedId' => $related, 'customFields' => ['calendarSource' => $identity]]];
                $record = CalendarEventMapper::apply($record, 'dueAt', $ics, true);
                $record = $this->records->create($record)['record'];
            }
            $state = $this->store->state($context, $record['id']);
            $state['calendar'] = ['status' => 'synced', 'pending' => [], 'lastSynced' => Ids::now(), 'events' => [$url => [
                'url' => $url, 'uid' => $remote['uid'], 'calendarKey' => $key, 'deadlineId' => 'dueAt', 'ics' => $ics,
                'etag' => $etag, 'imported' => true, 'recordSnapshot' => CalendarEventMapper::snapshot(CalendarEventMapper::apply($record, 'dueAt', $ics, true), 'dueAt', true)]]];
            $this->store->saveState($context, $record['id'], $state);
            return ['record' => $record, 'created' => $created];
        } finally { $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE); }
    }

    /** Pull first; only one-sided changes proceed automatically, with explicit conflict choices. */
    public function reconcile(array $context, string $id, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $record = $this->records->get($id);
        $state = $this->store->state($context, $id);
        if ($state['calendar']['suppressed'] ?? false) { return ['status' => 'disconnected', 'changed' => false]; }
        $known = $state['calendar']['events'] ?? [];
        if ($known === []) { return ['status' => 'not-connected', 'changed' => false]; }
        if (!$this->store->settings($context)['calendarEnabled'] && !array_filter($known, static fn(array $event): bool => ($event['imported'] ?? false) === true)) {
            return ['status' => 'paused', 'changed' => false];
        }
        $direction = $input['direction'] ?? 'auto';
        if (!in_array($direction, ['auto', 'pull', 'push'], true)) { throw new ApiException(422, 'invalid_direction', 'Choose automatic, Calendar or Relations changes.'); }
        $incoming = $input['events'] ?? [];
        if (!is_array($incoming) || count($incoming) !== count($known)) { throw new ApiException(422, 'calendar_events_missing', 'Read every linked Calendar event before synchronising.'); }
        $received = array_column($incoming, null, 'url');
        foreach ($state['calendar']['pending'] ?? [] as $operation) {
            $actual = $received[$operation['url']] ?? null;
            if ($operation['method'] === 'PUT' && isset($actual['ics'], $actual['etag'])
                && CalendarEventMapper::sameWrite($operation['ics'], $actual['ics'])) {
                $this->calendar->acknowledge($context, $id, ['operationId' => $operation['id'], 'status' => 'synced', 'etag' => $this->etag($actual['etag'])]);
            }
        }
        $state = $this->store->state($context, $id);
        if ($state['calendar']['suppressed'] ?? false) { return ['status' => 'disconnected', 'changed' => false]; }
        $known = $state['calendar']['events'] ?? [];
        $next = $record; $updates = [];
        if ($direction !== 'pull') {
            foreach ($known as $event) { $next = CalendarEventMapper::retainDuration($next, $event); }
        }
        foreach ($known as $url => $event) {
            $this->calendar->requireCalendar($context, $event['calendarKey']);
            $actual = $received[$url] ?? null;
            if ($actual === null || ($actual['missing'] ?? false)) { return $this->conflict($context, $id, $state, 'A linked Calendar event is missing. Restore it in Calendar or disconnect the record.'); }
            $ics = $this->text($actual['ics'] ?? '', 131072); $etag = $this->etag($actual['etag'] ?? null);
            $remote = CalendarEventMapper::fields($ics); $base = CalendarEventMapper::fields($event['ics']);
            if ($remote['uid'] !== $base['uid']) { return $this->conflict($context, $id, $state, 'The linked Calendar event identifier changed. Review the connection.'); }
            $imported = ($event['imported'] ?? false) === true;
            $localSnapshot = CalendarEventMapper::snapshot($record, $event['deadlineId'], $imported);
            $localChanged = isset($event['recordSnapshot']) ? $localSnapshot !== $event['recordSnapshot']
                : !CalendarEventMapper::matchesLegacy($record, $event['deadlineId'], $base);
            $remoteChanged = $remote !== $base;
            if ($localChanged && $remoteChanged && $direction === 'auto') { return $this->conflict($context, $id, $state, 'This record and its Calendar event both changed. Choose which version to use.'); }
            if (($remoteChanged && !$localChanged && $direction !== 'push') || $direction === 'pull') {
                $next = CalendarEventMapper::apply($next, $event['deadlineId'], $ics, $imported);
            }
            if (($localChanged || $direction === 'push') && $remote['invitation']) {
                return $this->conflict($context, $id, $state, 'Make invitation changes in Calendar. Relations preserves its attendees and invitation workflow.');
            }
            $updates[$url] = array_replace($event, ['ics' => $ics, 'etag' => $etag]);
            // Preserve a local-dirty baseline until the conditional outbound write succeeds.
            if (!$localChanged || $direction === 'pull') { $updates[$url]['recordSnapshot'] = CalendarEventMapper::snapshot($next, $event['deadlineId'], $imported); }
        }
        $changed = $next !== $record;
        if ($changed) { $next = $this->records->update($id, $next)['record']; }
        foreach ($updates as &$event) {
            if ($direction === 'pull' || ($changed && ($event['recordSnapshot'] ?? null) === CalendarEventMapper::snapshot($record, $event['deadlineId'], ($event['imported'] ?? false) === true))) {
                $event['recordSnapshot'] = CalendarEventMapper::snapshot($next, $event['deadlineId'], ($event['imported'] ?? false) === true);
            }
        }
        unset($event);
        try {
            if ($changed) {
                // Accept only RecordService's own dirty-status change, never a new ETag or disconnect.
                $current = $this->store->state($context, $id);
                CalendarStateGuard::afterRecordSave($state['calendar'], $current['calendar']);
                $state = $current;
            }
            $state['calendar']['events'] = $updates;
            $state['calendar']['pending'] = array_filter($state['calendar']['pending'] ?? [], static fn(array $operation): bool => !isset($updates[$operation['url']]));
            $state['calendar']['status'] = 'synced'; $state['calendar']['error'] = null;
            $state['calendar']['lastSynced'] = Ids::now();
            $this->store->saveState($context, $id, $state);
        }
        catch (ApiException $error) {
            if (!$changed) { throw $error; }
            return ['status' => 'error', 'changed' => true, 'record' => $next, 'error' => 'The record was updated, but the Calendar connection changed concurrently. Refresh and retry.'];
        }
        return ['status' => 'synced', 'changed' => $changed, 'record' => $next];
    }

    private function conflict(array $context, string $id, array $state, string $message): array {
        $state['calendar']['status'] = 'conflict'; $state['calendar']['error'] = $message;
        $this->store->saveState($context, $id, $state);
        return ['status' => 'conflict', 'changed' => false, 'error' => $message];
    }

    private function eventUrl(array $context, string $calendarUri, string $uri): string {
        if ($uri === '' || in_array($uri, ['.', '..'], true) || preg_match('/[\/\\\\\x00-\x1f]/', $uri)) { throw new ApiException(422, 'invalid_event_uri', 'Choose an event from Calendar.'); }
        return $this->urls->getWebroot() . '/remote.php/dav/calendars/' . rawurlencode($context['userId']) . '/' . rawurlencode($calendarUri) . '/' . rawurlencode($uri);
    }

    private function date(string $value, DateTimeZone $zone): DateTimeImmutable {
        if (!preg_match('/\A\d{4}-\d{2}-\d{2}\z/', $value)) { throw new ApiException(422, 'calendar_range_invalid', 'Choose a valid date range.'); }
        $date = new DateTimeImmutable($value, $zone);
        if ($date->format('Y-m-d') !== $value) { throw new ApiException(422, 'calendar_range_invalid', 'Choose real calendar dates.'); }
        return $date;
    }

    private function text(mixed $value, int $max): string {
        if (!is_string($value) || $value === '' || strlen($value) > $max || str_contains($value, "\0")) { throw new ApiException(422, 'invalid_calendar_input', 'The Calendar selection is invalid. Reload it and retry.'); }
        return $value;
    }

    private function etag(mixed $value): string {
        $value = $this->text($value, 256);
        if (preg_match('/[\x00-\x1f\x7f]/', $value)) { throw new ApiException(422, 'invalid_etag', 'Calendar did not return a valid version.'); }
        return $value;
    }
}
