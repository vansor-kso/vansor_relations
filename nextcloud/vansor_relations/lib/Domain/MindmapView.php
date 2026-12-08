<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Named mindmaps use ordinary relatedIds, so access and portable remapping stay shared. */
final class MindmapView {
    public static function normalize(array $data): array {
        $members = $data['relatedIds'] ?? null;
        if (!is_array($members) || !array_is_list($members) || count($members) < 1 || count($members) > 100) {
            self::fail('Choose between 1 and 100 starting stakeholders for this mindmap.', 'relatedIds');
        }
        foreach ($members as $id) {
            if (!is_string($id) || trim($id) === '' || mb_strlen(trim($id)) > 64 || str_contains($id, "\0")) {
                self::fail('Choose between 1 and 100 starting stakeholders for this mindmap.', 'relatedIds');
            }
        }
        $filters = $data['filters'] ?? [];
        if (!is_array($filters) || ($filters !== [] && array_is_list($filters)) || array_diff(array_keys($filters), ['mindmapDepth']) !== []) {
            self::fail('Named mindmap filters support only the connections-away setting.', 'filters');
        }
        $depth = $filters['mindmapDepth'] ?? 0;
        if (!is_int($depth) || $depth < 0 || $depth > 2) {
            self::fail('Choose selected stakeholders, one connection away or two connections away.', 'filters.mindmapDepth');
        }
        $data['relatedIds'] = array_values(array_unique(array_map('trim', $members)));
        $data['filters'] = ['mindmapDepth' => $depth];
        return $data;
    }

    private static function fail(string $message, string $field): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => 'data.' . $field]);
    }
}
