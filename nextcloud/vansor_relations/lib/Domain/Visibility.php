<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

/** Enforces inherited visibility across links without materializing hidden values. */
final class Visibility {
    public static function effective(array $baseReadable, array $references): array {
        $dependents = [];
        $blocked = [];
        foreach ($references as $reference) {
            $dependents[$reference['target_id']][] = $reference['source_id'];
            if (!isset($baseReadable[$reference['target_id']])) {
                $blocked[$reference['source_id']] = true;
            }
        }
        $queue = array_keys($blocked);
        for ($index = 0; $index < count($queue); $index++) {
            $id = $queue[$index];
            unset($baseReadable[$id]);
            foreach ($dependents[$id] ?? [] as $dependent) {
                if (!isset($blocked[$dependent])) {
                    $blocked[$dependent] = true;
                    $queue[] = $dependent;
                }
            }
        }
        return $baseReadable;
    }
}
