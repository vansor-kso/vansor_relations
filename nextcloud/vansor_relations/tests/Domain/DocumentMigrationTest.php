<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DocumentMigration;

return [
    'migration requires typed destination identity, section and current settings revision' => static function (): void {
        $input = ['revision' => 3, 'folderId' => 17, 'section' => 'funding'];
        check(DocumentMigration::input($input)['includeRestricted'] === false, 'Restricted records must be excluded by default.');
        rejects(fn() => DocumentMigration::input(array_diff_key($input, ['revision' => true])), 428, 'settings_revision_required');
        rejects(fn() => DocumentMigration::input(array_replace($input, ['revision' => '3'])), 422, 'settings_revision_required');
        rejects(fn() => DocumentMigration::input(array_replace($input, ['folderId' => 0])), 422, 'invalid_folder_id');
        rejects(fn() => DocumentMigration::input(array_replace($input, ['section' => '../funding'])), 422, 'invalid_document_section');
        rejects(fn() => DocumentMigration::input(array_replace($input, ['includeRestricted' => 'false'])), 422, 'invalid_migration');
    },
    'migration restriction follows transitive references and unknown parents' => static function (): void {
        $records = [
            'private' => record(['id' => 'private', 'visibility' => 'restricted']),
            'child' => record(['id' => 'child', 'visibility' => 'workspace', 'data' => ['relatedIds' => ['private']]]),
            'grandchild' => record(['id' => 'grandchild', 'visibility' => 'workspace', 'data' => ['relatedIds' => ['child']]]),
            'unknown' => record(['id' => 'unknown', 'visibility' => 'workspace', 'data' => ['relatedIds' => ['hidden']]]),
            'safe' => record(['id' => 'safe', 'visibility' => 'workspace']),
        ];
        $restricted = DocumentMigration::restrictedIds($records);
        foreach (['private', 'child', 'grandchild', 'unknown'] as $id) { check(isset($restricted[$id]), 'Inherited restriction was dropped.'); }
        check(!isset($restricted['safe']), 'An independent workspace record was incorrectly excluded.');
    },
    'migration collision names are deterministic and never claim an existing folder' => static function (): void {
        check(DocumentMigration::targetName('Proposal', '12345678-9', ['proposal']) === 'Proposal (12345678)', 'Case-insensitive collision was not resolved.');
        check(DocumentMigration::targetName('Proposal', '12345678-9', ['Proposal', 'Proposal (12345678)']) === 'Proposal (12345678-2)', 'Second collision was not resolved.');
        check(DocumentMigration::targetName('Proposal', '12345678-9', []) === 'Proposal', 'Unoccupied name changed.');
    },
    'migration budgets bound queued entries and the aggregate section inventory' => static function (): void {
        DocumentMigration::requireNodeBudget(DocumentMigration::MAX_NODES);
        rejects(fn() => DocumentMigration::requireNodeBudget(DocumentMigration::MAX_NODES + 1), 422, 'document_migration_too_large');
        DocumentMigration::requireNodeBudget(8, 8);
        rejects(fn() => DocumentMigration::requireNodeBudget(9, 8), 422, 'document_migration_too_large');
        rejects(fn() => DocumentMigration::requireNodeBudget(1, 0), 422, 'document_migration_too_large');
    },
    'migration digest detects changed permissions scope and source facts but ignores timestamps' => static function (): void {
        $plan = ['workspaceId' => 'w', 'actorId' => 'a', 'revision' => 3, 'folderId' => 17, 'section' => 'funding',
            'includeRestricted' => false, 'destinationPath' => '/a/files/Team', 'entries' => [['folderId' => 9, 'etag' => 'v1']], 'checkedAt' => 'first'];
        $hash = DocumentMigration::digest($plan);
        check(DocumentMigration::digest(array_replace($plan, ['checkedAt' => 'later'])) === $hash, 'A presentation timestamp invalidated an unchanged plan.');
        foreach (['actorId' => 'b', 'revision' => 4, 'folderId' => 18, 'includeRestricted' => true, 'entries' => [['folderId' => 9, 'etag' => 'v2']]] as $key => $value) {
            check(DocumentMigration::digest(array_replace($plan, [$key => $value])) !== $hash, 'Migration digest omitted ' . $key);
        }
    },
];
