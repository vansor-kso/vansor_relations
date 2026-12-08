<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validate expanded business details against the same schema as the review API. */
final class DetailedFields {
    private static ?array $schema = null;

    /** Remove and validate only the fields declared for this record kind. */
    public static function extract(string $kind, array &$data): array {
        self::$schema ??= json_decode(file_get_contents(dirname(__DIR__, 2) . '/resources/detail-schema.json'), true, 64, JSON_THROW_ON_ERROR);
        $result = [];
        if (array_key_exists('documentChecklist', $data)) {
            $result['documentChecklist'] = DocumentChecklist::normalize($data['documentChecklist']);
            unset($data['documentChecklist']);
        }
        foreach (self::$schema[$kind] ?? [] as $field => $rule) {
            if (!array_key_exists($field, $data)) {
                continue;
            }
            $value = $data[$field];
            unset($data[$field]);
            $result[$field] = self::validate($field, $value, $rule);
        }
        return $result;
    }

    /** Keep optional blanks, but never coerce invalid input into another scalar type. */
    public static function validate(string $field, mixed $value, array $rule): mixed {
        if (in_array($rule['type'], ['email-list', 'domain-list'], true)) {
            return MailRules::normalize($value, $rule['type'], $field);
        }
        if ($rule['type'] === 'text-list') {
            if (!is_array($value) || !array_is_list($value) || count($value) > ($rule['maxItems'] ?? 50)) { self::fail($field, 'Use a list of at most ' . ($rule['maxItems'] ?? 50) . ' text labels.'); }
            $clean = [];
            foreach ($value as $item) {
                if (!is_string($item) || !mb_check_encoding($item, 'UTF-8') || trim($item) === '' || mb_strlen($item) > ($rule['maxLength'] ?? 100) || str_contains($item, "\0")) { self::fail($field, 'Use nonempty text labels of at most ' . ($rule['maxLength'] ?? 100) . ' characters.'); }
                $clean[] = trim($item);
            }
            return array_values(array_unique($clean));
        }
        if ($value === null) {
            return null;
        }
        $type = $rule['type'];
        if (in_array($type, ['integer', 'number'], true)) {
            if ((!is_int($value) && !is_float($value)) || !is_finite((float)$value)
                || ($type === 'integer' && !is_int($value))
                || $value < $rule['min'] || $value > $rule['max']) {
                self::fail($field, 'Enter a ' . ($type === 'integer' ? 'whole number' : 'number') . ' between ' . $rule['min'] . ' and ' . $rule['max'] . '.');
            }
            return $value;
        }
        if ($type === 'boolean') {
            if (!is_bool($value)) {
                self::fail($field, 'Choose true or false.');
            }
            return $value;
        }
        $maximum = $type === 'longtext' ? 30000 : 2048;
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $maximum || str_contains($value, "\0")) {
            self::fail($field, 'Enter text of at most ' . $maximum . ' characters.');
        }
        $value = trim($value);
        if ($value === '') {
            return $value;
        }
        if (isset($rule['options']) && !in_array($value, $rule['options'], true)) {
            self::fail($field, 'Choose a supported value.');
        }
        if ($type === 'currency' && preg_match('/^[A-Z]{3}$/', $value) !== 1) {
            self::fail($field, 'Use a three-letter uppercase currency code.');
        }
        if ($type === 'email' && filter_var($value, FILTER_VALIDATE_EMAIL) === false) {
            self::fail($field, 'Enter a valid email address.');
        }
        if ($type === 'url' && (filter_var($value, FILTER_VALIDATE_URL) === false
            || !in_array(strtolower(parse_url($value, PHP_URL_SCHEME) ?? ''), ['https', 'http'], true)
            || parse_url($value, PHP_URL_USER) !== null || parse_url($value, PHP_URL_PASS) !== null)) {
            self::fail($field, 'Use a complete http or https URL without credentials.');
        }
        if ($type === 'month' && preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $value) !== 1) {
            self::fail($field, 'Enter a calendar month in YYYY-MM format.');
        }
        if ($type === 'date') {
            $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value);
            if (!$date || $date->format('Y-m-d') !== $value) {
                self::fail($field, 'Enter a real date in YYYY-MM-DD format.');
            }
        }
        return $value;
    }

    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $field . ': ' . $message, ['field' => 'data.' . $field]);
    }
}
