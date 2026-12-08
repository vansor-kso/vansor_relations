<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Exception\ApiException;
use OCP\IGroupManager;
use OCP\IRequest;
use OCP\IUserManager;
use OCP\IUserSession;

/** Resolves the current authenticated workspace and manages its explicit members. */
final class WorkspaceService {
    private ?array $contextCache = null;

    public function __construct(
        private Repository $repository,
        private RecordValidator $validator,
        private IUserSession $userSession,
        private IUserManager $userManager,
        private IGroupManager $groupManager,
        private IRequest $request,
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
        $workspaces = $this->repository->workspacesFor($user['id']);
        $requested = $this->request->getHeader('X-Vansor-Workspace');
        if ($workspaces === [] && $requested !== '') {
            throw new ApiException(404, 'workspace_unavailable', 'This workspace is unavailable or your access has changed.');
        }
        if ($workspaces === []) {
            $this->repository->createWorkspace('Relations workspace', $user['id'], $this->validator->settings([]));
            $workspaces = $this->repository->workspacesFor($user['id']);
        }
        $workspace = $workspaces[0];
        if ($requested !== '') {
            $matches = array_values(array_filter($workspaces, static fn(array $item): bool => $item['id'] === $requested));
            if ($matches === []) {
                throw new ApiException(404, 'workspace_unavailable', 'This workspace is unavailable or your access has changed.');
            }
            $workspace = $matches[0];
        }
        $members = [];
        foreach ($this->repository->members($workspace['id']) as $row) {
            $member = $this->userManager->get($row['user_id']);
            $members[] = ['userId' => $row['user_id'], 'displayName' => $member?->getDisplayName() ?? $row['user_id'], 'role' => $row['role']];
        }
        return $this->contextCache = [
            'userId' => $user['id'], 'workspaceId' => $workspace['id'], 'workspace' => ['id' => $workspace['id'], 'name' => $workspace['name']],
            'role' => $workspace['role'], 'revision' => (int)$workspace['revision'], 'members' => $members,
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
        if (count($this->repository->workspacesFor($user['id'])) >= 50) {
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
        $this->repository->transaction(function () use ($context, $settings): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            $this->repository->setSettings($context['workspaceId'], $settings);
            $this->repository->audit($context['workspaceId'], null, 'settings.updated', $context['userId'], array_keys($settings));
        });
        $this->invalidate();
        return ['settings' => $settings];
    }

    public function changeMember(string $userId, ?string $role): array {
        $context = $this->context();
        AccessPolicy::requireManage($context['role']);
        if ($role !== null && !in_array($role, AccessPolicy::ROLES, true)) {
            throw new ApiException(422, 'invalid_role', 'Choose viewer, editor, manager or admin.');
        }
        $target = $this->userManager->get($userId);
        if ($role !== null && ($target === null || !$target->isEnabled())) {
            throw new ApiException(422, 'user_unavailable', 'Choose an existing active Nextcloud user ID.');
        }
        $existing = null;
        $admins = 0;
        foreach ($context['members'] as $member) {
            $admins += $member['role'] === 'admin' ? 1 : 0;
            if ($member['userId'] === $userId) {
                $existing = $member;
            }
        }
        if ($context['role'] !== 'admin' && (in_array($role, ['admin', 'manager'], true) || in_array($existing['role'] ?? '', ['admin', 'manager'], true))) {
            throw new ApiException(403, 'administrator_required', 'Only a workspace administrator can manage administrator and manager roles.');
        }
        if (($existing['role'] ?? '') === 'admin' && $role !== 'admin' && $admins <= 1) {
            throw new ApiException(409, 'last_administrator', 'Keep at least one workspace administrator.');
        }
        if ($role === null && $existing === null) {
            throw new ApiException(404, 'member_unavailable', 'This user is not a workspace member.');
        }
        $this->repository->transaction(function () use ($context, $userId, $role): void {
            $this->repository->lockWorkspace($context['workspaceId'], $context['revision']);
            if ($role === null && $this->repository->hasOwnedRecords($context['workspaceId'], $userId)) {
                throw new ApiException(409, 'ownership_transfer_required', 'Transfer this member’s record ownership before removing them. Deleted records also retain an owner until restored and reassigned.');
            }
            $this->repository->setMember($context['workspaceId'], $userId, $role);
            $this->repository->audit($context['workspaceId'], null, $role === null ? 'member.removed' : 'member.updated', $context['userId'], ['membership']);
        });
        $this->invalidate();
        return ['ok' => true];
    }

    public function invalidate(): void {
        $this->contextCache = null;
    }
}
