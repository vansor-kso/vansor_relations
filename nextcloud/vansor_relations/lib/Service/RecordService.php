<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Domain\DocumentMigration;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\References;
use OCA\VansorRelations\Domain\Visibility;
use OCA\VansorRelations\Exception\ApiException;

/** Coordinates validation, effective access, concurrency and auditable record writes. */
final class RecordService {
    private array $readCache = [];

    public function __construct(
        private Repository $repository,
        private WorkspaceService $workspaces,
        private RecordValidator $validator,
        private FileAccessService $files,
        private IntegrationStore $integrations,
    ) {
    }

    /** Counts and page offsets are applied after inherited access is resolved. */
    public function list(array $filters): array {
        $context = $this->workspaces->context();
        $includeDeleted = filter_var($filters['includeDeleted'] ?? false, FILTER_VALIDATE_BOOLEAN);
        if ($includeDeleted) {
            AccessPolicy::requireManage($context['role']);
        }
        $items = array_values($this->readable($includeDeleted));
        foreach (['kind', 'status', 'priority', 'ownerId'] as $field) {
            if (isset($filters[$field]) && $filters[$field] !== '') {
                $value = (string)$filters[$field];
                $items = array_values(array_filter($items, static fn(array $record): bool => $record[$field] === $value));
            }
        }
        if (!empty($filters['role'])) {
            $role = (string)$filters['role'];
            $items = array_values(array_filter($items, static fn(array $record): bool => in_array($role, $record['roles'], true)));
        }
        if (!empty($filters['q'])) {
            $query = mb_strtolower(trim((string)$filters['q']));
            if (mb_strlen($query) > 200) {
                throw new ApiException(422, 'query_too_long', 'Search text must be at most 200 characters.');
            }
            $items = array_values(array_filter($items, static fn(array $record): bool => str_contains(mb_strtolower($record['name'] . ' ' . implode(' ', $record['roles']) . ' ' . implode(' ', $record['tags']) . ' ' . json_encode($record['data'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)), $query)));
        }
        $offset = max(0, (int)($filters['offset'] ?? 0));
        $limit = min(1000, max(1, (int)($filters['limit'] ?? 200)));
        return ['items' => array_slice($items, $offset, $limit), 'total' => count($items), 'offset' => $offset, 'limit' => $limit];
    }

    /** A record cannot expose its hidden parents through a public child or link. */
    public function readable(bool $includeDeleted = false): array {
        $key = $includeDeleted ? 'all' : 'active';
        if (isset($this->readCache[$key])) {
            return $this->readCache[$key];
        }
        $context = $this->workspaces->context();
        $records = $this->repository->baseReadable($context['workspaceId'], $context['userId'], $context['role'], $includeDeleted);
        $memberNames = array_column($context['members'], 'displayName', 'userId');
        foreach ($records as $id => &$record) {
            $record['ownerName'] = $memberNames[$record['ownerId']] ?? $record['ownerId'];
            if ($record['kind'] === 'task' && !empty($record['data']['assigneeId'])) {
                $record['data']['assigneeName'] = $memberNames[$record['data']['assigneeId']]
                    ?? (($context['membersComplete'] ?? true) ? 'Former member' : $record['data']['assigneeId']);
            }
            if ($record['kind'] === 'document' && !empty($record['data']['fileId'])) {
                try {
                    $this->files->metadata((int)$record['data']['fileId'], $context['userId']);
                } catch (ApiException $error) {
                    if ($error->status !== 404) {
                        throw $error;
                    }
                    unset($records[$id]);
                }
            }
        }
        unset($record);
        return $this->readCache[$key] = Visibility::effective($records, $this->repository->referenceGraph($context['workspaceId']));
    }

    /** Refresh a migration or bulk-operation snapshot without reusing an earlier permission cache. */
    public function freshReadable(bool $includeDeleted = false): array {
        $this->invalidate();
        return $this->readable($includeDeleted);
    }

    /** Internal exclusion index includes hidden/deleted bindings without exposing any record content. */
    public function migrationRecordIds(): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireManage($context['role']);
        return $this->repository->recordIds($context['workspaceId'], DocumentMigration::MAX_WORKSPACE_RECORDS);
    }

    public function get(string $id, bool $includeDeleted = false): array {
        $record = $this->readable($includeDeleted)[$id] ?? null;
        if ($record === null) {
            throw new ApiException(404, 'record_unavailable', 'This record is unavailable or your access has changed.');
        }
        return $record;
    }

    /** Recheck current record access and revision after a concurrent or filesystem operation. */
    public function fresh(string $id): array {
        $this->invalidate();
        return $this->get($id);
    }

    public function create(array $input): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireEdit($context['role']);
        $record = $this->normalize($input, $context);
        $this->assertReferences($record);
        $this->workspaces->mutate($context, function () use ($context, $record): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->repository->insertRecord($record);
            $this->repository->audit($context['workspaceId'], $record['id'], 'record.created', $context['userId'], ['record']);
        });
        $this->invalidate();
        return ['record' => $record, 'integrations' => $this->integrations->changed($context, $record)];
    }

    public function update(string $id, array $input): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireEdit($context['role']);
        $before = $this->get($id);
        $revision = AccessPolicy::requireRevision($before, $input['revision'] ?? null);
        $record = $this->normalize($input, $context, $before);
        AccessPolicy::requireAccessChange($before, $record, $context['userId'], $context['role']);
        $this->assertReferences($record);
        $changes = [];
        foreach (['name', 'roles', 'status', 'priority', 'ownerId', 'visibility', 'allowedUserIds', 'tags', 'data'] as $field) {
            if ($before[$field] !== $record[$field]) {
                $changes[] = $field;
            }
        }
        $this->workspaces->mutate($context, function () use ($context, $record, $revision, $changes): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->repository->updateRecord($record, $revision);
            $this->repository->audit($context['workspaceId'], $record['id'], 'record.updated', $context['userId'], $changes);
        });
        $this->invalidate();
        return ['record' => $record, 'integrations' => $this->integrations->changed($context, $record)];
    }

    public function delete(string $id, mixed $revision): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireEdit($context['role']);
        $record = $this->get($id);
        $expected = AccessPolicy::requireRevision($record, $revision);
        $record['deletedAt'] = Ids::now();
        $record['updatedAt'] = $record['deletedAt'];
        $record['revision']++;
        $this->workspaces->mutate($context, function () use ($context, $record, $expected): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            if ($this->repository->hasLiveDependents($context['workspaceId'], $record['id'])) {
                throw new ApiException(409, 'record_referenced', 'Other records still refer to this record. Archive it, or remove those links before deleting it.');
            }
            $this->repository->updateRecord($record, $expected);
            $this->repository->audit($context['workspaceId'], $record['id'], 'record.deleted', $context['userId'], ['deletedAt']);
        });
        $this->invalidate();
        return ['ok' => true, 'integrations' => $this->integrations->changed($context, $record)];
    }

    public function restore(string $id, mixed $revision): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireManage($context['role']);
        $before = $this->get($id, true);
        $expected = AccessPolicy::requireRevision($before, $revision);
        if ($before['deletedAt'] === null) {
            throw new ApiException(409, 'record_not_deleted', 'This record is already active.');
        }
        $record = $this->normalize($before, $context, $before);
        $record['deletedAt'] = null;
        $this->assertReferences($record);
        $this->workspaces->mutate($context, function () use ($context, $record, $expected): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->repository->updateRecord($record, $expected);
            $this->repository->audit($context['workspaceId'], $record['id'], 'record.restored', $context['userId'], ['deletedAt']);
        });
        $this->invalidate();
        return ['record' => $record, 'integrations' => $this->integrations->changed($context, $record)];
    }

    public function previewImport(array $rows): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireEdit($context['role']);
        return $this->prepareImport($rows, $context)['preview'];
    }

    public function commitImport(array $rows, bool $confirmed): array {
        if (!$confirmed) {
            throw new ApiException(422, 'confirmation_required', 'Review the import preview, then explicitly confirm the import.');
        }
        $context = $this->workspaces->context();
        AccessPolicy::requireEdit($context['role']);
        $prepared = $this->prepareImport($rows, $context);
        if (!$prepared['preview']['valid']) {
            throw new ApiException(422, 'invalid_import', 'Resolve the invalid rows before importing. No records have been created.', ['rows' => $prepared['preview']['rows']]);
        }
        return $this->persistBatch(array_values($prepared['records']), $context, 'record.imported');
    }

    /** Internal entry point for packaged, fictional examples with rewritten identities. */
    public function seed(array $rows): array {
        $context = $this->workspaces->context();
        AccessPolicy::requireManage($context['role']);
        $this->assertBatchSize($rows);
        if ($this->repository->countRecords($context['workspaceId']) !== 0) {
            throw new ApiException(409, 'workspace_not_empty', 'Load examples only into an empty workspace. Create a separate workspace to explore examples.');
        }
        $mapping = [];
        foreach ($rows as $row) {
            if (!is_array($row) || !isset($row['id']) || !is_string($row['id']) || isset($mapping[$row['id']])) {
                throw new ApiException(500, 'invalid_sample_data', 'The bundled sample data contains duplicate or missing identities.');
            }
            $mapping[$row['id']] = Ids::uuid();
        }
        $records = [];
        foreach ($rows as $row) {
            $row = References::remap($row, $mapping);
            $record = $this->normalize($this->importInput($row, $context), $context, null, $mapping[$row['id']]);
            $records[$record['id']] = $record;
        }
        foreach ($records as $record) {
            $this->assertReferences($record, $records);
        }
        return $this->persistBatch(array_values($records), $context, 'record.sample_created', true);
    }

    public function audit(int $offset = 0, int $limit = 100): array {
        $context = $this->workspaces->context();
        $records = $this->readable(AccessPolicy::manages($context['role']));
        $memberNames = array_column($context['members'], 'displayName', 'userId');
        $items = [];
        foreach ($this->repository->auditRows($context['workspaceId']) as $row) {
            if ($row['record_id'] !== null && !isset($records[$row['record_id']])) {
                continue;
            }
            if ($row['record_id'] === null && !AccessPolicy::manages($context['role'])) {
                continue;
            }
            $actorName = $memberNames[$row['actor_id']] ?? (($context['membersComplete'] ?? true) ? 'Former member' : $row['actor_id']);
            $items[] = ['id' => $row['id'], 'recordId' => $row['record_id'], 'recordName' => $records[$row['record_id']]['name'] ?? 'Workspace', 'action' => $row['action'], 'actorId' => $row['actor_id'], 'actorName' => $actorName, 'createdAt' => $row['created_at'], 'changes' => json_decode($row['changes_json'], true, 512, JSON_THROW_ON_ERROR)];
        }
        $offset = max(0, $offset);
        $limit = min(1000, max(1, $limit));
        return ['items' => array_slice($items, $offset, $limit), 'total' => count($items), 'offset' => $offset, 'limit' => $limit];
    }

    public function file(int $fileId): array {
        foreach ($this->readable() as $record) {
            if ($record['kind'] === 'document' && ($record['data']['fileId'] ?? null) === $fileId) {
                return ['file' => $this->files->metadata($fileId, $this->workspaces->context()['userId'])];
            }
        }
        throw new ApiException(404, 'file_unavailable', 'This file is not linked to a record you can access.');
    }

    private function normalize(array $input, array $context, ?array $existing = null, ?string $trustedId = null): array {
        $record = $this->validator->normalize($input, $context['workspaceId'], $context['userId'], $this->workspaces->validationMembers($input, $context, $existing), $existing, $trustedId);
        \OCA\VansorRelations\Domain\CustomFieldRules::assertValues($record, $context['settings']);
        if ($existing === null && $record['ownerId'] !== $context['userId'] && !AccessPolicy::manages($context['role'])) {
            throw new ApiException(403, 'manager_required', 'A workspace manager must assign a new record to another owner.');
        }
        if ($record['kind'] === 'document' && !empty($record['data']['fileId'])) {
            $this->files->metadata($record['data']['fileId'], $context['userId']);
        }
        return $record;
    }

    private function assertReferences(array $record, array $batch = []): void {
        $readable = $this->readable();
        foreach (References::extract($record) as $reference) {
            $target = $batch[$reference['id']] ?? $readable[$reference['id']] ?? null;
            if ($reference['id'] === $record['id'] || $target === null || $target['deletedAt'] !== null || $target['workspaceId'] !== $record['workspaceId']) {
                throw new ApiException(422, 'reference_unavailable', 'A linked record is unavailable. Select an accessible record in this workspace.', ['field' => $reference['field']]);
            }
            if ($reference['kind'] !== null && !in_array($target['kind'], (array)$reference['kind'], true)) {
                throw new ApiException(422, 'invalid_reference_kind', 'The linked record has the wrong kind.', ['field' => $reference['field']]);
            }
        }
    }

    /** Keep transferred business data without reusing another server's authority or bindings. */
    private function importInput(array $row, array $context): array {
        // Imports never impersonate users, preserve arbitrary IDs, or grant access.
        $row['ownerId'] = $context['userId'];
        $row['allowedUserIds'] = [];
        // A restricted exported record stays private to the importing owner.
        $row['visibility'] = ($row['visibility'] ?? 'workspace') === 'restricted' ? 'restricted' : 'workspace';
        if (isset($row['data'])) {
            unset($row['data']['assigneeId'], $row['data']['assigneeIds'], $row['data']['assigneeName']);
        }
        if (is_array($row['data']['customFields'] ?? null)) {
            // These identities belong to the source instance, unlike ordinary custom values.
            unset($row['data']['customFields']['deckSource'], $row['data']['customFields']['calendarSource']);
        }
        if (array_key_exists('documentChecklist', $row['data'] ?? [])) {
            // File IDs and review proofs belong to the exporting Nextcloud instance.
            $row['data']['documentChecklist'] = DocumentChecklist::forImport($row['data']['documentChecklist']);
        }
        if (isset($row['data']['fileId'])) {
            // File IDs are instance-local; never silently link to another server's file.
            $custom = $row['data']['customFields'] ?? [];
            if (is_array($custom)) {
                $custom['sourceNextcloudFileId'] = $row['data']['fileId'];
                $row['data']['customFields'] = $custom;
            }
            $row['data']['fileId'] = null;
        }
        return $row;
    }

    /** Rebuild a business graph with new identities, preserving no foreign authority. */
    private function prepareImport(array $rows, array $context): array {
        $this->assertBatchSize($rows);
        $mapping = [];
        $seen = [];
        $freshIds = [];
        $errors = [];
        foreach ($rows as $index => $row) {
            $freshIds[$index] = Ids::uuid();
            if (!is_array($row)) {
                $errors[$index][] = 'Each import row must be an object.';
                continue;
            }
            $sourceId = $row['id'] ?? '';
            if ($sourceId === '') {
                continue;
            }
            if (!is_string($sourceId) || trim($sourceId) === '' || strlen($sourceId) > 64) {
                $errors[$index][] = 'An optional source ID must be nonempty text of at most 64 bytes.';
                continue;
            }
            $sourceId = trim($sourceId);
            if (isset($seen[$sourceId])) {
                $errors[$index][] = 'Source IDs must be unique within the import.';
                $errors[$seen[$sourceId]][] = 'Source IDs must be unique within the import.';
                continue;
            }
            $seen[$sourceId] = $index;
            $mapping[$sourceId] = $freshIds[$index];
        }
        $records = [];
        $rowIds = [];
        foreach ($rows as $index => $row) {
            if (isset($errors[$index])) {
                continue;
            }
            try {
                $record = $this->normalize($this->importInput($row, $context), $context, null, $freshIds[$index]);
                $record = References::remap($record, $mapping);
                $records[$record['id']] = $record;
                $rowIds[$index] = $record['id'];
            } catch (ApiException $error) {
                $errors[$index][] = $error->getMessage();
            }
        }
        foreach ($rowIds as $index => $id) {
            try {
                $this->assertReferences($records[$id], $records);
            } catch (ApiException $error) {
                $errors[$index][] = $error->getMessage();
            }
        }
        $results = [];
        $valid = 0;
        foreach ($rows as $index => $_row) {
            $messages = array_values(array_unique($errors[$index] ?? []));
            $results[] = ['index' => $index, 'valid' => $messages === [], 'errors' => $messages];
            $valid += $messages === [] ? 1 : 0;
        }
        return ['records' => $records, 'preview' => ['valid' => $valid === count($rows), 'rows' => $results, 'counts' => ['valid' => $valid, 'invalid' => count($rows) - $valid]]];
    }

    private function assertBatchSize(array $rows): void {
        if (!array_is_list($rows) || count($rows) < 1 || count($rows) > 1000 || strlen(json_encode($rows, JSON_THROW_ON_ERROR)) > 2 * 1024 * 1024) {
            throw new ApiException(413, 'import_too_large', 'Import 1–1000 records in a JSON payload of at most 2 MiB.');
        }
    }

    private function persistBatch(array $records, array $context, string $action, bool $requireEmpty = false): array {
        $this->workspaces->mutate($context, function () use ($records, $context, $action, $requireEmpty): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            if ($requireEmpty && $this->repository->countRecords($context['workspaceId']) !== 0) {
                throw new ApiException(409, 'workspace_not_empty', 'This workspace is no longer empty. Reload and try again.');
            }
            foreach ($records as $record) {
                $this->repository->insertRecord($record, false);
            }
            foreach ($records as $record) {
                $this->repository->indexRecord($record);
                $this->repository->audit($context['workspaceId'], $record['id'], $action, $context['userId'], ['record']);
            }
        });
        $this->invalidate();
        return ['created' => count($records), 'ids' => array_column($records, 'id')];
    }

    private function invalidate(): void {
        $this->readCache = [];
        $this->workspaces->invalidate();
    }
}
