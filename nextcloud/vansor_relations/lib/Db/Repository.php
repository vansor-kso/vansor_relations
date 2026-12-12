<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Db;

use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\References;
use OCA\VansorRelations\Exception\ApiException;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** Parameterized, database-portable persistence with atomic revision guards. */
final class Repository {
    public function __construct(private IDBConnection $db) {
    }

    public function transaction(callable $operation): mixed {
        $this->db->beginTransaction();
        try {
            $result = $operation();
            $this->db->commit();
            return $result;
        } catch (\Throwable $error) {
            $this->db->rollBack();
            throw $error;
        }
    }

    public function workspacesFor(string $userId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('w.id', 'w.name', 'w.settings_json', 'w.revision', 'm.role')
            ->from('vr_workspaces', 'w')->innerJoin('w', 'vr_members', 'm', $q->expr()->eq('w.id', 'm.workspace_id'))
            ->where($q->expr()->eq('m.user_id', $q->createNamedParameter($userId)))->orderBy('w.created_at', 'ASC')->addOrderBy('w.id', 'ASC');
        return $q->executeQuery()->fetchAllAssociative();
    }

    public function createWorkspace(string $name, string $userId, array $settings): string {
        return $this->transaction(function () use ($name, $userId, $settings): string {
            $id = Ids::uuid();
            $this->insert('vr_workspaces', ['id' => $id, 'name' => $name, 'settings_json' => $this->json($settings), 'revision' => 1, 'created_at' => Ids::now()]);
            $this->insert('vr_members', ['workspace_id' => $id, 'user_id' => $userId, 'role' => 'admin']);
            $this->audit($id, null, 'workspace.created', $userId, ['name']);
            return $id;
        });
    }

    public function members(string $workspaceId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('user_id', 'role')->from('vr_members')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))->orderBy('user_id');
        return $q->executeQuery()->fetchAllAssociative();
    }

    /** A workspace revision acts as a portable transaction lock for membership edits. */
    public function lockWorkspace(string $workspaceId, int $revision): void {
        $q = $this->db->getQueryBuilder();
        $q->update('vr_workspaces')->set('revision', $q->createNamedParameter($revision + 1, IQueryBuilder::PARAM_INT))
            ->where($q->expr()->eq('id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('revision', $q->createNamedParameter($revision, IQueryBuilder::PARAM_INT)));
        if ($q->executeStatement() !== 1) {
            throw new ApiException(409, 'workspace_conflict', 'Workspace settings or membership changed. Reload and try again.');
        }
    }

    public function setSettings(string $workspaceId, array $settings): void {
        $q = $this->db->getQueryBuilder();
        $q->update('vr_workspaces')->set('settings_json', $q->createNamedParameter($this->json($settings)))
            ->where($q->expr()->eq('id', $q->createNamedParameter($workspaceId)))->executeStatement();
    }

    public function setMember(string $workspaceId, string $userId, ?string $role, bool $clearRecordGrants = true): void {
        $q = $this->db->getQueryBuilder();
        $q->delete('vr_members')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('user_id', $q->createNamedParameter($userId)))->executeStatement();
        if ($role !== null) {
            $this->insert('vr_members', ['workspace_id' => $workspaceId, 'user_id' => $userId, 'role' => $role]);
        } elseif ($clearRecordGrants) {
            // Stale record grants must not silently return if this user rejoins later.
            $r = $this->db->getQueryBuilder();
            $r->select('id', 'allowed_json')->from('vr_records')->where($r->expr()->eq('workspace_id', $r->createNamedParameter($workspaceId)));
            foreach ($r->executeQuery()->fetchAllAssociative() as $row) {
                $allowed = json_decode($row['allowed_json'], true, 512, JSON_THROW_ON_ERROR);
                if (!in_array($userId, $allowed, true)) {
                    continue;
                }
                $allowed = array_values(array_filter($allowed, static fn(string $id): bool => $id !== $userId));
                $u = $this->db->getQueryBuilder();
                $u->update('vr_records')->set('allowed_json', $u->createNamedParameter($this->json($allowed)))
                    ->set('revision', $u->createFunction('revision + 1'))->set('updated_at', $u->createNamedParameter(Ids::now()))
                    ->where($u->expr()->eq('id', $u->createNamedParameter($row['id'])))->executeStatement();
                $a = $this->db->getQueryBuilder();
                $a->delete('vr_access')->where($a->expr()->eq('record_id', $a->createNamedParameter($row['id'])))
                    ->andWhere($a->expr()->eq('user_id', $a->createNamedParameter($userId)))->executeStatement();
            }
        }
    }

    public function hasOwnedRecords(string $workspaceId, string $userId): bool {
        $q = $this->db->getQueryBuilder();
        $q->select('id')->from('vr_records')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('owner_id', $q->createNamedParameter($userId)))->setMaxResults(1);
        return $q->executeQuery()->fetchOne() !== false;
    }

    public function countRecords(string $workspaceId): int {
        $q = $this->db->getQueryBuilder();
        $q->select($q->func()->count('id'))->from('vr_records')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)));
        return (int)$q->executeQuery()->fetchOne();
    }

    /** Bounded identifiers only; callers must enforce manager access before using this exclusion index. */
    public function recordIds(string $workspaceId, int $limit): array {
        $q = $this->db->getQueryBuilder();
        $q->select('id')->from('vr_records')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))
            ->orderBy('id')->setMaxResults($limit + 1);
        $ids = array_column($q->executeQuery()->fetchAllAssociative(), 'id');
        if (count($ids) > $limit) {
            throw new ApiException(422, 'document_migration_too_large', 'This workspace exceeds the safe migration record limit. Move folders through Nextcloud Files in smaller batches.');
        }
        return $ids;
    }

    /** Base ACL filtering happens in SQL, before any personal data is materialized. */
    public function baseReadable(string $workspaceId, string $userId, string $role, bool $includeDeleted): array {
        $q = $this->db->getQueryBuilder();
        $q->select('r.*')->from('vr_records', 'r')->where($q->expr()->eq('r.workspace_id', $q->createNamedParameter($workspaceId)));
        if (!$includeDeleted) {
            $q->andWhere($q->expr()->isNull('r.deleted_at'));
        }
        if (!AccessPolicy::manages($role)) {
            $q->leftJoin('r', 'vr_access', 'a', $q->expr()->andX(
                $q->expr()->eq('r.id', 'a.record_id'),
                $q->expr()->eq('a.user_id', $q->createNamedParameter($userId))
            ));
            $q->andWhere($q->expr()->orX(
                $q->expr()->eq('r.visibility', $q->createNamedParameter('workspace')),
                $q->expr()->eq('r.owner_id', $q->createNamedParameter($userId)),
                $q->expr()->isNotNull('a.user_id')
            ));
        }
        $q->orderBy('r.updated_at', 'DESC')->addOrderBy('r.id', 'ASC');
        $result = [];
        foreach ($q->executeQuery()->fetchAllAssociative() as $row) {
            $record = $this->decode($row);
            $result[$record['id']] = $record;
        }
        return $result;
    }

    public function referenceGraph(string $workspaceId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('source_id', 'target_id')->from('vr_references')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)));
        return $q->executeQuery()->fetchAllAssociative();
    }

    public function insertRecord(array $record, bool $writeIndexes = true): void {
        $this->insert('vr_records', $this->encode($record));
        if ($writeIndexes) {
            $this->replaceIndexes($record);
        }
    }

    /** Batch imports insert all identities before writing their relationship indexes. */
    public function indexRecord(array $record): void {
        $this->replaceIndexes($record);
    }

    public function updateRecord(array $record, int $expectedRevision): void {
        $values = $this->encode($record);
        unset($values['id'], $values['workspace_id'], $values['kind'], $values['created_at']);
        $q = $this->db->getQueryBuilder();
        $q->update('vr_records');
        foreach ($values as $column => $value) {
            $q->set($column, $q->createNamedParameter($value, $value === null ? IQueryBuilder::PARAM_NULL : (is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR)));
        }
        $q->where($q->expr()->eq('id', $q->createNamedParameter($record['id'])))
            ->andWhere($q->expr()->eq('workspace_id', $q->createNamedParameter($record['workspaceId'])))
            ->andWhere($q->expr()->eq('revision', $q->createNamedParameter($expectedRevision, IQueryBuilder::PARAM_INT)));
        if ($q->executeStatement() !== 1) {
            throw new ApiException(409, 'revision_conflict', 'This record changed in another session. Reload it before saving.');
        }
        $this->replaceIndexes($record);
    }

    /** Protect dependent records, regardless of whether the caller can see them. */
    public function hasLiveDependents(string $workspaceId, string $id): bool {
        $q = $this->db->getQueryBuilder();
        $q->select('r.id')->from('vr_references', 'ref')->innerJoin('ref', 'vr_records', 'r', $q->expr()->eq('ref.source_id', 'r.id'))
            ->where($q->expr()->eq('ref.workspace_id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('ref.target_id', $q->createNamedParameter($id)))
            ->andWhere($q->expr()->isNull('r.deleted_at'))->setMaxResults(1);
        return $q->executeQuery()->fetchOne() !== false;
    }

    public function audit(string $workspaceId, ?string $recordId, string $action, string $actorId, array $changes): void {
        $this->insert('vr_audit', ['id' => Ids::uuid(), 'workspace_id' => $workspaceId, 'record_id' => $recordId, 'action' => $action, 'actor_id' => $actorId, 'created_at' => Ids::now(), 'changes_json' => $this->json(array_values($changes))]);
    }

    public function auditRows(string $workspaceId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('*')->from('vr_audit')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))->orderBy('created_at', 'DESC')->addOrderBy('id', 'DESC');
        return $q->executeQuery()->fetchAllAssociative();
    }

    private function replaceIndexes(array $record): void {
        foreach (['vr_access' => 'record_id', 'vr_references' => 'source_id'] as $table => $column) {
            $q = $this->db->getQueryBuilder();
            $q->delete($table)->where($q->expr()->eq($column, $q->createNamedParameter($record['id'])))->executeStatement();
        }
        foreach ($record['allowedUserIds'] as $userId) {
            $this->insert('vr_access', ['record_id' => $record['id'], 'user_id' => $userId]);
        }
        foreach (References::extract($record) as $reference) {
            $this->insert('vr_references', ['workspace_id' => $record['workspaceId'], 'source_id' => $record['id'], 'target_id' => $reference['id'], 'field_name' => $reference['field']]);
        }
    }

    private function insert(string $table, array $values): void {
        $q = $this->db->getQueryBuilder();
        $q->insert($table);
        foreach ($values as $column => $value) {
            $q->setValue($column, $q->createNamedParameter($value, $value === null ? IQueryBuilder::PARAM_NULL : (is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR)));
        }
        $q->executeStatement();
    }

    private function encode(array $r): array {
        return [
            'id' => $r['id'], 'workspace_id' => $r['workspaceId'], 'kind' => $r['kind'], 'name' => $r['name'],
            'status' => $r['status'], 'priority' => $r['priority'], 'owner_id' => $r['ownerId'], 'visibility' => $r['visibility'],
            'roles_json' => $this->json($r['roles']), 'tags_json' => $this->json($r['tags']), 'allowed_json' => $this->json($r['allowedUserIds']),
            'data_json' => $this->json($r['data']), 'search_text' => mb_strtolower($r['name'] . ' ' . implode(' ', $r['roles']) . ' ' . implode(' ', $r['tags']) . ' ' . $this->json($r['data'])),
            'revision' => $r['revision'], 'created_at' => $r['createdAt'], 'updated_at' => $r['updatedAt'], 'deleted_at' => $r['deletedAt'],
        ];
    }

    private function decode(array $r): array {
        return [
            'id' => $r['id'], 'workspaceId' => $r['workspace_id'], 'kind' => $r['kind'], 'name' => $r['name'],
            'status' => $r['status'], 'priority' => $r['priority'], 'ownerId' => $r['owner_id'], 'ownerName' => $r['owner_id'], 'visibility' => $r['visibility'],
            'roles' => json_decode($r['roles_json'], true, 512, JSON_THROW_ON_ERROR), 'tags' => json_decode($r['tags_json'], true, 512, JSON_THROW_ON_ERROR), 'allowedUserIds' => json_decode($r['allowed_json'], true, 512, JSON_THROW_ON_ERROR),
            'data' => json_decode($r['data_json'], true, 512, JSON_THROW_ON_ERROR),
            'revision' => (int)$r['revision'], 'createdAt' => $r['created_at'], 'updatedAt' => $r['updated_at'], 'deletedAt' => $r['deleted_at'],
        ];
    }

    private function json(array $value): string {
        return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
