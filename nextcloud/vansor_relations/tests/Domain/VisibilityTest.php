<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\Visibility;

return [
    'hidden targets hide all dependent generations' => static function (): void {
        $base = ['public' => record(), 'person' => record(), 'task' => record(), 'deep' => record()];
        $refs = [['source_id' => 'person', 'target_id' => 'secret'], ['source_id' => 'task', 'target_id' => 'person'], ['source_id' => 'deep', 'target_id' => 'task']];
        check(array_keys(Visibility::effective($base, $refs)) === ['public'], 'A dependent leaked a hidden target.');
    },
    'visible cycles terminate without over-hiding' => static function (): void {
        $base = ['a' => record(), 'b' => record()];
        $refs = [['source_id' => 'a', 'target_id' => 'b'], ['source_id' => 'b', 'target_id' => 'a']];
        check(count(Visibility::effective($base, $refs)) === 2, 'A visible cycle was incorrectly hidden.');
        unset($base['a']);
        check(Visibility::effective($base, $refs) === [], 'Revoked cycle member leaked remaining dependent.');
    },
    'unlocated records remain visible when otherwise permitted' => static function (): void {
        check(count(Visibility::effective(['unlocated' => record()], [])) === 1, 'Location availability changed access.');
    },
];
