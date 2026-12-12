<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Db\WorkspaceGrantStore;
use OCA\VansorRelations\Domain\WorkspaceAccess;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Exception\ApiException;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUserManager;
use OCP\IUserSession;

/** Resolves the current authenticated workspace and manages individual and live group/Team access. */
final class WorkspaceService {
    private ?array $contextCache = null;

    public function __construct(
        private Repository $repository,
        private RecordValidator $validator,
        private IUserSession $userSession,
        private IUserManager $userManager,
        private IGroupManager $groupManager,
        private IRequest $request,
        private WorkspaceAccessResolver $access,
        private WorkspaceGrantStore $grants,
        private WorkspacePrincipalDirectory $directory,
        private DocumentWorkspaceStore $documents,
    ) {
    }

    public function user(): array {
        $user = $this->userSession->getUser();
        if ($user === null || !$user->isEnabled()) {
            throw new ApiException(401, 'authentication_required', 'Sign in to Nextcloud to use this workspace.');
        }
        return ['id' => $user->getUID(), 'displayName' => $user->getDisplayName(), 'isAdmin' => $this->groupManager->isAdmin($user->getUID())];
    }

    public function context(): array {
        if ($this->contextCache !== null) {
            return $this->contextCache;
        }
        $user = $this->user();
        $workspaces = $this->access->workspacesFor($user['id']);
        $requested = $this->request->getHeader('X-Vansor-Workspace');
        if ($workspaces === [] && $requested !== '') {
            throw new ApiException(404, 'workspace_unavailable', 'This workspace is unavailable or your access has changed.');
        }
        if ($workspaces === []) {
            $this->repository->createWorkspace('Workspace', $user['id'], $this->validator->settings([]));
            $workspaces = $this->access->workspacesFor($user['id']);
        }
        $workspace = $workspaces[0];
        if ($requested !== '') {
            $matches = array_values(array_filter($workspaces, static fn(array $item): bool => $item['id'] === $requested));
            if ($matches === []) {
                throw new ApiException(404, 'workspace_unavailable', 'This workspace is unavailable or your access has changed.');
            }
            $workspace = $matches[0];
        }
        $roster = $this->access->roster($workspace['id'], $user['id'], $workspace['role']);
        return $this->contextCache = [
            'userId' => $user['id'], 'workspaceId' => $workspace['id'], 'workspace' => ['id' => $workspace['id'], 'name' => $workspace['name']],
            'role' => $workspace['role'], 'revision' => (int)$workspace['revision'], 'members' => $roster['members'], 'membersComplete' => $roster['membersComplete'],
            'settings' => $this->validator->settings([], json_decode($workspace['settings_json'], true, 512, JSON_THROW_ON_ERROR)),
            'workspaces' => array_map(static fn(array $item): array => ['id' => $item['id'], 'name' => $item['name'], 'role' => $item['role']], $workspaces),
        ];
    }

    public function create(string $name): array {
        $user = $this->user();
        $name = trim($name);
        if ($name === '' || mb_strlen($name) > 150 || !mb_check_encoding($name, 'UTF-8')) {
            throw new ApiException(422, 'invalid_name', 'Choose a workspace name of 1–150 characters.');
        }
        if (count($this->access->workspacesFor($user['id'])) >= 50) {
            throw new ApiException(422, 'workspace_limit', 'This account has reached the limit of 50 workspaces.');
        }
        $id = $this->repository->createWorkspace($name, $user['id'], $this->validator->settings([]));
        $this->invalidate();
        return ['workspace' => ['id' => $id, 'name' => $name, 'role' => 'admin']];
    }

    public function saveSettings(array $input): array {
        $context = $this->context();
        AccessPolicy::requireManage($context['role']);
        $settings = $this->validator->settings($input, $context['settings']);
        $this->mutate($context, function () use ($context, $settings): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->repository->setSettings($context['workspaceId'], $settings);
            $this->repository->audit($context['workspaceId'], null, 'settings.updated', $context['userId'], array_keys($settings));
        });
        $this->invalidate();
        return ['settings' => $settings];
    }

    /** Individual grants remain distinct from inherited roles and retain the last administrator. */
    public function changeMember(string $userId, ?string $role): array {
        $this->invalidate(); $context = $this->context();
        AccessPolicy::requireManage($context['role']);
        if ($role !== null && !in_array($role, AccessPolicy::ROLES, true)) {
            throw new ApiException(422, 'invalid_role', 'Choose viewer, editor, manager or admin.');
        }
        $existing = null; $admins = 0;
        foreach ($this->repository->members($context['workspaceId']) as $row) {
            if ($row['role'] === 'admin' && $this->userManager->get($row['user_id'])?->isEnabled()) $admins++;
            if ($row['user_id'] === $userId) $existing = $row['role'];
        }
        $effective = $this->access->member($context['workspaceId'], $userId);
        if ($context['role'] !== 'admin' && (in_array($role, ['admin', 'manager'], true)
            || in_array($existing, ['admin', 'manager'], true) || in_array($effective['member']['role'] ?? null, ['admin', 'manager'], true))) {
            throw new ApiException(403, 'administrator_required', 'Only a workspace administrator can manage administrator and manager roles.');
        }
        if ($existing === 'admin' && $role !== 'admin' && $this->userManager->get($userId)?->isEnabled() && $admins <= 1) {
            throw new ApiException(409, 'last_administrator', 'Keep at least one active individual workspace administrator.');
        }
        if ($role === null && $existing === null) {
            throw new ApiException(404, 'member_unavailable', 'This user has no individual workspace grant to remove.');
        }
        if ($role !== null) {
            $target = $this->userManager->get($userId);
            if (!$target || !$target->isEnabled()) throw new ApiException(422, 'user_unavailable', 'Choose an existing active Nextcloud user.');
            // Existing direct grants remain manageable if directory policy later hides the user.
            if ($existing === null) $this->directory->resolve('user', $userId);
        }
        $this->mutate($context, function () use ($context, $userId, $role): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->assertFreshManager($context, $role, $userId);
            // Account disabling is independent of workspace revisions: recount inside the lock.
            $activeAdmins = 0; $targetIsActiveAdmin = false;
            foreach ($this->repository->members($context['workspaceId']) as $row) {
                if ($row['role'] !== 'admin' || !$this->userManager->get($row['user_id'])?->isEnabled()) continue;
                $activeAdmins++; $targetIsActiveAdmin = $targetIsActiveAdmin || $row['user_id'] === $userId;
            }
            if ($targetIsActiveAdmin && $role !== 'admin' && $activeAdmins <= 1) {
                throw new ApiException(409, 'last_administrator', 'Keep at least one active individual workspace administrator.');
            }
            $remaining = $this->access->member($context['workspaceId'], $userId, false);
            if ($role === null && !$remaining['complete']) {
                throw new ApiException(503, 'membership_unavailable', 'Group or Team membership could not be confirmed. Check access before removing this individual grant.');
            }
            $losesAccess = $role === null && $remaining['member'] === null;
            if ($losesAccess && $this->repository->hasOwnedRecords($context['workspaceId'], $userId)) {
                throw new ApiException(409, 'ownership_transfer_required', 'Transfer this member’s record ownership before removing their last access. Deleted records also retain an owner until restored and reassigned.');
            }
            $this->repository->setMember($context['workspaceId'], $userId, $role, $losesAccess);
            $this->repository->audit($context['workspaceId'], null, $role === null ? 'member.removed' : 'member.updated', $context['userId'], ['membership']);
        });
        $this->invalidate();
        return ['ok' => true];
    }

    /** Show effective members and the separately editable principal grants. */
    public function access(): array {
        $this->invalidate(); $context = $this->context();
        $manages = AccessPolicy::manages($context['role']);
        return ['revision' => $context['revision'], 'role' => $context['role'], 'canManageGrants' => $manages,
            'canGrantManager' => $context['role'] === 'admin', 'providers' => $this->access->providers(),
            'grants' => $manages ? array_map($this->access->grantInfo(...), $this->grants->all($context['workspaceId'])) : [],
            'members' => $context['members'], 'membersComplete' => $context['membersComplete']];
    }

    public function searchPrincipals(string $kind, string $query): array {
        $this->invalidate(); AccessPolicy::requireManage($this->context()['role']);
        return $this->directory->search($kind, $query);
    }

    /** Revision-guarded changes never snapshot membership or confer administrator through a principal. */
    public function saveGrant(array $input): array {
        $value = WorkspaceAccess::grant($input);
        $this->invalidate(); $context = $this->context();
        $existing = null;
        foreach ($this->grants->all($context['workspaceId']) as $grant) {
            if ($grant['principal_type'] === $value['kind'] && $grant['principal_id'] === $value['principalId']) $existing = $grant;
        }
        WorkspaceAccess::requireGrantChange($context['role'], $value['role'], $existing['role'] ?? null);
        $this->requireAccessRevision($context, $value['revision']);
        $this->directory->resolve($value['kind'], $value['principalId']);
        $this->mutate($context, function () use ($context, $value, $existing): void {
            $this->repository->lockWorkspace($context['workspaceId'], $value['revision']);
            $role = $this->freshRole($context);
            WorkspaceAccess::requireGrantChange($role, $value['role'], $existing['role'] ?? null);
            $this->directory->resolve($value['kind'], $value['principalId']);
            $this->grants->put($context['workspaceId'], $value['kind'], $value['principalId'], $value['role']);
            $this->repository->audit($context['workspaceId'], null, 'access.updated', $context['userId'], ['principal', 'role']);
        });
        return $this->access();
    }

    public function deleteGrant(string $id, array $input): array {
        if (array_diff(array_keys($input), ['revision'])) throw new ApiException(422, 'invalid_access_grant', 'Use only the current access revision.');
        $revision = WorkspaceAccess::revision($input['revision'] ?? null);
        $this->invalidate(); $context = $this->context(); $existing = null;
        foreach ($this->grants->all($context['workspaceId']) as $grant) if ($grant['id'] === $id) $existing = $grant;
        AccessPolicy::requireManage($context['role']);
        if (!$existing) throw new ApiException(404, 'grant_unavailable', 'This workspace grant is unavailable. Refresh access.');
        WorkspaceAccess::requireGrantChange($context['role'], null, $existing['role']);
        $this->requireAccessRevision($context, $revision);
        $this->mutate($context, function () use ($context, $revision, $existing, $id): void {
            $this->repository->lockWorkspace($context['workspaceId'], $revision);
            WorkspaceAccess::requireGrantChange($this->freshRole($context), null, $existing['role']);
            $this->grants->remove($context['workspaceId'], $id);
            $this->repository->audit($context['workspaceId'], null, 'access.removed', $context['userId'], ['principal']);
        });
        return $this->access();
    }

    /** Validate selected identities directly, independent of bounded display membership lists. */
    public function validationMembers(array $input, array $context, ?array $existing = null): array {
        $ids = [$context['userId']];
        $owner = $input['ownerId'] ?? $existing['ownerId'] ?? $context['userId'];
        if (is_string($owner)) $ids[] = $owner;
        foreach (is_array($input['allowedUserIds'] ?? null) ? $input['allowedUserIds'] : [] as $id) if (is_string($id)) $ids[] = $id;
        $data = is_array($input['data'] ?? null) ? $input['data'] : [];
        foreach (is_array($data['assigneeIds'] ?? null) ? $data['assigneeIds'] : [] as $id) if (is_string($id)) $ids[] = $id;
        if (is_string($data['assigneeId'] ?? null)) $ids[] = $data['assigneeId'];
        return $this->selectedMembers($context, $ids);
    }

    /** Check exact selected users, independently of an incomplete display roster. */
    public function selectedMembers(array $context, array $userIds): array {
        if (count($userIds) > 1000) throw new ApiException(422, 'invalid_members', 'Select no more than 1,000 workspace users per operation.');
        $ids = [];
        foreach ($userIds as $id) if (is_string($id) && $id !== '' && mb_strlen($id) <= 64) $ids[$id] = true;
        $members = [];
        foreach (array_keys($ids) as $id) {
            $result = $this->access->member($context['workspaceId'], (string)$id);
            if ($result['member']) $members[] = $result['member'];
            elseif (!$result['complete']) throw new ApiException(503, 'membership_unavailable', 'A selected workspace member could not be verified. Refresh access and try again.');
        }
        return $members;
    }

    private function requireAccessRevision(array $context, int $revision): void {
        if ($context['revision'] !== $revision) throw new ApiException(409, 'access_revision_conflict', 'Workspace access changed. Reload and review your changes.');
    }

    private function freshRole(array $context): string {
        $current = $this->access->member($context['workspaceId'], $context['userId']);
        $role = $current['member']['role'] ?? '';
        AccessPolicy::requireManage($role);
        return $role;
    }

    private function assertFreshManager(array $context, ?string $newRole, string $targetId): void {
        $role = $this->freshRole($context);
        $target = $this->access->member($context['workspaceId'], $targetId);
        if ($role !== 'admin' && !$target['complete']) throw new ApiException(503, 'membership_unavailable', 'The selected member’s effective role could not be checked. Refresh access before changing their grant.');
        if ($role !== 'admin' && (in_array($newRole, ['admin', 'manager'], true) || in_array($target['member']['role'] ?? null, ['admin', 'manager'], true))) {
            throw new ApiException(403, 'administrator_required', 'Only a workspace administrator can manage administrator and manager roles.');
        }
    }

    /** Serialize record/access changes with migration before entering their database transaction. */
    public function mutate(array $context, callable $operation): mixed {
        return $this->documents->locked('settings:' . $context['workspaceId'], function () use ($context, $operation): mixed {
            $this->documents->requireNoMigration($context['workspaceId']);
            return $this->repository->transaction($operation);
        });
    }

    public function invalidate(): void {
        $this->contextCache = null;
    }
}
