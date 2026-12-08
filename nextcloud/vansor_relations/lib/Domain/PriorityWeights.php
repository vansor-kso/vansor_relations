<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** One workspace rubric keeps independently entered priorities comparable. */
final class PriorityWeights {
    public const DEFAULTS = ['valueScore' => 25, 'easeScore' => 15, 'demandScore' => 20, 'fitScore' => 30, 'confidenceScore' => 10];

    public static function normalize(mixed $value): array {
        if (!is_array($value) || count($value) !== count(self::DEFAULTS) || array_diff(array_keys($value), array_keys(self::DEFAULTS))) {
            self::fail();
        }
        foreach ($value as $weight) {
            if (!is_int($weight) || $weight < 0 || $weight > 100) {
                self::fail();
            }
        }
        if (array_sum($value) !== 100) {
            self::fail();
        }
        return $value;
    }

    private static function fail(): never {
        throw new ApiException(422, 'validation_failed', 'Priority weights must contain all five criteria as whole percentages totalling 100.', ['field' => 'priorityWeights']);
    }
}
