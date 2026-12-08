<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Db;

use OCA\VansorRelations\Domain\Ids;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/** Persist only principal identities and roles, never a snapshot of group/Team users. */
final class WorkspaceGrantStore {
    public function __construct(private IDBConnection $db) {}

    public function all(string $workspaceId): array {
        $q = $this->db->getQueryBuilder();
        $q->select('*')->from('vr_workspace_grants')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))->orderBy('principal_type')->addOrderBy('principal_id');
        return $q->executeQuery()->fetchAllAssociative();
    }

    /** Resolve accessible workspaces only for the current user's freshly checked principals. */
    public function workspaces(array $groups, array $teams): array {
        if (!$groups && !$teams) return [];
        $q = $this->db->getQueryBuilder(); $conditions = [];
        foreach (['group' => $groups, 'team' => $teams] as $kind => $ids) {
            if (!$ids) continue;
            $conditions[] = $q->expr()->andX($q->expr()->eq('g.principal_type', $q->createNamedParameter($kind)),
                $q->expr()->in('g.principal_id', $q->createNamedParameter(array_values(array_unique($ids)), IQueryBuilder::PARAM_STR_ARRAY)));
        }
        $q->select('w.id', 'w.name', 'w.settings_json', 'w.revision', 'w.created_at', 'g.role')
            ->from('vr_workspaces', 'w')->innerJoin('w', 'vr_workspace_grants', 'g', $q->expr()->eq('w.id', 'g.workspace_id'))
            ->where($q->expr()->orX(...$conditions))->orderBy('w.created_at')->addOrderBy('w.id');
        return $q->executeQuery()->fetchAllAssociative();
    }

    /** Caller holds the workspace revision lock before upserting this principal. */
    public function put(string $workspaceId, string $kind, string $principalId, string $role): string {
        $existing = null;
        foreach ($this->all($workspaceId) as $row) if ($row['principal_type'] === $kind && $row['principal_id'] === $principalId) $existing = $row;
        $id = $existing['id'] ?? Ids::uuid();
        $q = $this->db->getQueryBuilder();
        if ($existing) {
            $q->update('vr_workspace_grants')->set('role', $q->createNamedParameter($role))->where($q->expr()->eq('id', $q->createNamedParameter($id)));
        } else {
            $q->insert('vr_workspace_grants');
            foreach (['id' => $id, 'workspace_id' => $workspaceId, 'principal_type' => $kind, 'principal_id' => $principalId, 'role' => $role] as $name => $value) $q->setValue($name, $q->createNamedParameter($value));
        }
        $q->executeStatement();
        return $id;
    }

    public function remove(string $workspaceId, string $id): void {
        $q = $this->db->getQueryBuilder();
        $q->delete('vr_workspace_grants')->where($q->expr()->eq('workspace_id', $q->createNamedParameter($workspaceId)))
            ->andWhere($q->expr()->eq('id', $q->createNamedParameter($id)))->executeStatement();
    }
}
