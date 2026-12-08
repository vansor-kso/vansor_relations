<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use DateTimeImmutable;
use DateTimeZone;
use OCA\VansorRelations\Exception\ApiException;
use Sabre\VObject\Component\VCalendar;
use Sabre\VObject\Reader;

/** Maps one invitation-free event without flattening recurrences or losing its timezone. */
final class CalendarEventMapper {
    public static function read(string $ics): VCalendar {
        if (strlen($ics) > 131072 || str_contains($ics, "\0")) {
            throw new ApiException(422, 'calendar_event_too_large', 'Choose an event smaller than 128 KiB.');
        }
        try { $calendar = Reader::read($ics); } catch (\Throwable) {
            throw new ApiException(422, 'invalid_calendar_event', 'Calendar did not return a valid event.');
        }
        if (!$calendar instanceof VCalendar || count($calendar->select('VEVENT')) !== 1) {
            throw new ApiException(422, 'calendar_series_unsupported', 'Import a single event. Recurring series remain managed in Calendar.');
        }
        $event = $calendar->VEVENT;
        if (isset($event->RRULE) || isset($event->{'RECURRENCE-ID'}) || isset($event->RDATE) || isset($event->EXDATE)) {
            throw new ApiException(422, 'calendar_series_unsupported', 'Recurring series remain managed in Calendar; choose a separate event to connect.');
        }
        if (!isset($event->UID) || !isset($event->DTSTART)) {
            throw new ApiException(422, 'invalid_calendar_event', 'The event needs a stable identifier and a start date.');
        }
        return $calendar;
    }

    /** A bounded, semantic snapshot excludes server housekeeping timestamps. */
    public static function fields(string $ics): array {
        $event = self::read($ics)->VEVENT;
        $allDay = !$event->DTSTART->hasTime();
        $start = $event->DTSTART->getDateTime();
        $end = isset($event->DTEND) ? $event->DTEND->getDateTime() : null;
        if ($end === null && isset($event->DURATION)) { $end = $start->add(\Sabre\VObject\DateTimeParser::parseDuration((string)$event->DURATION)); }
        if ($end === null && $allDay) { $end = $start->modify('+1 day'); }
        $tags = isset($event->CATEGORIES) ? $event->CATEGORIES->getParts() : [];
        $tags = array_values(array_unique(array_filter(array_map('strval', $tags))));
        sort($tags);
        $completed = (string)($event->{'X-VANSOR-COMPLETED'} ?? '') === 'TRUE';
        $name = (string)($event->SUMMARY ?? 'Calendar event');
        if ($completed && str_starts_with($name, 'Completed: ')) { $name = substr($name, 11); }
        return ['uid' => (string)$event->UID, 'name' => $name, 'completed' => $completed,
            'description' => (string)($event->DESCRIPTION ?? ''), 'tags' => $tags,
            'start' => $start->format($allDay ? 'Y-m-d' : 'Y-m-d\TH:i:sP'),
            'end' => $end?->format($allDay ? 'Y-m-d' : 'Y-m-d\TH:i:sP'),
            'allDay' => $allDay, 'timezone' => $start->getTimezone()->getName(),
            'cancelled' => (string)($event->STATUS ?? '') === 'CANCELLED',
            'invitation' => isset($event->ATTENDEE) || isset($event->ORGANIZER)];
    }

    /** A timeout is recovered only when both the mapped event and every alarm were saved. */
    public static function sameWrite(string $actual, string $expected): bool {
        return self::fields($actual) === self::fields($expected)
            && FundingReminders::alarmSignature(self::read($actual)->VEVENT) === FundingReminders::alarmSignature(self::read($expected)->VEVENT);
    }

    /** Only mapped fields participate in conflict detection; unrelated edits are preserved. */
    public static function snapshot(array $record, string $key, bool $imported = false): array {
        $data = $record['data'];
        if ($record['kind'] === 'task' && $imported) {
            $tags = $record['tags']; sort($tags);
            return ['name' => $record['name'], 'description' => $data['description'] ?? '', 'tags' => $tags,
                'dueAt' => $data['dueAt'] ?? null, 'startAt' => $data['startAt'] ?? null, 'endAt' => $data['endAt'] ?? null,
                'status' => $record['status']];
        }
        return ['deadline' => DeadlineEvents::items($record)[$key] ?? null,
            'name' => $record['name'], 'visibility' => $record['visibility'], 'status' => $record['status']];
    }

    /** Pull dates into their original fields; task imports additionally own title, notes and tags. */
    public static function apply(array $record, string $key, string $ics, bool $imported = false): array {
        $remote = self::fields($ics);
        $data = $record['data'];
        if ($record['kind'] === 'task' && $imported) {
            $record['name'] = mb_substr($remote['name'], 0, 255);
            $record['tags'] = array_slice(array_map(static fn(string $tag): string => mb_substr($tag, 0, 100), $remote['tags']), 0, 80);
            $data['description'] = mb_substr($remote['description'], 0, 30000);
            $data['startAt'] = $remote['start']; $data['endAt'] = $remote['end'];
            $data['dueAt'] = $remote['start'];
            if ($remote['cancelled']) { $record['status'] = 'cancelled'; $data['completedAt'] = null; }
            elseif ($remote['completed']) { $record['status'] = 'completed'; }
            elseif (in_array($record['status'], ['cancelled', 'completed', 'done'], true)) { $record['status'] = 'open'; $data['completedAt'] = null; }
        } elseif (str_starts_with($key, 'scheduled:')) {
            $found = false;
            foreach ($data['scheduledDates'] ?? [] as $index => $date) {
                if ($date['id'] !== substr($key, 10)) { continue; }
                $found = true;
                $data['scheduledDates'][$index]['dueAt'] = $remote['start'];
            }
            if (!$found) { throw new ApiException(409, 'calendar_date_missing', 'The linked named date was removed. Review this connection.'); }
        } elseif (str_starts_with($key, 'application:')) {
            $data = FundingApplications::applyCalendarDate($data, $key, $remote['start']);
        } elseif (str_starts_with($key, 'funding.')) {
            $found = false;
            foreach ($data['deadlines'] as &$phase) {
                if ($phase['id'] !== substr($key, 8)) { continue; }
                $found = true;
                $zone = new DateTimeZone($phase['timezone'] ?? ($remote['timezone'] ?: 'UTC'));
                $date = new DateTimeImmutable($remote['start']);
                if (!$remote['allDay']) { $date = $date->setTimezone($zone); }
                $phase['dueAt'] = $date->format('Y-m-d');
                $phase['time'] = $remote['allDay'] ? '' : $date->format('H:i');
                $phase['timezone'] = $remote['allDay'] ? '' : $zone->getName();
                $phase['dateStatus'] = 'confirmed';
            }
            unset($phase);
            if (!$found) { throw new ApiException(409, 'calendar_phase_missing', 'The linked funding phase was removed. Review this connection.'); }
        } elseif (str_starts_with($key, 'milestone.')) {
            $found = false;
            foreach ($data['milestones'] as $index => &$milestone) {
                if (($milestone['id'] ?? 'legacy-' . $index) !== substr($key, 10)) { continue; }
                $found = true; $milestone['dueAt'] = $remote['start'];
            }
            unset($milestone);
            if (!$found) { throw new ApiException(409, 'calendar_phase_missing', 'The linked milestone was removed. Review this connection.'); }
        } elseif ($key === 'noticeAt') {
            throw new ApiException(409, 'calendar_derived_deadline', 'Agreement notice dates are calculated. Change the agreement renewal or notice period in Relations.');
        } else {
            if (!array_key_exists($key, DeadlineEvents::items($record))) {
                throw new ApiException(409, 'calendar_deadline_missing', 'The linked deadline was removed. Review this connection.');
            }
            $data[$key] = $remote['start'];
        }
        $record['data'] = $data;
        return $record;
    }

    /** Preserve UID, timezone components, alarms and other unmodelled event properties. */
    public static function desired(array $record, string $key, array $known, string $fallback, ?array $fundingReminders = null): string {
        $calendar = self::read($known['ics']);
        $event = $calendar->VEVENT;
        $imported = ($known['imported'] ?? false) === true;
        $alarmChanged = false;
        if (!$imported && $record['kind'] === 'funding') {
            $days = FundingReminders::days($record, DeadlineEvents::items($record)[$key] ?? [], $fundingReminders);
            $alarmChanged = FundingReminders::apply($event, $days);
            if ($alarmChanged && (isset($event->ATTENDEE) || isset($event->ORGANIZER))) {
                throw new ApiException(409, 'calendar_invitation_readonly', 'Make reminder changes in Calendar for invitations. Relations does not send attendee updates.');
            }
        }
        if (isset($known['recordSnapshot']) && self::snapshot($record, $key, $imported) === $known['recordSnapshot']) { return $alarmChanged ? $calendar->serialize() : $known['ics']; }
        if ($imported) {
            $data = $record['data'];
            if (isset($event->ATTENDEE) || isset($event->ORGANIZER)) {
                if (self::snapshot($record, $key, true) !== ($known['recordSnapshot'] ?? [])) {
                    throw new ApiException(409, 'calendar_invitation_readonly', 'Invitations can be imported, but changes must be made in Calendar to preserve its invitation workflow.');
                }
                return $known['ics'];
            }
            $done = in_array($record['status'], ['completed', 'done'], true);
            $event->SUMMARY = ($done ? 'Completed: ' : '') . $record['name'];
            $event->{'X-VANSOR-COMPLETED'} = $done ? 'TRUE' : 'FALSE';
            $event->DESCRIPTION = $data['description'] ?? '';
            unset($event->CATEGORIES);
            if ($record['tags'] !== []) { $event->add('CATEGORIES', $record['tags']); }
            $start = $data['dueAt'] ?? $data['startAt'] ?? null;
            if (!$start) { throw new ApiException(409, 'calendar_date_required', 'A connected Calendar event needs a start or deadline. Disconnect it before clearing the date.'); }
            self::setDate($event, 'DTSTART', $start);
            if (!empty($data['endAt'])) {
                if ((new DateTimeImmutable($data['endAt'])) <= (new DateTimeImmutable($start))) {
                    throw new ApiException(409, 'calendar_duration_invalid', 'The Calendar event end must be after its deadline/start. Review the connected task dates.');
                }
                self::setDate($event, 'DTEND', $data['endAt']);
            }
            elseif (isset($event->DTEND)) { unset($event->DTEND); }
            unset($event->DURATION);
            $event->STATUS = $record['status'] === 'cancelled' ? 'CANCELLED' : 'CONFIRMED';
        } else {
            $desired = self::read($fallback)->VEVENT;
            foreach (['DTSTART', 'DTEND'] as $field) {
                if (isset($desired->$field)) {
                    $value = $desired->$field->getDateTime()->format($desired->$field->hasTime() ? 'Y-m-d\TH:i:sP' : 'Y-m-d');
                    self::setDate($event, $field, $value);
                } else { unset($event->$field); }
            }
            if (isset($event->DTEND)) { unset($event->DURATION); }
            // Preserve external wording on date-only edits, but keep privacy and completion current.
            $before = $known['recordSnapshot'] ?? [];
            $after = self::snapshot($record, $key);
            $titleChanged = false;
            foreach (['name', 'visibility', 'status'] as $field) {
                if (isset($before[$field]) && $before[$field] !== $after[$field]) { $titleChanged = true; }
            }
            foreach (['label', 'done'] as $field) {
                if (($before['deadline'][$field] ?? null) !== ($after['deadline'][$field] ?? null)) { $titleChanged = true; }
            }
            if ($titleChanged || $record['visibility'] === 'restricted') { $event->SUMMARY = (string)$desired->SUMMARY; }
        }
        $event->DTSTAMP = gmdate('Ymd\THis\Z', strtotime($record['updatedAt']));
        return $calendar->serialize();
    }

    private static function setDate(object $event, string $field, string $value): void {
        $allDay = strlen($value) === 10;
        $previousZone = isset($event->$field) && $event->$field->hasTime() ? $event->$field->getDateTime()->getTimezone() : new DateTimeZone('UTC');
        $date = new DateTimeImmutable($value, $previousZone);
        unset($event->$field);
        if ($allDay) { $event->add($field, $date->format('Ymd'), ['VALUE' => 'DATE']); }
        else {
            $date = $date->setTimezone($previousZone);
            $event->add($field, $date, $previousZone->getName() === 'UTC' ? [] : ['TZID' => $previousZone->getName()]);
        }
    }

    /** Legacy outbound links have no snapshot; compare their exact mapped date before a first pull. */
    public static function matchesLegacy(array $record, string $key, array $remote): bool {
        $deadline = DeadlineEvents::items($record)[$key] ?? null;
        if ($deadline === null) { return false; }
        if (isset($deadline['instant'])) {
            return (new DateTimeImmutable($deadline['instant']))->getTimestamp() === (new DateTimeImmutable($remote['start']))->getTimestamp();
        }
        return $remote['allDay'] && $deadline['date'] === substr($remote['start'], 0, 10);
    }

    /** Moving a linked deadline also moves an unchanged event end, retaining its duration. */
    public static function retainDuration(array $record, array $known): array {
        $before = $known['recordSnapshot'] ?? [];
        $data = $record['data'];
        $oldStart = $before['dueAt'] ?? null; $newStart = $data['dueAt'] ?? null;
        $oldEnd = $before['endAt'] ?? null;
        if ($record['kind'] !== 'task' || !($known['imported'] ?? false) || !$oldStart || !$newStart || !$oldEnd
            || $oldStart === $newStart || ($data['endAt'] ?? null) !== $oldEnd) { return $record; }
        $duration = (new DateTimeImmutable($oldEnd))->getTimestamp() - (new DateTimeImmutable($oldStart))->getTimestamp();
        if ($duration < 0) { throw new ApiException(409, 'calendar_duration_invalid', 'Review the event start and end before synchronising.'); }
        $end = (new DateTimeImmutable($newStart))->modify('+' . $duration . ' seconds');
        $record['data']['endAt'] = $end->format(strlen($newStart) === 10 ? 'Y-m-d' : 'Y-m-d\TH:i:sP');
        if (($data['startAt'] ?? null) === ($before['startAt'] ?? null) && ($before['startAt'] ?? null) === $oldStart) {
            $record['data']['startAt'] = $newStart;
        }
        return $record;
    }
}
