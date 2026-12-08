<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use DateTimeImmutable;
use OCA\VansorRelations\Exception\ApiException;

/** Validate named dates whose stable IDs connect one record to several Calendar events. */
final class ScheduledDates {
    public const KINDS = ['organization', 'person', 'opportunity', 'project', 'agreement', 'document', 'funding', 'initiative'];
    public const CATEGORIES = ['meeting', 'proposal', 'follow-up', 'decision', 'delivery', 'review', 'other'];
    private const FIELDS = ['id', 'label', 'dueAt', 'category', 'notes', 'completed'];

    /** Keep exact dates and timestamps; generate identities only for genuinely new rows. */
    public static function normalize(mixed $value): array {
        if (!is_array($value) || !array_is_list($value) || count($value) > 100) {
            self::fail('', 'Dates must be a list with no more than 100 entries.');
        }
        $seen = [];
        foreach ($value as &$date) {
            if (!is_array($date) || array_is_list($date) || array_diff(array_keys($date), self::FIELDS)) {
                self::fail('', 'Each date must contain only supported date fields.');
            }
            $date['id'] ??= Ids::uuid();
            if (!is_string($date['id']) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $date['id']) !== 1 || isset($seen[$date['id']])) {
                self::fail('.id', 'Date identifiers must be unique within this record.');
            }
            $seen[$date['id']] = true;
            $date['label'] = self::text($date['label'] ?? '', 'label', 180);
            if ($date['label'] === '') { self::fail('.label', 'Give every date a name.'); }
            $date['notes'] = self::text($date['notes'] ?? '', 'notes', 4000);
            $due = $date['dueAt'] ?? null;
            if (!is_string($due) || preg_match('/^\d{4}-\d{2}-\d{2}(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/', $due) !== 1) {
                self::fail('.dueAt', 'Every named date needs a real ISO date or a timestamp with an explicit time zone.');
            }
            try { $parsed = new DateTimeImmutable($due); }
            catch (\Exception) { self::fail('.dueAt', 'Enter a real calendar date.'); }
            if ($parsed->format('Y-m-d') !== substr($due, 0, 10)) { self::fail('.dueAt', 'Enter a real calendar date.'); }
            $date['category'] ??= 'other';
            if (!in_array($date['category'], self::CATEGORIES, true)) { self::fail('.category', 'Choose a supported date category.'); }
            $date['completed'] ??= false;
            if (!is_bool($date['completed'])) { self::fail('.completed', 'Date completion must be true or false.'); }
        }
        unset($date);
        return $value;
    }

    /** Reject invalid text before it can enter notes, labels or generated event summaries. */
    private static function text(mixed $value, string $field, int $maximum): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $maximum || str_contains($value, "\0")) {
            self::fail('.' . $field, "Date $field must be text of at most $maximum characters.");
        }
        return trim($value);
    }

    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.scheduledDates' . $field]);
    }
}
