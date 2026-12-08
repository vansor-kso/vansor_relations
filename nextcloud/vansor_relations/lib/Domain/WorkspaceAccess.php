<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Additive workspace grants never create an inherited administrator. */
final class WorkspaceAccess {
    public const GRANT_ROLES = ['viewer', 'editor', 'manager'];

    /** Return the strongest valid role without relying on alphabetic ordering. */
    public static function strongest(?string $first, ?string $second): ?string {
        $roles = array_flip(AccessPolicy::ROLES);
        if ($first === null || !isset($roles[$first])) return isset($roles[$second ?? '']) ? $second : null;
        return isset($roles[$second ?? '']) && $roles[$second] > $roles[$first] ? $second : $first;
    }

    /** Validate a group/Team grant independently of directory visibility. */
    public static function grant(array $input): array {
        if (array_diff(array_keys($input), ['kind', 'principalId', 'role', 'revision'])) self::fail('Use a principal, role and current access revision.');
        $kind = $input['kind'] ?? null; $id = $input['principalId'] ?? null; $role = $input['role'] ?? null;
        if (!in_array($kind, ['group', 'team'], true)) self::fail('Choose a Nextcloud group or Team.');
        if (!is_string($id) || trim($id) === '' || !mb_check_encoding($id, 'UTF-8') || mb_strlen($id) > 255 || preg_match('/[\x00-\x1f]/', $id)) self::fail('Choose an existing Nextcloud principal.');
        if (!in_array($role, self::GRANT_ROLES, true)) self::fail('Group and Team access can be viewer, editor or manager. Administrators must be individual users.');
        self::revision($input['revision'] ?? null);
        return ['kind' => $kind, 'principalId' => $id, 'role' => $role, 'revision' => $input['revision']];
    }

    public static function revision(mixed $revision): int {
        if (!is_int($revision) || $revision < 1) throw new ApiException($revision === null ? 428 : 422, 'access_revision_required', 'Reload workspace access before making changes.');
        return $revision;
    }

    public static function requireGrantChange(string $actorRole, ?string $newRole, ?string $existingRole = null): void {
        AccessPolicy::requireManage($actorRole);
        if ($actorRole !== 'admin' && ($newRole === 'manager' || $existingRole === 'manager')) throw new ApiException(403, 'administrator_required', 'Only a workspace administrator can manage manager grants.');
    }

    private static function fail(string $message): never {
        throw new ApiException(422, 'invalid_access_grant', $message);
    }
}
