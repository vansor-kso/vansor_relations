<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\WorkspaceAccess;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\AccessPolicy;

return [
    'overlapping workspace roles are additive and invalid roles cannot authorize' => static function (): void {
        check(WorkspaceAccess::strongest('viewer', 'editor') === 'editor', 'A weaker role replaced editing access.');
        check(WorkspaceAccess::strongest('manager', 'viewer') === 'manager', 'An inherited viewer downgraded a manager.');
        check(WorkspaceAccess::strongest('editor', 'admin') === 'admin', 'An explicit admin lost its role.');
        check(WorkspaceAccess::strongest(null, 'invalid') === null, 'An invalid role became authorization.');
    },
    'group and Team grants require typed identities roles and revisions' => static function (): void {
        $valid = ['kind' => 'group', 'principalId' => 'Fictional team', 'role' => 'editor', 'revision' => 4];
        check(WorkspaceAccess::grant($valid) === $valid, 'Valid principal grant changed meaning.');
        rejects(fn() => WorkspaceAccess::grant([...$valid, 'role' => 'admin']), 422, 'invalid_access_grant');
        rejects(fn() => WorkspaceAccess::grant([...$valid, 'kind' => 'email']), 422, 'invalid_access_grant');
        rejects(fn() => WorkspaceAccess::grant([...$valid, 'principalId' => "test\nadmin"]), 422, 'invalid_access_grant');
        rejects(fn() => WorkspaceAccess::grant([...$valid, 'extra' => true]), 422, 'invalid_access_grant');
        rejects(fn() => WorkspaceAccess::grant([...$valid, 'revision' => '4']), 422, 'access_revision_required');
        rejects(fn() => WorkspaceAccess::revision(null), 428, 'access_revision_required');
    },
    'managers cannot create downgrade or remove manager principal grants' => static function (): void {
        WorkspaceAccess::requireGrantChange('manager', 'editor', 'viewer');
        WorkspaceAccess::requireGrantChange('admin', 'manager', 'viewer');
        rejects(fn() => WorkspaceAccess::requireGrantChange('manager', 'manager'), 403, 'administrator_required');
        rejects(fn() => WorkspaceAccess::requireGrantChange('manager', 'viewer', 'manager'), 403, 'administrator_required');
        rejects(fn() => WorkspaceAccess::requireGrantChange('manager', null, 'manager'), 403, 'administrator_required');
        rejects(fn() => WorkspaceAccess::requireGrantChange('editor', 'viewer'), 403, 'manager_required');
    },
    'revoked historical ownership can be retained without restoring access or new grants' => static function (): void {
        $validator = new RecordValidator(); $before = record(['ownerId' => 'former', 'ownerName' => 'Former owner']);
        $after = $validator->normalize([...$before, 'name' => 'Updated title'], 'w1', 'alice', members(), $before);
        check($after['ownerId'] === 'former' && $after['ownerName'] === 'Former owner', 'Historical ownership was lost.');
        check(!AccessPolicy::canRead($after, 'former', ''), 'Ownership bypassed workspace revocation.');
        rejects(fn() => $validator->normalize([...record(), 'ownerId' => 'former'], 'w1', 'alice', members()), 422, 'validation_failed');
        rejects(fn() => $validator->normalize([...record(), 'ownerId' => 'former'], 'w1', 'alice', members(), record()), 422, 'validation_failed');
        rejects(fn() => $validator->normalize([...$before, 'allowedUserIds' => ['former']], 'w1', 'alice', members(), $before), 422, 'validation_failed');
        $task = record(['kind' => 'task', 'ownerId' => 'former']);
        rejects(fn() => $validator->normalize([...$task, 'data' => ['assigneeIds' => ['former']]], 'w1', 'alice', members(), $task), 422, 'validation_failed');
    },
];
