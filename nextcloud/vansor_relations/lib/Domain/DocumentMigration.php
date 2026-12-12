<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Deterministic migration planning rules shared by preview, execution and recovery. */
final class DocumentMigration {
    public const MAX_RECORDS = 1000;
    public const MAX_NODES = 10000;
    public const MAX_TOTAL_NODES = 50000;
    public const MAX_WORKSPACE_RECORDS = 10000;

    /** Bound processed and queued entries together before retaining more native node objects. */
    public static function requireNodeBudget(int $nodes, int $limit = self::MAX_NODES): void {
        if ($nodes > $limit) {
            throw new ApiException(422, 'document_migration_too_large', 'The folder inventory exceeds the safe migration limit. Move folders through Nextcloud Files in smaller batches.');
        }
    }

    /** Require explicit native folder identity and a current settings revision. */
    public static function input(array $input): array {
        $revision = $input['revision'] ?? null;
        if (!is_int($revision) || $revision < 0) {
            throw new ApiException($revision === null ? 428 : 422, 'settings_revision_required', 'Reload document settings before planning a move.');
        }
        if (!is_int($input['folderId'] ?? null) || $input['folderId'] < 1) {
            throw new ApiException(422, 'invalid_folder_id', 'Choose an existing destination folder in Nextcloud Files.');
        }
        if (!is_string($input['section'] ?? null) || !isset(DocumentChecklist::SECTIONS[$input['section']])) {
            throw new ApiException(422, 'invalid_document_section', 'Choose one document section to move.');
        }
        if (isset($input['includeRestricted']) && !is_bool($input['includeRestricted'])) {
            throw new ApiException(422, 'invalid_migration', 'The restricted-record choice must be a boolean.');
        }
        return ['revision' => $revision, 'folderId' => $input['folderId'], 'section' => $input['section'], 'includeRestricted' => $input['includeRestricted'] ?? false];
    }

    /** A public child of a restricted parent remains private for folder-migration purposes. */
    public static function restrictedIds(array $records): array {
        $restricted = []; $dependents = [];
        foreach ($records as $record) {
            if ($record['visibility'] === 'restricted') { $restricted[$record['id']] = true; }
            foreach (References::extract($record) as $reference) {
                $dependents[$reference['id']][] = $record['id'];
                if (!isset($records[$reference['id']])) { $restricted[$record['id']] = true; }
            }
        }
        $queue = array_keys($restricted);
        for ($index = 0; $index < count($queue); $index++) {
            foreach ($dependents[$queue[$index]] ?? [] as $id) {
                if (!isset($restricted[$id])) { $restricted[$id] = true; $queue[] = $id; }
            }
        }
        return $restricted;
    }

    /** The digest excludes presentation timestamps, and includes every planned source and destination. */
    public static function digest(array $plan): string {
        return hash('sha256', json_encode(array_intersect_key($plan, array_flip([
            'workspaceId', 'actorId', 'revision', 'folderId', 'section', 'includeRestricted', 'destinationPath', 'entries',
        ])), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    }

    /** Allocate a deterministic unused basename; never adopt somebody else's same-name folder. */
    public static function targetName(string $name, string $recordId, array $occupied): string {
        $base = mb_substr($name, 0, 160); $candidate = $base;
        $used = array_fill_keys(array_map('mb_strtolower', $occupied), true); $number = 1;
        while (isset($used[mb_strtolower($candidate)])) {
            $candidate = $base . ' (' . substr($recordId, 0, 8) . ($number > 1 ? '-' . $number : '') . ')';
            $number++;
        }
        return $candidate;
    }
}
