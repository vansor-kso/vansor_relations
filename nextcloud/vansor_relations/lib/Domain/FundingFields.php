<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Preserve programme uncertainty while validating repeatable deadline phases. */
final class FundingFields {
    public const DATE_STATUSES = ['confirmed', 'provisional', 'rolling', 'unknown', 'planned', 'window', 'awaiting', 'portal'];

    /** Validate relationships between already typed scalar fields and phase details. */
    public static function normalize(array $data): array {
        if (array_key_exists('partnerNeeds', $data) || array_key_exists('partnerAssignments', $data)) { $data = array_replace($data, FundingPartners::normalize($data)); }
        if (array_key_exists('applications', $data)) { $data['applications'] = FundingApplications::normalize($data['applications']); }
        foreach ([['amountMin', 'amountMax'], ['referenceMin', 'referenceMax'], ['startAt', 'endAt'], ['windowStartMonth', 'windowEndMonth']] as [$start, $end]) {
            if (isset($data[$start], $data[$end]) && $data[$start] !== '' && $data[$end] !== '' && $data[$start] > $data[$end]) {
                self::fail($end, 'The upper bound must be on or after the lower bound.');
            }
        }
        if (isset($data['latitude']) !== isset($data['longitude'])) {
            self::fail('latitude', 'Provide both coordinates or leave both unknown.');
        }
        // Repeatable phases are authoritative; a scalar cutoff is only a fallback.
        if (empty($data['deadlines']) || !empty($data['deadlineAt'])) {
            self::dateStatus($data['deadlineAt'] ?? null, $data['deadlineStatus'] ?? 'unknown', 'deadlineAt');
        }
        if (array_key_exists('deadlines', $data)) {
            if (!is_array($data['deadlines']) || !array_is_list($data['deadlines']) || count($data['deadlines']) > 200) {
                self::fail('deadlines', 'Provide at most 200 deadline phases.');
            }
            $seen = [];
            foreach ($data['deadlines'] as &$phase) {
                $phase = self::phase($phase);
                if (isset($seen[$phase['id']])) {
                    self::fail('deadlines.id', 'Deadline identifiers must be unique within the funding record.');
                }
                $seen[$phase['id']] = true;
            }
            unset($phase);
        }
        return $data;
    }

    /** A stable identifier links an edited phase to the same Calendar event. */
    private static function phase(mixed $phase): array {
        $allowed = ['id', 'name', 'dueAt', 'dateStatus', 'dateText', 'time', 'timezone', 'condition', 'sourceUrl', 'sourceReference', 'done'];
        if (!is_array($phase) || array_is_list($phase) || array_diff(array_keys($phase), $allowed)) {
            self::fail('deadlines', 'Each deadline must contain only supported phase fields.');
        }
        $phase['id'] ??= Ids::uuid();
        if (!is_string($phase['id']) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $phase['id']) !== 1) {
            self::fail('deadlines.id', 'Use a stable identifier with letters, digits, underscores or hyphens.');
        }
        $phase['name'] = DetailedFields::validate('deadlines.name', $phase['name'] ?? '', ['type' => 'text']);
        if (!$phase['name'] || mb_strlen($phase['name']) > 255) {
            self::fail('deadlines.name', 'Enter a deadline name of at most 255 characters.');
        }
        foreach (['dueAt' => 'date', 'dateText' => 'longtext', 'condition' => 'longtext', 'sourceUrl' => 'url', 'sourceReference' => 'text'] as $field => $type) {
            if (array_key_exists($field, $phase)) {
                $phase[$field] = DetailedFields::validate('deadlines.' . $field, $phase[$field], ['type' => $type]);
            }
        }
        $phase['dateStatus'] ??= 'unknown';
        if (!is_string($phase['dateStatus']) || !in_array($phase['dateStatus'], self::DATE_STATUSES, true)) {
            self::fail('deadlines.dateStatus', 'Choose the deadline certainty.');
        }
        self::dateStatus($phase['dueAt'] ?? null, $phase['dateStatus'], 'deadlines.dueAt');
        $phase['done'] ??= false;
        if (!is_bool($phase['done'])) {
            self::fail('deadlines.done', 'Completion must be true or false.');
        }
        $time = $phase['time'] ?? null;
        $timezone = $phase['timezone'] ?? null;
        if ((bool)$time !== (bool)$timezone) {
            self::fail('deadlines.timezone', 'A cutoff time needs its time zone. Preserve unknown source time in the date description.');
        }
        if ($time) {
            if (!is_string($time) || preg_match('/^([01][0-9]|2[0-3]):[0-5][0-9]$/', $time) !== 1
                || !is_string($timezone) || !in_array($timezone, \DateTimeZone::listIdentifiers(\DateTimeZone::ALL_WITH_BC), true)
                || empty($phase['dueAt'])) {
                self::fail('deadlines.time', 'Use HH:mm, an IANA time zone and a date for the cutoff.');
            }
            $local = $phase['dueAt'] . ' ' . $time;
            $instant = new \DateTimeImmutable($local, new \DateTimeZone($timezone));
            if ($instant->format('Y-m-d H:i') !== $local) {
                self::fail('deadlines.time', 'This local cutoff falls in a daylight-saving time gap.');
            }
        } elseif (($time !== null && $time !== '') || ($timezone !== null && $timezone !== '')) {
            self::fail('deadlines.time', 'Use text for cutoff time and time zone.');
        }
        return $phase;
    }

    /** Never turn an unknown or rolling call into a fabricated exact cutoff. */
    private static function dateStatus(mixed $date, mixed $status, string $field): void {
        if ($status === 'confirmed' && !$date) {
            self::fail($field, 'A confirmed deadline needs an exact date.');
        }
        if ($date && in_array($status, ['unknown', 'rolling', 'awaiting', 'portal'], true)) {
            self::fail($field, 'Use confirmed, provisional, planned or window for a dated cutoff; keep other date text in the description.');
        }
    }

    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.' . $field]);
    }
}
