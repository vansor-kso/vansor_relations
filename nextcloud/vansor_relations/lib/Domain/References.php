<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

/** Extracts references for permission checks, indexed lookup and safe deletion. */
final class References {
    public static function extract(array $record): array {
        $data = $record['data'];
        $result = [];
        $specific = [
            'person' => ['organizationId' => 'organization'],
            'site' => ['organizationId' => 'organization', 'personId' => 'person'],
            'task' => ['relatedId' => null],
            'opportunity' => ['organizationId' => 'organization'],
            'funding' => ['organizationId' => 'organization'],
            'initiative' => ['relatedId' => null],
            'agreement' => ['organizationId' => 'organization', 'documentId' => 'document'],
            'relationship' => ['sourceId' => null, 'targetId' => null],
        ];
        foreach ($specific[$record['kind']] ?? [] as $field => $kind) {
            if (isset($data[$field]) && $data[$field] !== '') {
                $result[] = ['id' => $data[$field], 'field' => $field, 'kind' => $kind];
            }
        }
        foreach ($data['relatedIds'] ?? [] as $id) {
            $result[] = ['id' => $id, 'field' => 'relatedIds', 'kind' => null];
        }
        foreach ($record['kind'] === 'funding' ? ($data['partnerAssignments'] ?? []) : [] as $index => $assignment) {
            $prefix = 'partnerAssignments.' . $index;
            $result[] = ['id' => $assignment['stakeholderId'], 'field' => $prefix . '.stakeholderId', 'kind' => ['organization', 'person']];
            foreach ($assignment['taskIds'] ?? [] as $taskIndex => $id) {
                $result[] = ['id' => $id, 'field' => $prefix . '.taskIds.' . $taskIndex, 'kind' => 'task'];
            }
        }
        return $result;
    }

    /** Rewrites only known reference fields, never incidental matching text. */
    public static function remap(array $record, array $mapping): array {
        foreach (self::extract($record) as $reference) {
            if ($reference['field'] !== 'relatedIds' && !str_starts_with($reference['field'], 'partnerAssignments.')) {
                $record['data'][$reference['field']] = $mapping[$reference['id']] ?? $reference['id'];
            }
        }
        if (isset($record['data']['relatedIds'])) {
            $record['data']['relatedIds'] = array_map(static fn(string $id): string => $mapping[$id] ?? $id, $record['data']['relatedIds']);
        }
        if ($record['kind'] === 'funding' && isset($record['data']['partnerAssignments'])) {
            foreach ($record['data']['partnerAssignments'] as &$assignment) {
                $assignment['stakeholderId'] = $mapping[$assignment['stakeholderId']] ?? $assignment['stakeholderId'];
                $assignment['taskIds'] = array_map(static fn(string $id): string => $mapping[$id] ?? $id, $assignment['taskIds'] ?? []);
            }
            unset($assignment);
        }
        return $record;
    }
}
