<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Normalize consortium requirements and evidence-based assignments without inferring commitment. */
final class FundingPartners {
    public const STATUSES = ['suggested', 'shortlisted', 'confirmed', 'declined'];
    private const NEED_FIELDS = ['id', 'title', 'description', 'tags', 'organizationTypes', 'countries', 'minimumCount', 'required', 'sourceUrl'];
    private const ASSIGNMENT_FIELDS = ['id', 'needId', 'stakeholderId', 'status', 'role', 'matchReason', 'evidence', 'workPlan', 'deliverables', 'budgetAmount', 'currency', 'effortDays', 'taskIds', 'notes'];

    /** Validate both arrays together; removing a requirement must not strand its partner entries. */
    public static function normalize(array $data): array {
        $needs = self::needs($data['partnerNeeds'] ?? []);
        $assignments = self::assignments($data['partnerAssignments'] ?? [], $needs);
        return ['partnerNeeds' => $needs, 'partnerAssignments' => $assignments];
    }

    private static function needs(mixed $value): array {
        self::list($value, 50, 'partnerNeeds');
        $result = []; $seen = [];
        foreach ($value as $index => $input) {
            $path = 'partnerNeeds.' . $index;
            self::object($input, self::NEED_FIELDS, $path);
            $minimum = $input['minimumCount'] ?? 1; $required = $input['required'] ?? true;
            if (!is_int($minimum) || $minimum < 1 || $minimum > 100) { self::fail($path . '.minimumCount', 'Enter a whole number from 1 to 100.'); }
            if (!is_bool($required)) { self::fail($path . '.required', 'Required must be true or false.'); }
            $item = ['id' => self::identity($input['id'] ?? null, $seen, $path . '.id'),
                'title' => self::text($input['title'] ?? '', $path . '.title', 180, true),
                'description' => self::text($input['description'] ?? '', $path . '.description', 4000),
                'minimumCount' => $minimum, 'required' => $required,
                'sourceUrl' => self::text($input['sourceUrl'] ?? '', $path . '.sourceUrl', 2048)];
            foreach (['tags', 'organizationTypes', 'countries'] as $field) { $item[$field] = self::strings($input[$field] ?? [], $path . '.' . $field); }
            $url = $item['sourceUrl'];
            if ($url !== '' && (filter_var($url, FILTER_VALIDATE_URL) === false || !in_array(strtolower(parse_url($url, PHP_URL_SCHEME) ?? ''), ['http', 'https'], true)
                || parse_url($url, PHP_URL_USER) !== null || parse_url($url, PHP_URL_PASS) !== null)) {
                self::fail($path . '.sourceUrl', 'Use a complete http or https source link without credentials.');
            }
            $result[] = $item;
        }
        return $result;
    }

    private static function assignments(mixed $value, array $needs): array {
        self::list($value, 200, 'partnerAssignments');
        $result = []; $seen = []; $pairs = []; $needIds = array_column($needs, 'id');
        foreach ($value as $index => $input) {
            $path = 'partnerAssignments.' . $index;
            self::object($input, self::ASSIGNMENT_FIELDS, $path);
            $needId = self::text($input['needId'] ?? '', $path . '.needId', 64, true);
            if (!in_array($needId, $needIds, true)) { self::fail($path . '.needId', 'Select a partner requirement from this funding record.'); }
            $stakeholderId = self::text($input['stakeholderId'] ?? '', $path . '.stakeholderId', 64, true);
            $pair = json_encode([$needId, $stakeholderId], JSON_THROW_ON_ERROR);
            if (isset($pairs[$pair])) { self::fail($path . '.stakeholderId', 'This stakeholder is already assigned to this requirement. Update its existing entry.'); }
            $pairs[$pair] = true;
            $status = $input['status'] ?? 'suggested';
            if (!in_array($status, self::STATUSES, true)) { self::fail($path . '.status', 'Choose suggested, shortlisted, confirmed or declined.'); }
            $item = ['id' => self::identity($input['id'] ?? null, $seen, $path . '.id'), 'needId' => $needId, 'stakeholderId' => $stakeholderId, 'status' => $status,
                'role' => self::text($input['role'] ?? '', $path . '.role', 180),
                'budgetAmount' => self::amount($input['budgetAmount'] ?? null, $path . '.budgetAmount', 1e12),
                'currency' => self::text($input['currency'] ?? '', $path . '.currency', 3),
                'effortDays' => self::amount($input['effortDays'] ?? null, $path . '.effortDays', 100000),
                'taskIds' => self::strings($input['taskIds'] ?? [], $path . '.taskIds', 100, 64)];
            foreach (['matchReason', 'evidence', 'workPlan', 'deliverables', 'notes'] as $field) { $item[$field] = self::text($input[$field] ?? '', $path . '.' . $field, 8000); }
            if (($item['currency'] !== '' && preg_match('/^[A-Z]{3}$/', $item['currency']) !== 1) || ($item['budgetAmount'] !== null && $item['currency'] === '')) {
                self::fail($path . '.currency', 'Use a three-letter uppercase currency code for any budget amount.');
            }
            $result[] = $item;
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
        $value = trim($value);
        if ($required && $value === '') { self::fail($path, 'Enter a value for this required field.'); }
        return $value;
    }
    private static function strings(mixed $value, string $path, int $maximum = 30, int $length = 100): array {
        self::list($value, $maximum, $path);
        return array_values(array_unique(array_map(static fn($item): string => self::text($item, $path, $length, true), $value)));
    }
    private static function amount(mixed $value, string $path, float $maximum): int|float|null {
        if ($value === null) { return null; }
        if ((!is_int($value) && !is_float($value)) || !is_finite((float)$value) || $value < 0 || $value > $maximum) { self::fail($path, "Enter a number from 0 to $maximum, or leave an unknown amount blank."); }
        return $value;
    }
    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.' . $field]);
    }
}
