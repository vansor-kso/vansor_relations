<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use DateTimeImmutable;
use OCA\VansorRelations\Exception\ApiException;

/** Record explicit application decisions and actual receipts independently of opportunity estimates. */
final class FundingApplications {
    public const STATUSES = ['draft', 'submitted', 'awarded', 'rejected', 'withdrawn'];
    private const FIELDS = ['id', 'name', 'status', 'reference', 'currency', 'requestedAmount', 'submittedAt', 'decisionExpectedAt', 'decisionAt', 'awardedAmount', 'notes', 'sourceUrl', 'scheduledDates', 'payments'];
    private const PAYMENT_FIELDS = ['id', 'amount', 'receivedAt', 'reference', 'notes'];

    /** Normalize repeatable rounds while preserving the identities used by Calendar links. */
    public static function normalize(mixed $value): array {
        self::list($value, 50, 'applications');
        $seen = [];
        $result = [];
        foreach ($value as $index => $input) {
            $path = 'applications.' . $index;
            self::object($input, self::FIELDS, $path);
            $status = $input['status'] ?? 'draft';
            if (!in_array($status, self::STATUSES, true)) { self::fail($path . '.status', 'Choose draft, submitted, awarded, rejected or withdrawn.'); }
            $currency = self::text($input['currency'] ?? '', $path . '.currency', 3);
            if ($currency !== '' && preg_match('/^[A-Z]{3}$/', $currency) !== 1) { self::fail($path . '.currency', 'Use a three-letter uppercase currency code, such as EUR.'); }
            $item = ['id' => self::identity($input['id'] ?? null, $seen, $path . '.id'), 'name' => self::text($input['name'] ?? '', $path . '.name', 255, true), 'status' => $status, 'currency' => $currency];
            foreach (['reference' => 2048, 'notes' => 4000, 'sourceUrl' => 2048] as $field => $maximum) {
                $item[$field] = self::text($input[$field] ?? '', $path . '.' . $field, $maximum);
            }
            foreach (['requestedAmount', 'awardedAmount'] as $field) { $item[$field] = self::amount($input[$field] ?? null, $path . '.' . $field); }
            foreach (['submittedAt', 'decisionExpectedAt', 'decisionAt'] as $field) { $item[$field] = self::date($input[$field] ?? '', $path . '.' . $field); }
            try { $item['scheduledDates'] = ScheduledDates::normalize($input['scheduledDates'] ?? []); }
            catch (ApiException $error) {
                $suffix = substr($error->details['field'] ?? 'data.scheduledDates', strlen('data.scheduledDates'));
                self::fail($path . '.scheduledDates' . $suffix, $error->getMessage());
            }
            $item['payments'] = self::payments($input['payments'] ?? [], $path . '.payments');
            if ($currency === '' && ($item['requestedAmount'] !== null || $item['awardedAmount'] !== null || $item['payments'])) {
                self::fail($path . '.currency', 'Choose a currency for the requested amount, award or payments.');
            }
            $url = $item['sourceUrl'];
            if ($url !== '' && (filter_var($url, FILTER_VALIDATE_URL) === false || !in_array(strtolower(parse_url($url, PHP_URL_SCHEME) ?? ''), ['http', 'https'], true)
                || parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_PASS) !== null)) {
                self::fail($path . '.sourceUrl', 'Use a complete http or https link without credentials.');
            }
            $result[] = $item;
        }
        return $result;
    }

    /** Expose independent obligations; an award does not complete reporting or payment tasks. */
    public static function dates(array $record): array {
        $result = [];
        foreach ($record['data']['applications'] ?? [] as $application) {
            $prefix = 'application:' . $application['id'];
            if (!empty($application['decisionExpectedAt'])) {
                $result[$prefix . ':decision'] = ['date' => $application['decisionExpectedAt'], 'label' => $application['name'] . ' · expected decision',
                    'done' => in_array($application['status'], ['awarded', 'rejected', 'withdrawn'], true), 'estimated' => true];
            }
            foreach ($application['scheduledDates'] ?? [] as $date) {
                $result[$prefix . ':date:' . $date['id']] = ['date' => $date['dueAt'], 'label' => $application['name'] . ' · ' . $date['label'], 'done' => $date['completed'] ?? false];
            }
        }
        return $result;
    }

    /** Pull a linked Calendar date by identity without changing decisions or financial facts. */
    public static function applyCalendarDate(array $data, string $key, string $start): array {
        if (preg_match('/^application:([A-Za-z0-9_-]{1,64}):(decision|date:([A-Za-z0-9_-]{1,64}))$/', $key, $parts) === 1) {
            foreach ($data['applications'] ?? [] as $index => $application) {
                if ($application['id'] !== $parts[1]) { continue; }
                if ($parts[2] === 'decision' && !empty($application['decisionExpectedAt'])) {
                    $data['applications'][$index]['decisionExpectedAt'] = $start;
                    return $data;
                }
                foreach ($application['scheduledDates'] ?? [] as $dateIndex => $date) {
                    if ($date['id'] !== ($parts[3] ?? null)) { continue; }
                    $data['applications'][$index]['scheduledDates'][$dateIndex]['dueAt'] = $start;
                    return $data;
                }
            }
        }
        throw new ApiException(409, 'calendar_application_date_missing', 'The linked application date was removed. Review this connection.');
    }

    /** A receipt must have both its actual amount and its received date. */
    private static function payments(mixed $value, string $path): array {
        self::list($value, 100, $path);
        $result = []; $seen = [];
        foreach ($value as $index => $input) {
            $key = $path . '.' . $index;
            self::object($input, self::PAYMENT_FIELDS, $key);
            $result[] = ['id' => self::identity($input['id'] ?? null, $seen, $key . '.id'),
                'amount' => self::amount($input['amount'] ?? null, $key . '.amount', true), 'receivedAt' => self::date($input['receivedAt'] ?? null, $key . '.receivedAt', true),
                'reference' => self::text($input['reference'] ?? '', $key . '.reference', 2048), 'notes' => self::text($input['notes'] ?? '', $key . '.notes', 4000)];
        }
        return $result;
    }

    private static function object(mixed $value, array $fields, string $path): void {
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), $fields)) { self::fail($path, 'Use only the supported fields for this entry.'); }
    }
    private static function list(mixed $value, int $maximum, string $path): void {
        if (!is_array($value) || !array_is_list($value) || count($value) > $maximum) { self::fail($path, "Use a list of at most $maximum entries."); }
    }
    private static function identity(mixed $value, array &$seen, string $path): string {
        $id = $value ?? Ids::uuid();
        if (!is_string($id) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id) !== 1 || isset($seen[$id])) { self::fail($path, 'Use a unique identifier of at most 64 letters, digits, hyphens or underscores.'); }
        $seen[$id] = true;
        return $id;
    }
    private static function text(mixed $value, string $path, int $maximum, bool $required = false): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $maximum || str_contains($value, "\0")) { self::fail($path, "Enter text of at most $maximum characters."); }
        $result = trim($value);
        if ($required && $result === '') { self::fail($path, 'Give this entry a name.'); }
        return $result;
    }
    private static function amount(mixed $value, string $path, bool $required = false): int|float|null {
        if ($value === null && !$required) { return null; }
        if ((!is_int($value) && !is_float($value)) || !is_finite((float)$value) || $value < 0 || $value > 1e12) { self::fail($path, 'Enter a finite amount from 0 to 1,000,000,000,000; leave unknown amounts blank.'); }
        return $value;
    }
    private static function date(mixed $value, string $path, bool $required = false): string {
        if (($value === null || $value === '') && !$required) { return ''; }
        if (!is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/', $value) !== 1) { self::fail($path, 'Enter an ISO date or a timestamp with an explicit time zone.'); }
        try { $parsed = new DateTimeImmutable($value); }
        catch (\Exception) { self::fail($path, 'Enter a real calendar date.'); }
        if ($parsed->format('Y-m-d') !== substr($value, 0, 10)) { self::fail($path, 'Enter a real calendar date.'); }
        return $value;
    }
    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.' . $field]);
    }
}
