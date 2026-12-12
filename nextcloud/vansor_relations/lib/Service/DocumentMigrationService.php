<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Domain\DocumentMigration;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Exception\ApiException;
use OCP\IUserSession;

/** Journaled, resumable migration of one section's existing record folders into a shared destination. */
final class DocumentMigrationService {
    public function __construct(private WorkspaceService $workspaces, private RecordService $records,
        private DocumentWorkspaceStore $store, private DocumentWorkspaceFiles $files,
        private DocumentMigrationFiles $moves, private IUserSession $session) {
    }

    /** Read-only preview includes collision-resolved names and excluded restricted records. */
    public function preview(array $input): array {
        $context = $this->context(); $input = DocumentMigration::input($input);
        $this->store->requireNoMigration($context['workspaceId']);
        return $this->plan($context, $input);
    }

    /** Managers can inspect progress without learning another user's private Files paths. */
    public function status(): array {
        $context = $this->context();
        return ['migration' => $this->summary($context, $this->store->migration($context['workspaceId']))];
    }

    /** Start with a reviewed digest, then move one folder per request to provide bounded resumable progress. */
    public function run(array $input): array {
        $context = $this->context(); $workspaceId = $context['workspaceId'];
        return $this->store->locked('settings:' . $workspaceId, function () use ($context, $workspaceId, $input): array {
            $fresh = $this->context(); $this->sameContext($context, $fresh);
            $state = $this->store->migration($workspaceId);
            if (isset($input['migrationId'])) {
                if (!is_string($input['migrationId']) || $state === null || $state['id'] !== $input['migrationId']) {
                    throw new ApiException(409, 'document_migration_changed', 'This migration is no longer current. Refresh its status.');
                }
                if ($state['actorId'] !== $fresh['userId']) {
                    throw new ApiException(403, 'document_migration_owner', 'Resume this migration with the account that prepared it, or stop it and create a fresh preview.');
                }
                if (in_array($state['status'], ['completed', 'stopped'], true)) { return ['migration' => $this->summary($fresh, $state)]; }
            } else {
                $this->store->requireNoMigration($workspaceId);
                $parameters = DocumentMigration::input($input); $plan = $this->plan($fresh, $parameters);
                if (!is_string($input['planHash'] ?? null) || !hash_equals($plan['planHash'], $input['planHash'])) {
                    throw new ApiException(409, 'document_migration_preview_changed', 'The folders changed after preview. Review a new preview before moving anything.');
                }
                if (!$plan['canStart']) { throw new ApiException(409, 'document_migration_unavailable', 'Resolve the blocked folders shown in the preview first.'); }
                if (($input['confirmFilesAccess'] ?? null) !== true
                    || ($plan['includeRestricted'] && ($input['confirmRestrictedAccess'] ?? null) !== true)) {
                    throw new ApiException(422, 'document_migration_confirmation', 'Confirm the destination audience before moving these folders.');
                }
                $state = $plan + ['id' => Ids::uuid(), 'status' => 'running', 'error' => null, 'startedAt' => gmdate(DATE_ATOM)];
                foreach ($state['entries'] as &$entry) { $entry['status'] = $entry['action'] === 'move' ? 'pending' : $entry['action']; }
                unset($entry);
                $this->store->saveMigration($workspaceId, $state);
            }
            $state['status'] = 'running'; $state['error'] = null;
            try {
                $this->step($fresh, $state);
            } catch (\Throwable $error) {
                $state['status'] = 'paused';
                $state['error'] = ['code' => $error instanceof ApiException ? $error->errorCode : 'document_migration_incomplete',
                    'message' => $error instanceof ApiException ? $error->getMessage() : 'Nextcloud could not complete this move. Check Files and refresh migration status before resuming.'];
            }
            $state['updatedAt'] = gmdate(DATE_ATOM); $this->store->saveMigration($workspaceId, $state);
            return ['migration' => $this->summary($fresh, $state)];
        });
    }

    /** Stop future moves; already moved folders retain their IDs and existing record bindings. */
    public function stop(array $input): array {
        $context = $this->context(); $workspaceId = $context['workspaceId'];
        return $this->store->locked('settings:' . $workspaceId, function () use ($context, $workspaceId, $input): array {
            $fresh = $this->context(); $this->sameContext($context, $fresh); $state = $this->store->migration($workspaceId);
            if ($state === null || ($input['migrationId'] ?? null) !== $state['id']) {
                throw new ApiException(409, 'document_migration_changed', 'Refresh the current migration before stopping it.');
            }
            if (!in_array($state['status'], ['completed', 'stopped'], true)) {
                // Reconcile progress if a response was lost after a native move. This never moves bytes.
                try {
                    $destination = $this->files->folder($state['folderId'], $fresh['userId']);
                    foreach ($state['entries'] as $index => $entry) {
                        if ($entry['status'] === 'pending' && $this->moves->atDestination($entry, $destination, $fresh['userId'])) {
                            $state['entries'][$index]['status'] = 'moved';
                        }
                    }
                } catch (\Throwable) { /* Stopping remains possible when Files access has been revoked. */ }
                // A request may have ended between committing settings and recording completion.
                $settings = $this->store->settings($workspaceId);
                $committed = $settings['revision'] === $state['revision'] + 1
                    && ($settings['sections'][$state['section']] ?? null) === ['folderId' => $state['folderId'], 'subpath' => ''];
                $state['status'] = $committed ? 'completed' : 'stopped'; $state['updatedAt'] = gmdate(DATE_ATOM);
                $this->store->saveMigration($workspaceId, $state);
            }
            return ['migration' => $this->summary($fresh, $state)];
        });
    }

    /** Recheck permissions and record identity for the next row; reconcile interrupted native moves first. */
    private function step(array $context, array &$state): void {
        $workspaceId = $context['workspaceId']; $userId = $context['userId'];
        $destination = $this->files->folder($state['folderId'], $userId, true);
        if ($destination->getPath() !== $state['destinationPath']) {
            throw new ApiException(409, 'document_migration_destination_changed', 'The destination moved. Stop this migration and review a new preview.');
        }
        foreach ($state['entries'] as $index => $entry) {
            if ($entry['status'] !== 'pending') { continue; }
            $this->store->locked('record:' . $workspaceId . ':' . $entry['recordId'], function () use ($context, $entry, $destination, &$state, $index): void {
                $record = $this->records->fresh($entry['recordId']); AccessPolicy::requireRevision($record, $entry['recordRevision']);
                $restricted = DocumentMigration::restrictedIds($this->records->readable());
                if (!$state['includeRestricted'] && isset($restricted[$record['id']])) {
                    throw new ApiException(409, 'document_migration_access_changed', 'A record is now restricted. Stop this migration and review its destination access.');
                }
                $binding = $this->store->binding($context['workspaceId'], $record['id']);
                if (($binding['folderId'] ?? null) !== $entry['folderId']) {
                    throw new ApiException(409, 'document_migration_binding_changed', 'A record folder binding changed. Stop and preview the remaining folders again.');
                }
                $this->moves->move($entry, $destination, $context['userId']);
                $binding['rootFolderId'] = $state['folderId'];
                $this->store->saveBinding($context['workspaceId'], $record['id'], $binding);
                $state['entries'][$index]['status'] = 'moved';
                $this->store->saveMigration($context['workspaceId'], $state);
            });
            break;
        }
        if (!array_filter($state['entries'], static fn(array $entry): bool => $entry['status'] === 'pending')) {
            foreach ($state['entries'] as $entry) {
                if (in_array($entry['status'], ['moved', 'keep'], true) && !$this->moves->atDestination($entry, $destination, $userId)) {
                    throw new ApiException(409, 'document_migration_destination_changed', 'A completed folder moved again. Inspect Files before completing migration.');
                }
            }
            $this->store->finishMigration($workspaceId, $state); $state['status'] = 'completed';
        }
    }

    /** Planning reads only active readable records and each already-bound folder; unrelated files stay put. */
    private function plan(array $context, array $input): array {
        $settings = $this->store->settings($context['workspaceId']);
        if ($settings['revision'] !== $input['revision']) {
            throw new ApiException(409, 'settings_revision_conflict', 'Document settings changed. Refresh before planning the move.');
        }
        $destination = $this->files->folder($input['folderId'], $context['userId'], true);
        $this->moves->requireSupported($destination);
        $children = $destination->getDirectoryListing(); DocumentMigration::requireNodeBudget(count($children));
        $names = array_map(static fn($node): string => $node->getName(), $children); unset($children);
        $boundFolders = [];
        foreach ($this->records->migrationRecordIds() as $id) {
            $bound = $this->store->binding($context['workspaceId'], $id);
            if ($bound !== null) { $boundFolders[(int)$bound['folderId']][] = $id; }
        }
        $records = $this->records->freshReadable(true); ksort($records); $restricted = DocumentMigration::restrictedIds($records);
        $entries = []; $futureRecords = 0; $remainingNodes = DocumentMigration::MAX_TOTAL_NODES;
        foreach ($records as $record) {
            if ($record['deletedAt'] !== null) { continue; }
            $binding = $this->store->binding($context['workspaceId'], $record['id']);
            if (($binding['section'] ?? DocumentChecklist::section($record['kind'])) !== $input['section']) { continue; }
            if ($binding === null) { $futureRecords++; continue; }
            if (count($entries) >= DocumentMigration::MAX_RECORDS) { throw new ApiException(422, 'document_migration_too_large', 'This section exceeds 1,000 bound folders. Move folders through Nextcloud Files in smaller batches.'); }
            $entry = ['recordId' => $record['id'], 'recordRevision' => $record['revision'], 'name' => $record['name'],
                'restricted' => isset($restricted[$record['id']]), 'action' => 'move'];
            if ($entry['restricted'] && !$input['includeRestricted']) {
                $entry['action'] = 'excluded'; $entries[] = $entry; continue;
            }
            try {
                $source = $this->files->folder((int)$binding['folderId'], $context['userId']);
                foreach (array_keys(DocumentChecklist::CATEGORIES) as $key) { $this->files->category($binding, $key, $context['userId']); }
                $sameParent = $source->getParent()->getId() === $destination->getId();
                $name = $sameParent ? $source->getName() : DocumentMigration::targetName($source->getName(), $record['id'], $names);
                if (!$sameParent) { $this->moves->validate($source, $destination, $name); }
                $entry += ['folderId' => $source->getId(), 'sourcePath' => $source->getPath(), 'source' => $this->files->describe($source, $context['userId']),
                    'etag' => $source->getEtag(), 'targetName' => $name, 'inventory' => $this->moves->inventory($source, $remainingNodes)];
                foreach ($entry['inventory']['folderIds'] as $folderId) {
                    if (array_diff($boundFolders[$folderId] ?? [], [$record['id']])) {
                        throw new ApiException(409, 'document_migration_nested_record', 'This source contains another record’s folder. Separate those record folders in Files before migrating.');
                    }
                }
                unset($entry['inventory']['folderIds']);
                $entry['action'] = $sameParent ? 'keep' : 'move'; $names[] = $name;
            } catch (\Throwable $error) {
                if ($error instanceof ApiException && $error->errorCode === 'document_migration_too_large') { throw $error; }
                unset($entry['inventory']['folderIds']);
                $entry['action'] = 'blocked'; $entry['reason'] = $error instanceof ApiException ? $error->getMessage() : 'The source folder or its categories are unavailable in Nextcloud Files.';
            }
            $entries[] = $entry;
        }
        usort($entries, static fn(array $a, array $b): int => strcmp($a['recordId'], $b['recordId']));
        $plan = $input + ['workspaceId' => $context['workspaceId'], 'actorId' => $context['userId'], 'destinationPath' => $destination->getPath(),
            'destination' => $this->files->describe($destination, $context['userId']), 'entries' => $entries, 'futureRecords' => $futureRecords,
            'canStart' => !array_filter($entries, static fn(array $entry): bool => $entry['action'] === 'blocked'),
            'permissionsNote' => 'Moved files inherit the destination’s native Files access. Verify its collaborators in Nextcloud Files. This preview checks your account only, not every workspace member or Team folder ACL.',
            'checkedAt' => gmdate(DATE_ATOM)];
        $plan['planHash'] = DocumentMigration::digest($plan);
        return $plan;
    }

    /** Return no saved paths to a manager who cannot access the migration destination. */
    private function summary(array $context, ?array $state): ?array {
        if ($state === null) { return null; }
        $counts = array_count_values(array_column($state['entries'], 'status')); $destination = null;
        try { $destination = $this->files->describe($this->files->folder($state['folderId'], $context['userId']), $context['userId']); } catch (\Throwable) { }
        return array_intersect_key($state, array_flip(['id', 'status', 'section', 'startedAt', 'updatedAt']))
            + ['moved' => $counts['moved'] ?? 0, 'pending' => $counts['pending'] ?? 0, 'kept' => $counts['keep'] ?? 0,
                'excluded' => $counts['excluded'] ?? 0, 'destination' => $destination,
                'canResume' => $context['userId'] === $state['actorId'] && $destination !== null,
                'error' => $context['userId'] === $state['actorId'] ? $state['error'] : null];
    }

    private function context(): array {
        $this->workspaces->invalidate(); $context = $this->workspaces->context();
        if ($this->session->getUser()?->getUID() !== $context['userId']) { throw new ApiException(401, 'authentication_required', 'Sign in to Nextcloud.'); }
        AccessPolicy::requireManage($context['role']);
        return $context;
    }

    private function sameContext(array $expected, array $actual): void {
        if ($expected['workspaceId'] !== $actual['workspaceId'] || $expected['userId'] !== $actual['userId']) {
            throw new ApiException(409, 'workspace_changed', 'Your selected workspace changed. Refresh before continuing.');
        }
    }
}
