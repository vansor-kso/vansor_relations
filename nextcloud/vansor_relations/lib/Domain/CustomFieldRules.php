<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Enforce configured custom types while retaining unconfigured imported scalar details. */
final class CustomFieldRules {
    public static function assertValues(array $record, array $settings): void {
        $values = $record['data']['customFields'] ?? [];
        foreach ($settings['customFields'] ?? [] as $definition) {
            if (!empty($definition['kinds']) && !in_array($record['kind'], $definition['kinds'], true)) {
                continue;
            }
            $key = $definition['key'];
            $value = $values[$key] ?? null;
            $blank = $value === null || (is_string($value) && trim($value) === '');
            $label = $definition['label'] ?? $key;
            if ($blank) {
                if ($definition['required'] ?? false) {
                    self::fail($key, $label . ' is required.');
                }
                continue;
            }
            $valid = match ($definition['type'] ?? 'text') {
                'number' => (is_int($value) || is_float($value)) && is_finite((float)$value),
                'boolean' => is_bool($value),
                'select' => is_string($value) && in_array($value, $definition['options'] ?? [], true),
                'email' => is_string($value) && filter_var($value, FILTER_VALIDATE_EMAIL) !== false,
                'url' => is_string($value) && filter_var($value, FILTER_VALIDATE_URL) !== false
                    && in_array(strtolower(parse_url($value, PHP_URL_SCHEME) ?? ''), ['http', 'https'], true)
                    && parse_url($value, PHP_URL_USER) === null && parse_url($value, PHP_URL_PASS) === null,
                'date' => is_string($value) && self::validDate($value),
                default => is_string($value),
            };
            if (!$valid) {
                self::fail($key, 'Check the value for ' . $label . ' (' . ($definition['type'] ?? 'text') . ').');
            }
        }
    }

    private static function validDate(string $value): bool {
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value);
        return $date !== false && $date->format('Y-m-d') === $value;
    }

    private static function fail(string $key, string $message): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.customFields.' . $key]);
    }
}
