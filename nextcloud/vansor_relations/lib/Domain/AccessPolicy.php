<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Central record and workspace policy, also exercised without a running server. */
final class AccessPolicy {
    public const ROLES = ['viewer', 'editor', 'manager', 'admin'];

    public static function manages(string $role): bool {
        return in_array($role, ['manager', 'admin'], true);
    }

    public static function edits(string $role): bool {
        return in_array($role, ['editor', 'manager', 'admin'], true);
    }

    public static function canRead(array $record, string $userId, string $role): bool {
        if (!in_array($role, self::ROLES, true)) {
            return false;
        }
        return self::manages($role)
            || $record['visibility'] === 'workspace'
            || $record['ownerId'] === $userId
            || in_array($userId, $record['allowedUserIds'], true);
    }

    public static function requireEdit(string $role): void {
        if (!self::edits($role)) {
            throw new ApiException(403, 'read_only', 'Your workspace role allows viewing only.');
        }
    }

    public static function requireManage(string $role): void {
        if (!self::manages($role)) {
            throw new ApiException(403, 'manager_required', 'A workspace manager or administrator must perform this action.');
        }
    }

    /** Editors can change content, but only owners/managers can change access. */
    public static function requireAccessChange(array $before, array $after, string $userId, string $role): void {
        if (self::manages($role) || $before['ownerId'] === $userId) {
            return;
        }
        foreach (['ownerId', 'visibility', 'allowedUserIds'] as $field) {
            if ($before[$field] !== $after[$field]) {
                throw new ApiException(403, 'owner_required', 'Only the record owner or a workspace manager can change record access.');
            }
        }
    }

    /** Compare optimistic revisions before constructing the guarded database write. */
    public static function requireRevision(array $record, mixed $revision): int {
        if ($revision === null) {
            throw new ApiException(428, 'revision_required', 'Reload the record before saving it; a revision is required.');
        }
        if (!is_int($revision) || $revision < 1) {
            throw new ApiException(422, 'invalid_revision', 'The record revision must be a positive integer.');
        }
        if ($record['revision'] !== $revision) {
            throw new ApiException(409, 'revision_conflict', 'This record changed in another session. Reload it and review your changes.');
        }
        return $revision;
    }
}
