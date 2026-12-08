<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

/** Preserve object-shaped fields across PHP's associative JSON decoding. */
final class WireFormat {
    public static function payload(mixed $value): mixed {
        if (!is_array($value)) {
            return $value;
        }
        if (isset($value['kind']) && array_key_exists('data', $value) && is_array($value['data'])) {
            $data = $value['data'];
            foreach (['customFields', 'filters', 'priorityRatings'] as $field) {
                if (isset($data[$field]) && is_array($data[$field])) {
                    $data[$field] = (object)$data[$field];
                }
            }
            $value['data'] = (object)$data;
            return $value;
        }
        foreach ($value as $key => $item) {
            $value[$key] = self::payload($item);
        }
        return $value;
    }
}
