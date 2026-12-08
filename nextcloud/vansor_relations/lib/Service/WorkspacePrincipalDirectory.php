<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Exception\ApiException;
use OCP\Collaboration\Collaborators\ISearch;
use OCP\IGroupManager;
use OCP\IUserManager;
use OCP\Share\IShare;

/** Reuse Nextcloud's filtered picker and its native directory-visibility restrictions. */
final class WorkspacePrincipalDirectory {
    public function __construct(private ISearch $search, private IGroupManager $groups, private IUserManager $users, private WorkspaceTeamProvider $teams) {}

    public function search(string $kind, string $query, int $limit = 25): array {
        $types = ['user' => IShare::TYPE_USER, 'group' => IShare::TYPE_GROUP, 'team' => IShare::TYPE_CIRCLE];
        $keys = ['user' => 'users', 'group' => 'groups', 'team' => 'circles'];
        if (!isset($types[$kind])) throw new ApiException(422, 'invalid_principal_kind', 'Choose users, groups or Teams.');
        if (!mb_check_encoding($query, 'UTF-8') || mb_strlen($query) > 255 || preg_match('/[\x00-\x1f]/', $query)) throw new ApiException(422, 'invalid_search', 'Use a search of at most 255 characters.');
        if (trim($query) === '') return ['items' => [], 'hasMore' => false];
        if ($kind === 'team' && !$this->teams->available()) throw new ApiException(503, 'teams_unavailable', 'Nextcloud Teams is not enabled or its membership service is unavailable.');
        [$results, $more] = $this->search->filteredSearch(trim($query), [$types[$kind]], false, 'vansor_relations', null, $limit, 0);
        $items = [];
        foreach (array_merge($results['exact'][$keys[$kind]] ?? [], $results[$keys[$kind]] ?? []) as $entry) {
            $id = $entry['value']['shareWith'] ?? null;
            if (!is_string($id) || $id === '' || ($entry['value']['shareType'] ?? null) !== $types[$kind]) continue;
            if ($kind === 'user') {
                $user = $this->users->get($id);
                if (!$user || !$user->isEnabled()) continue;
                $name = $user->getDisplayName();
            } elseif ($kind === 'group') {
                $group = $this->groups->get($id);
                if (!$group || $group->hideFromCollaboration()) continue;
                $name = $group->getDisplayName();
            } else {
                try { $team = $this->teams->principal($id); }
                catch (ApiException) { continue; }
                $name = $team['displayName'];
            }
            $items[$id] = ['kind' => $kind, 'id' => $id, 'displayName' => $name];
            if (count($items) >= $limit) break;
        }
        return ['items' => array_values($items), 'hasMore' => (bool)$more];
    }

    /** Recheck a chosen principal through native filtering at the moment it is granted access. */
    public function resolve(string $kind, string $id): array {
        // Team pickers search names, while the saved identity is the opaque Team ID.
        $query = $kind === 'team' ? $this->teams->principal($id)['displayName'] : $id;
        foreach ($this->search($kind, $query, 100)['items'] as $item) if ($item['id'] === $id) return $item;
        throw new ApiException(422, 'principal_unavailable', 'This principal is unavailable in Nextcloud’s current sharing picker. Search again or check its native permissions.');
    }
}
