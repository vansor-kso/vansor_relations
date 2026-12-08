<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\CalendarEventMapper;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\FundingReminders;
use OCA\VansorRelations\Exception\ApiException;
use OCP\Calendar\ICalendar;
use OCP\Calendar\ICalendarIsShared;
use OCP\Calendar\ICalendarIsWritable;
use OCP\Calendar\ICreateFromString;
use OCP\Calendar\IManager;
use OCP\IURLGenerator;

/** Plans permission-checked CalDAV operations; the user's browser executes them. */
final class CalendarIntegrationService {
    public function __construct(private IManager $calendars, private IntegrationStore $store, private IURLGenerator $urls) {
    }

    public function calendars(array $context): array {
        $items = [];
        foreach ($this->calendars->getCalendarsForPrincipal('principals/users/' . $context['userId']) as $calendar) {
            if ($calendar->isDeleted() || !$calendar instanceof ICreateFromString || !$calendar instanceof ICalendarIsWritable || !$calendar->isWritable()) {
                continue;
            }
            $items[] = ['key' => $calendar->getKey(), 'uri' => $calendar->getUri(), 'name' => $calendar->getDisplayName() ?: $calendar->getUri(), 'color' => $calendar->getDisplayColor(), 'writable' => true,
                'shared' => $calendar instanceof ICalendarIsShared && $calendar->isShared()];
        }
        return $items;
    }

    public function requireCalendar(array $context, string $key): ICalendar {
        foreach ($this->calendars->getCalendarsForPrincipal('principals/users/' . $context['userId']) as $calendar) {
            if ($calendar->getKey() === $key && !$calendar->isDeleted() && $calendar instanceof ICreateFromString && $calendar instanceof ICalendarIsWritable && $calendar->isWritable()) {
                return $calendar;
            }
        }
        throw new ApiException(403, 'calendar_unavailable', 'Choose a calendar that Nextcloud currently allows you to edit.');
    }

    public function pending(array $context, array $records): array {
        if (!$this->store->settings($context)['calendarEnabled']) {
            return [];
        }
        $ids = array_unique([...array_keys($records), ...$this->store->recordIds($context)]);
        return array_values(array_filter($ids, function (string $id) use ($context, $records): bool {
            $record = $records[$id] ?? null;
            $state = $this->store->state($context, $id)['calendar'];
            if ($state['suppressed'] ?? false) { return false; }
            if ($record === null && empty($state['events']) && empty($state['pending'])) {
                return false;
            }
            if ($record !== null && DeadlineEvents::items($record) === [] && empty($state['events']) && empty($state['pending'])) {
                return false;
            }
            return ($state['syncedFingerprint'] ?? '') !== $this->fingerprint($context, $record);
        }));
    }

    /** Persist the exact operations before execution, enabling safe timeout recovery. */
    public function plan(array $context, string $id, ?array $record): array {
        $state = $this->store->state($context, $id);
        $settings = $this->store->settings($context);
        if ($state['calendar']['suppressed'] ?? false) { return ['operations' => [], 'status' => 'disconnected']; }
        $known = $state['calendar']['events'] ?? [];
        $imported = array_filter($known, static fn(array $event): bool => ($event['imported'] ?? false) === true);
        if (($state['calendar']['status'] ?? '') === 'conflict') {
            return ['operations' => [], 'status' => 'conflict'];
        }
        if (!$settings['calendarEnabled'] && $imported === []) {
            return ['operations' => [], 'status' => 'paused'];
        }
        $fingerprint = $this->fingerprint($context, $record);
        $desired = [];
        if ($settings['calendarEnabled'] && $imported === [] && $record !== null && DeadlineEvents::items($record) !== []) {
            $calendar = $this->requireCalendar($context, $settings['calendarKey']);
            foreach (DeadlineEvents::items($record) as $key => $deadline) {
                $uid = DeadlineEvents::uid($record, $key);
                $url = $this->urls->getWebroot() . '/remote.php/dav/calendars/' . rawurlencode($context['userId']) . '/' . rawurlencode($calendar->getUri()) . '/' . $uid . '.ics';
                $ics = DeadlineEvents::ics($record, $key, $deadline, $this->sourceUrl($record), FundingReminders::forWorkspace($context));
                if (isset($known[$url])) { $ics = CalendarEventMapper::desired($record, $key, $known[$url], $ics, FundingReminders::forWorkspace($context)); }
                $desired[$url] = ['url' => $url, 'uid' => $uid . '@vansor-relations.invalid', 'ics' => $ics, 'calendarKey' => $calendar->getKey(), 'deadlineId' => $key,
                    'recordSnapshot' => CalendarEventMapper::snapshot($record, $key)];
            }
        }
        foreach ($imported as $url => $event) {
            if ($record === null || $record['deletedAt'] !== null) {
                $state['calendar']['status'] = 'conflict';
                $state['calendar']['error'] = 'The source record was removed. Its original Calendar event was kept; restore or disconnect the record.';
                $this->store->saveState($context, $id, $state);
                return ['operations' => [], 'status' => 'conflict'];
            }
            $this->requireCalendar($context, $event['calendarKey']);
            $desired[$url] = array_replace($event, ['ics' => CalendarEventMapper::desired($record, $event['deadlineId'], $event, $event['ics']),
                'recordSnapshot' => CalendarEventMapper::snapshot($record, $event['deadlineId'], true)]);
        }
        // Include unacknowledged writes: the network may have timed out after PUT.
        foreach ($state['calendar']['pending'] ?? [] as $operation) {
            if ($operation['method'] === 'PUT' && !isset($known[$operation['url']])) {
                $known[$operation['url']] = $operation;
            }
        }
        $operations = [];
        foreach ($known as $url => $event) {
            if (!isset($desired[$url])) {
                $this->requireCalendar($context, $event['calendarKey']);
                $operations[] = $this->operation('DELETE', $event, $event['etag'] ?? null, $event['ics'] ?? '');
            }
        }
        foreach ($desired as $url => $event) {
            $previous = $known[$url] ?? [];
            if (($previous['ics'] ?? '') !== $event['ics'] || empty($previous['etag'])) {
                $operations[] = $this->operation('PUT', $event, $previous['etag'] ?? null, $previous['ics'] ?? '');
            }
        }
        $state['calendar']['pending'] = array_column($operations, null, 'id');
        $state['calendar']['fingerprint'] = $fingerprint;
        $state['calendar']['status'] = $operations === [] ? 'synced' : 'pending';
        $state['calendar']['error'] = null;
        if ($operations === []) {
            $state['calendar']['syncedFingerprint'] = $fingerprint;
            foreach ($desired as $url => $event) {
                $state['calendar']['events'][$url] = array_replace($known[$url] ?? [], $event);
            }
        }
        $this->store->saveState($context, $id, $state);
        return ['operations' => $operations, 'status' => $state['calendar']['status']];
    }

    public function acknowledge(array $context, string $id, array $result): array {
        $state = $this->store->state($context, $id);
        $operationId = $result['operationId'] ?? '';
        $operation = is_string($operationId) ? ($state['calendar']['pending'][$operationId] ?? null) : null;
        if ($operation === null) {
            throw new ApiException(409, 'sync_plan_changed', 'The synchronization plan changed. Retry with the current record.');
        }
        if (($result['status'] ?? '') === 'error') {
            $state['calendar']['status'] = 'error';
            $state['calendar']['error'] = mb_substr(is_string($result['error'] ?? null) ? $result['error'] : 'Calendar synchronization failed. Retry when the calendar is available.', 0, 400);
        } elseif (($result['status'] ?? '') === 'synced') {
            $etag = $result['etag'] ?? null;
            if ($operation['method'] === 'PUT' && (!is_string($etag) || strlen($etag) > 256 || preg_match('/[\x00-\x1f\x7f]/', $etag) || $etag === '')) {
                throw new ApiException(422, 'invalid_etag', 'A successful calendar write must return its current ETag.');
            }
            if ($operation['method'] === 'DELETE') {
                unset($state['calendar']['events'][$operation['url']]);
            } else {
                $state['calendar']['events'][$operation['url']] = array_replace($operation, ['etag' => $etag]);
            }
            unset($state['calendar']['pending'][$operationId]);
            $state['calendar']['error'] = null;
            $state['calendar']['lastSynced'] = Ids::now();
            $state['calendar']['status'] = empty($state['calendar']['pending']) ? 'synced' : 'pending';
            if (empty($state['calendar']['pending'])) {
                $state['calendar']['syncedFingerprint'] = $state['calendar']['fingerprint'];
            }
        } else {
            throw new ApiException(422, 'invalid_sync_result', 'Choose synced or error for the operation result.');
        }
        $this->store->saveState($context, $id, $state);
        return $this->summary($context, $id);
    }

    public function summary(array $context, string $id): array {
        $state = $this->store->state($context, $id)['calendar'];
        $imported = array_filter($state['events'] ?? [], static fn(array $event): bool => ($event['imported'] ?? false) === true);
        if ($state['suppressed'] ?? false) { return ['status' => 'disconnected', 'lastSynced' => $state['lastSynced'] ?? null, 'error' => null, 'eventCount' => 0, 'pendingCount' => 0]; }
        return ['status' => $this->store->settings($context)['calendarEnabled'] || $imported !== [] ? $state['status'] : 'paused', 'lastSynced' => $state['lastSynced'] ?? null, 'error' => $state['error'] ?? null,
            'eventCount' => count($state['events'] ?? []), 'pendingCount' => count($state['pending'] ?? [])];
    }

    public function failed(array $context, string $id, string $message): void {
        $state = $this->store->state($context, $id);
        $state['calendar']['status'] = 'error';
        $state['calendar']['error'] = mb_substr($message, 0, 400);
        $this->store->saveState($context, $id, $state);
    }

    public function sourceUrl(array $record): string {
        $view = match ($record['kind']) {
            'funding' => 'funding-overview', 'initiative' => ($record['data']['initiativeType'] ?? '') === 'funding' ? 'funding-priorities' : 'products',
            'organization', 'person' => 'address-book', 'task' => 'tasks',
            'project' => 'projects', 'opportunity' => 'pipeline', 'document' => 'documents',
            'agreement' => 'agreements', 'interaction' => 'activity', 'relationship' => 'relationships',
            default => 'overview',
        };
        return $this->urls->linkToRouteAbsolute('vansor_relations.page.index') . '#' . $view . '/' . rawurlencode($record['id']);
    }

    private function fingerprint(array $context, ?array $record): string {
        return hash('sha256', json_encode([$record['revision'] ?? null, $record['deletedAt'] ?? null, $this->store->settings($context)['calendarKey'], $record !== null && $record['kind'] === 'funding' ? FundingReminders::forWorkspace($context) : null], JSON_THROW_ON_ERROR));
    }

    private function operation(string $method, array $event, ?string $etag, string $previous): array {
        $event['method'] = $method;
        $event['etag'] = $etag;
        $event['previousIcs'] = $previous;
        $event['id'] = hash('sha256', $method . $event['url'] . ($method === 'PUT' ? $event['ics'] : '') . ($etag ?? ''));
        return $event;
    }
}
