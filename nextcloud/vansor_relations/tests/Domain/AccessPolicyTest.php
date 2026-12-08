<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\AccessPolicy;

return [
    'restricted records deny other editors and viewers' => static function (): void {
        check(!AccessPolicy::canRead(record(), 'bob', 'editor'), 'Uninvited editor gained restricted access.');
        check(!AccessPolicy::canRead(record(), 'bob', 'viewer'), 'Viewer gained restricted access.');
        check(AccessPolicy::canRead(record(), 'alice', 'editor'), 'Owner lost access.');
        check(AccessPolicy::canRead(record(), 'bob', 'manager'), 'Manager must be able to administer records.');
        check(!AccessPolicy::canRead(record(), 'alice', ''), 'Record ownership cannot bypass workspace membership.');
    },
    'explicit record grants require a valid workspace role' => static function (): void {
        $r = record(['allowedUserIds' => ['bob']]);
        check(AccessPolicy::canRead($r, 'bob', 'viewer'), 'Explicit grant was ignored.');
        check(!AccessPolicy::canRead($r, 'bob', ''), 'Stale grant bypassed workspace revocation.');
    },
    'viewer cannot mutate and editor cannot manage' => static function (): void {
        rejects(static fn() => AccessPolicy::requireEdit('viewer'), 403, 'read_only');
        rejects(static fn() => AccessPolicy::requireManage('editor'), 403, 'manager_required');
    },
    'readable content does not grant access-control administration' => static function (): void {
        $before = record(['visibility' => 'workspace']);
        $after = array_replace($before, ['ownerId' => 'bob']);
        rejects(static fn() => AccessPolicy::requireAccessChange($before, $after, 'bob', 'editor'), 403, 'owner_required');
        AccessPolicy::requireAccessChange($before, $after, 'alice', 'editor');
    },
    'missing and stale revisions cannot overwrite records' => static function (): void {
        rejects(static fn() => AccessPolicy::requireRevision(record(), null), 428, 'revision_required');
        rejects(static fn() => AccessPolicy::requireRevision(record(), 2), 409, 'revision_conflict');
        rejects(static fn() => AccessPolicy::requireRevision(record(), '3'), 422, 'invalid_revision');
        check(AccessPolicy::requireRevision(record(), 3) === 3, 'Matching revision was rejected.');
    },
];
