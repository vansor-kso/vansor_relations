<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use DateTimeImmutable;
use DateTimeZone;

/** Converts only deadline fields to deterministic, invitation-free calendar events. */
final class DeadlineEvents {
    private const FIELDS = [
        'organization' => ['nextReviewAt' => 'Relationship review'],
        'person' => ['nextReviewAt' => 'Contact review'],
        'task' => ['dueAt' => 'Follow-up'],
        'opportunity' => ['expectedCloseAt' => 'Opportunity deadline'],
        'agreement' => ['renewalAt' => 'Agreement renewal', 'endAt' => 'Agreement ends'],
        'document' => ['expiresAt' => 'Document review'],
        'project' => ['endAt' => 'Project deadline'],
        'funding' => ['nextReviewAt' => 'Funding review'],
        'initiative' => ['dueAt' => 'Initiative review / delivery'],
    ];

    public static function items(array $record): array {
        if ($record['deletedAt'] !== null || in_array($record['status'], ['archived', 'cancelled'], true)) {
            return [];
        }
        $result = [];
        foreach (self::FIELDS[$record['kind']] ?? [] as $field => $label) {
            if (self::validDate($record['data'][$field] ?? null)) {
                $result[$field] = ['date' => substr($record['data'][$field], 0, 10), 'label' => $label];
                if ($record['kind'] === 'task' && str_contains($record['data'][$field], 'T')) {
                    $instant = new DateTimeImmutable($record['data'][$field]);
                    $result[$field]['instant'] = $instant->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
                    if (self::validDate($record['data']['endAt'] ?? null) && str_contains($record['data']['endAt'], 'T')) {
                        $end = new DateTimeImmutable($record['data']['endAt']);
                        if ($end > $instant) { $result[$field]['endInstant'] = $end->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'); }
                    }
                }
            }
        }
        if (in_array($record['kind'], ScheduledDates::KINDS, true)) {
            foreach ($record['data']['scheduledDates'] ?? [] as $date) {
                if (!self::validDate($date['dueAt'] ?? null)) { continue; }
                $event = ['date' => substr($date['dueAt'], 0, 10),
                    'label' => $record['visibility'] === 'restricted' ? 'Scheduled date' : $date['label'],
                    'done' => ($date['completed'] ?? false) === true];
                if (str_contains($date['dueAt'], 'T')) {
                    $event['instant'] = (new DateTimeImmutable($date['dueAt']))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
                }
                $result['scheduled:' . $date['id']] = $event;
            }
        }
        $noticeBase = $result['renewalAt']['date'] ?? $result['endAt']['date'] ?? null;
        if ($record['kind'] === 'agreement' && $noticeBase !== null && ($record['data']['noticeDays'] ?? 0) > 0) {
            $date = new DateTimeImmutable($noticeBase, new DateTimeZone('UTC'));
            $result['noticeAt'] = ['date' => $date->modify('-' . (int)$record['data']['noticeDays'] . ' days')->format('Y-m-d'), 'label' => 'Agreement notice deadline'];
        }
        if ($record['kind'] === 'project') {
            foreach ($record['data']['milestones'] ?? [] as $index => $milestone) {
                if (!self::validDate($milestone['dueAt'] ?? null)) {
                    continue;
                }
                $key = 'milestone.' . ($milestone['id'] ?? 'legacy-' . $index);
                $label = $record['visibility'] === 'restricted' ? 'Project milestone' : 'Milestone: ' . $milestone['name'];
                $result[$key] = ['date' => substr($milestone['dueAt'], 0, 10), 'label' => $label, 'done' => ($milestone['done'] ?? false) === true];
            }
        }
        if ($record['kind'] === 'funding') {
            foreach (FundingApplications::dates($record) as $key => $date) {
                if (!self::validDate($date['date'])) { continue; }
                $event = ['date' => substr($date['date'], 0, 10), 'label' => $record['visibility'] === 'restricted' ? 'Funding application date' : $date['label'], 'done' => $date['done']];
                if (str_contains($date['date'], 'T')) {
                    $event['instant'] = (new DateTimeImmutable($date['date']))->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
                }
                $result[$key] = $event;
            }
            $phases = $record['data']['deadlines'] ?? [];
            if ($phases === [] && ($record['data']['deadlineStatus'] ?? '') === 'confirmed' && self::validDate($record['data']['deadlineAt'] ?? null)) {
                $result['deadlineAt'] = ['date' => $record['data']['deadlineAt'], 'label' => 'Funding deadline'];
            }
            foreach ($phases as $phase) {
                if (($phase['dateStatus'] ?? '') !== 'confirmed' || !self::validDate($phase['dueAt'] ?? null)) {
                    continue;
                }
                $label = $record['visibility'] === 'restricted' ? 'Funding deadline' : 'Funding: ' . $phase['name'];
                if (!empty($phase['condition'])) { $label .= ' (conditional)'; }
                $event = ['date' => $phase['dueAt'], 'label' => $label, 'done' => ($phase['done'] ?? false) === true];
                if (!empty($phase['time']) && !empty($phase['timezone'])) {
                    $local = new DateTimeImmutable($phase['dueAt'] . ' ' . $phase['time'], new DateTimeZone($phase['timezone']));
                    $event['instant'] = $local->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
                }
                $result['funding.' . $phase['id']] = $event;
            }
        }
        return $result;
    }

    /** Deck receives the earliest confirmed cutoff and an explicitly planned start. */
    public static function deckDates(array $record): array {
        $items = self::items($record);
        if ($record['kind'] === 'funding') { unset($items['nextReviewAt']); }
        $items = array_filter($items, static fn(array $item): bool => !($item['done'] ?? false));
        usort($items, static fn(array $a, array $b): int => strcmp($a['instant'] ?? $a['date'] . 'T12:00:00Z', $b['instant'] ?? $b['date'] . 'T12:00:00Z'));
        $first = $items[0] ?? null;
        $due = $first === null ? null : ($first['instant'] ?? $first['date'] . 'T12:00:00Z');
        if ($due === null && in_array($record['kind'], ['funding', 'initiative'], true) && self::validDate($record['data']['endAt'] ?? null)) {
            $due = substr($record['data']['endAt'], 0, 10) . 'T12:00:00Z';
        }
        $start = in_array($record['kind'], ['funding', 'project', 'initiative'], true) && self::validDate($record['data']['startAt'] ?? null)
            ? substr($record['data']['startAt'], 0, 10) . 'T00:00:00Z' : null;
        if ($start !== null && ($due === null || $start > $due)) { $start = null; }
        return ['startdate' => $start, 'duedate' => $due];
    }

    public static function uid(array $record, string $deadline): string {
        return 'vansor-' . hash('sha256', $record['workspaceId'] . '/' . $record['id'] . '/' . $deadline);
    }

    /** Exact cutoffs retain their instant; date-only entries remain all-day events. */
    public static function ics(array $record, string $key, array $deadline, string $sourceUrl, ?array $fundingReminders = null): string {
        $start = new DateTimeImmutable($deadline['date'], new DateTimeZone('UTC'));
        $done = ($deadline['done'] ?? false) || !empty($record['data']['completedAt']) || in_array($record['status'], ['completed', 'done'], true)
            || ($record['kind'] === 'opportunity' && in_array($record['data']['stage'] ?? '', ['won', 'lost'], true))
            || ($record['kind'] === 'project' && ($record['data']['deliveryStatus'] ?? '') === 'completed');
        $done = $done || ($record['kind'] === 'initiative' && ($record['data']['stage'] ?? '') === 'completed');
        $summary = ($record['visibility'] === 'restricted' ? 'Private Relations deadline' : $record['name']) . ' — ' . $deadline['label'];
        if ($done) {
            $summary = 'Completed: ' . $summary;
        }
        // RFC5545: a DATE-TIME event without DTEND is an instantaneous marker.
        $when = !empty($deadline['instant'])
            ? ['DTSTART:' . (new DateTimeImmutable($deadline['instant']))->format('Ymd\THis\Z')]
            : ['DTSTART;VALUE=DATE:' . $start->format('Ymd'), 'DTEND;VALUE=DATE:' . $start->modify('+1 day')->format('Ymd')];
        if (!empty($deadline['instant']) && !empty($deadline['endInstant'])) { $when[] = 'DTEND:' . (new DateTimeImmutable($deadline['endInstant']))->format('Ymd\THis\Z'); }
        $lines = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VANSOR//Relations//EN', 'CALSCALE:GREGORIAN',
            'BEGIN:VEVENT', 'UID:' . self::uid($record, $key) . '@vansor-relations.invalid',
            'DTSTAMP:' . gmdate('Ymd\THis\Z', strtotime($record['updatedAt'])),
            ...$when,
            'SUMMARY:' . self::escape($summary), 'DESCRIPTION:' . self::escape('Open the source record in Relations. Access is checked by Nextcloud.'),
            'URL:' . $sourceUrl, 'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'STATUS:CONFIRMED',
            ...FundingReminders::lines(FundingReminders::days($record, $deadline, $fundingReminders)),
            'END:VEVENT', 'END:VCALENDAR',
        ];
        return implode("\r\n", array_map(self::fold(...), $lines)) . "\r\n";
    }

    private static function validDate(mixed $date): bool {
        if (!is_string($date) || !preg_match('/\A(\d{4})-(\d{2})-(\d{2})(?:T.*)?\z/D', $date, $parts)) {
            return false;
        }
        return checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1]);
    }

    private static function escape(string $value): string {
        return str_replace(["\\", "\r\n", "\r", "\n", ';', ','], ['\\\\', '\\n', '\\n', '\\n', '\\;', '\\,'], $value);
    }

    /** Fold at 75 octets without splitting a UTF-8 character. */
    private static function fold(string $line): string {
        $parts = [];
        while (strlen($line) > 75) {
            $part = mb_strcut($line, 0, 75, 'UTF-8');
            $parts[] = $part;
            $line = ' ' . substr($line, strlen($part));
        }
        $parts[] = $line;
        return implode("\r\n", $parts);
    }
}
