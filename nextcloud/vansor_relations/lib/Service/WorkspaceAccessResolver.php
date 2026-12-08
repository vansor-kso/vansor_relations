<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Db\WorkspaceGrantStore;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\WorkspaceAccess;
use OCA\VansorRelations\Exception\ApiException;
use OCP\IGroupManager;
use OCP\IUserManager;
use OCP\IUserSession;

/** Resolve live principal membership separately from the bounded roster used for display. */
final class WorkspaceAccessResolver {
    private bool $groupsAvailable = true;
    private bool $teamsAvailable = true;

    public function __construct(private Repository $repository, private WorkspaceGrantStore $grants,
        private IGroupManager $groups, private IUserManager $users, private IUserSession $session,
        private WorkspaceTeamProvider $teams) {}

    public function workspacesFor(string $userId): array {
        $user = $this->users->get($userId);
        if (!$user || !$user->isEnabled() || $this->session->getUser()?->getUID() !== $userId) return [];
        $groupIds = []; $teamIds = [];
        try { $groupIds = $this->groups->getUserGroupIds($user); }
        catch (\Throwable) { $this->groupsAvailable = false; }
        if ($this->teams->available()) {
            try { $teamIds = $this->teams->currentIds(); }
            catch (\Throwable) { $this->teamsAvailable = false; }
        }
        $workspaces = [];
        foreach ($this->repository->workspacesFor($userId) as $row) $workspaces[$row['id']] = $row;
        foreach ($this->grants->workspaces($groupIds, $teamIds) as $row) {
            if (!in_array($row['role'], WorkspaceAccess::GRANT_ROLES, true)) continue;
            if (isset($workspaces[$row['id']])) $workspaces[$row['id']]['role'] = WorkspaceAccess::strongest($workspaces[$row['id']]['role'], $row['role']);
            else $workspaces[$row['id']] = $row;
        }
        return array_values($workspaces);
    }

    public function providers(): array {
        $teams = $this->teamsAvailable && $this->teams->available();
        return ['groups' => ['available' => $this->groupsAvailable, 'message' => $this->groupsAvailable ? '' : 'Nextcloud group membership could not be checked.'],
            'teams' => ['available' => $teams, 'message' => $teams ? '' : 'Nextcloud Teams is not enabled or its membership service is unavailable.']];
    }

    /** A target absent from a partial list is checked directly, never assumed to be a nonmember. */
    public function member(string $workspaceId, string $userId, bool $includeDirect = true): array {
        $user = $this->users->get($userId);
        if (!$user || !$user->isEnabled()) return ['member' => null, 'complete' => true];
        $member = $this->entry($userId, $user->getDisplayName()); $complete = true;
        if ($includeDirect) foreach ($this->repository->members($workspaceId) as $row) if ($row['user_id'] === $userId) {
            $member['directRole'] = $row['role'];
            $this->addSource($member, ['kind' => 'user', 'id' => $userId, 'displayName' => $user->getDisplayName(), 'role' => $row['role']]);
        }
        foreach ($this->grants->all($workspaceId) as $grant) {
            if (!in_array($grant['role'], WorkspaceAccess::GRANT_ROLES, true)) continue;
            try {
                if ($grant['principal_type'] === 'group') {
                    $group = $this->groups->get($grant['principal_id']);
                    if (!$group || !in_array($grant['principal_id'], $this->groups->getUserGroupIds($user), true)) continue;
                    $name = $group->getDisplayName();
                } else {
                    if (!$this->teams->contains($grant['principal_id'], $userId)) continue;
                    $name = $this->teams->principal($grant['principal_id'])['displayName'];
                }
                $this->addSource($member, $this->source($grant, $name));
            } catch (\Throwable) { $complete = false; }
        }
        return ['member' => $member['role'] === null ? null : $member, 'complete' => $complete];
    }

    /** All direct members remain visible; only inherited rosters are bounded. */
    public function roster(string $workspaceId, string $currentUserId, string $currentRole): array {
        $members = []; $complete = true; $inheritedCount = 0;
        foreach ($this->repository->members($workspaceId) as $row) {
            $user = $this->users->get($row['user_id']);
            $member = $this->entry($row['user_id'], $user?->getDisplayName() ?? $row['user_id']);
            $member['enabled'] = $user !== null && $user->isEnabled(); $member['directRole'] = $row['role'];
            $this->addSource($member, ['kind' => 'user', 'id' => $row['user_id'], 'displayName' => $member['displayName'], 'role' => $row['role']]);
            $members[$row['user_id']] = $member;
        }
        foreach ($this->grants->all($workspaceId) as $grant) {
            if (!in_array($grant['role'], WorkspaceAccess::GRANT_ROLES, true)) continue;
            try {
                if ($grant['principal_type'] === 'group') {
                    $group = $this->groups->get($grant['principal_id']);
                    if (!$group) continue;
                    $users = $group->searchUsers('', 1001, 0); $ids = array_map(static fn($user): string => $user->getUID(), $users);
                    if (count($ids) > 1000) { $complete = false; $ids = array_slice($ids, 0, 1000); }
                    $name = $group->getDisplayName();
                } else {
                    $name = $this->teams->principal($grant['principal_id'])['displayName'];
                    $roster = $this->teams->roster($grant['principal_id']); $ids = $roster['ids']; $complete = $complete && $roster['complete'];
                }
                foreach ($ids as $id) {
                    $user = $this->users->get($id);
                    if (!$user || !$user->isEnabled()) continue;
                    if (!isset($members[$id])) {
                        if ($inheritedCount >= 1000) { $complete = false; continue; }
                        $members[$id] = $this->entry($id, $user->getDisplayName()); $inheritedCount++;
                    }
                    $this->addSource($members[$id], $this->source($grant, $name));
                }
            } catch (\Throwable) { $complete = false; }
        }
        // A capped roster must never omit the caller or lower the role already established for this request.
        $user = $this->users->get($currentUserId);
        $members[$currentUserId] ??= $this->entry($currentUserId, $user?->getDisplayName() ?? $currentUserId);
        $current = $this->member($workspaceId, $currentUserId);
        $complete = $complete && $current['complete'];
        if ($current['member']) $members[$currentUserId] = $current['member'];
        $members[$currentUserId]['role'] = $currentRole;
        foreach ($members as $id => &$member) {
            if (!AccessPolicy::manages($currentRole) && $id !== $currentUserId) $member['sources'] = [];
        }
        unset($member);
        uasort($members, static fn(array $a, array $b): int => strcasecmp($a['displayName'], $b['displayName']) ?: strcmp($a['userId'], $b['userId']));
        return ['members' => array_values($members), 'membersComplete' => $complete];
    }

    public function grantInfo(array $grant): array {
        $available = true; $name = $grant['principal_type'] === 'group' ? 'Unavailable group' : 'Unavailable Team';
        try {
            if ($grant['principal_type'] === 'group') {
                $group = $this->groups->get($grant['principal_id']);
                if (!$group) $available = false; else $name = $group->getDisplayName();
            } else $name = $this->teams->principal($grant['principal_id'])['displayName'];
        } catch (\Throwable) { $available = false; }
        return ['id' => $grant['id'], 'kind' => $grant['principal_type'], 'principalId' => $grant['principal_id'], 'displayName' => $name, 'role' => $grant['role'], 'available' => $available];
    }

    private function entry(string $id, string $name): array {
        return ['userId' => $id, 'displayName' => $name, 'role' => null, 'directRole' => null, 'enabled' => true, 'sources' => []];
    }

    private function source(array $grant, string $name): array {
        return ['kind' => $grant['principal_type'], 'id' => $grant['principal_id'], 'displayName' => $name, 'role' => $grant['role']];
    }

    private function addSource(array &$member, array $source): void {
        $member['role'] = WorkspaceAccess::strongest($member['role'], $source['role']);
        $member['sources'][] = $source;
    }
}
