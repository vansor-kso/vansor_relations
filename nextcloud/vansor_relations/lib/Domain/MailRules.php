<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Exact, bounded rules shared conceptually with shared/mail-rules.js. */
final class MailRules {
    /** Normalize saved lists; malformed rules must never silently broaden a search. */
    public static function normalize(mixed $value, string $type, string $field): array {
        if ($value === null) { return []; }
        if (!is_array($value) || !array_is_list($value) || count($value) > 300) {
            self::fail($field, 'Provide an array containing up to 30 email rules.');
        }
        $result = [];
        foreach ($value as $item) {
            $normalized = $type === 'domain-list' ? self::domain($item, true) : self::address($item);
            if ($normalized === null) {
                self::fail($field, $type === 'domain-list'
                    ? 'Use exact domains, for example grants.example.org. Subdomains are separate rules.'
                    : 'Use complete email addresses without display names or wildcards.');
            }
            $result[$normalized] = true;
        }
        if (count($result) > 30) { self::fail($field, 'Use at most 30 distinct values in each email rule list.'); }
        return array_keys($result);
    }

    /** Include valid primary/secondary contact addresses by default, respecting explicit opt-outs. */
    public static function effective(array $data): array {
        if (($data['mailTrackingEnabled'] ?? true) === false) { return ['addresses' => [], 'domains' => []]; }
        $addresses = self::normalize($data['mailAddresses'] ?? null, 'email-list', 'mailAddresses');
        if (($data['mailIncludeContactAddresses'] ?? true) !== false) {
            foreach (['email', 'secondaryEmail'] as $field) {
                $address = self::address($data[$field] ?? null);
                if ($address !== null) { $addresses[] = $address; }
            }
        }
        return ['addresses' => array_values(array_unique($addresses)),
            'domains' => self::normalize($data['mailDomains'] ?? null, 'domain-list', 'mailDomains')];
    }

    /** Return a normalized mailbox, or null for unsupported/invalid syntax. */
    public static function address(mixed $value): ?string {
        if (!is_string($value)) { return null; }
        $value = strtolower(trim($value)); $parts = explode('@', $value);
        if (strlen($value) > 254 || count($parts) !== 2 || strlen($parts[0]) > 64
            || preg_match("/^[a-z0-9!#$%&'+\/=?^_`{|}~.\x2d]+$/iD", $parts[0]) !== 1
            || str_starts_with($parts[0], '.') || str_ends_with($parts[0], '.') || str_contains($parts[0], '..')
            || self::domain($parts[1], false) === null) { return null; }
        return $value;
    }

    /** A domain rule matches only that exact domain, never lookalikes or subdomains. */
    public static function domain(mixed $value, bool $prefix = true): ?string {
        if (!is_string($value)) { return null; }
        $value = strtolower(trim($value));
        if ($prefix) { $value = preg_replace('/^(?:\*@|@)/', '', $value); }
        $labels = explode('.', $value);
        if (strlen($value) > 253 || count($labels) < 2) { return null; }
        foreach ($labels as $label) {
            if (strlen($label) > 63 || preg_match('/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/D', $label) !== 1) { return null; }
        }
        return $value;
    }

    /** Explain a match using rule values, without revealing other users' mailbox data. */
    public static function matches(string $email, array $rules): array {
        $address = self::address($email);
        if ($address === null) { return []; }
        $result = [];
        if (in_array($address, $rules['addresses'], true)) { $result[] = ['type' => 'address', 'value' => $address]; }
        $domain = explode('@', $address, 2)[1];
        if (in_array($domain, $rules['domains'], true)) { $result[] = ['type' => 'domain', 'value' => $domain]; }
        return $result;
    }

    private static function fail(string $field, string $message): never {
        throw new ApiException(422, 'validation_failed', $field . ': ' . $message, ['field' => 'data.' . $field]);
    }
}
