<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Exception\ApiException;
use OCP\IAppConfig;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

/** Workspace-owned folder bindings contain stable IDs, never another user's file contents. */
final class DocumentWorkspaceStore {
    private const APP = 'vansor_relations';

    public function __construct(private IAppConfig $config, private ILockingProvider $locks) {
    }

    /** Lazy keys keep per-record folder bindings out of ordinary app configuration loads. */
    public function settings(string $workspaceId): array {
        return $this->config->getValueArray(self::APP, $this->settingsKey($workspaceId), ['revision' => 0, 'sections' => []], true);
    }

    public function binding(string $workspaceId, string $recordId): ?array {
        $value = $this->config->getValueArray(self::APP, $this->bindingKey($workspaceId, $recordId), [], true);
        return $value ?: null;
    }

    /** Revision comparison happens under a shared server lock, before any setting is changed. */
    public function configure(string $workspaceId, mixed $revision, string $section, ?array $root): void {
        if (!is_int($revision) || $revision < 0) {
            throw new ApiException($revision === null ? 428 : 422, 'settings_revision_required', 'Reload the document folder settings before saving.');
        }
        $this->locked('settings:' . $workspaceId, function () use ($workspaceId, $revision, $section, $root): void {
            $this->requireNoMigration($workspaceId);
            $current = $this->settings($workspaceId);
            if ($current['revision'] !== $revision) {
                throw new ApiException(409, 'settings_revision_conflict', 'Document folder settings changed in another session. Reload them before saving.');
            }
            if ($root === null) { unset($current['sections'][$section]); }
            else { $current['sections'][$section] = $root; }
            $current['revision']++;
            $this->config->setValueArray(self::APP, $this->settingsKey($workspaceId), $current, true);
        });
    }

    /** Check the revision before Files writes; save all new connections together and keep existing ones. */
    public function configureMissing(string $workspaceId, mixed $revision, callable $prepare): void {
        if (!is_int($revision) || $revision < 0) {
            throw new ApiException($revision === null ? 428 : 422, 'settings_revision_required', 'Reload the document folder settings before saving.');
        }
        $this->locked('settings:' . $workspaceId, function () use ($workspaceId, $revision, $prepare): void {
            $this->requireNoMigration($workspaceId);
            $current = $this->settings($workspaceId);
            if ($current['revision'] !== $revision) {
                throw new ApiException(409, 'settings_revision_conflict', 'Document folder settings changed in another session. Reload them before saving.');
            }
            $additions = $prepare($current);
            if (!$additions) { return; }
            foreach ($additions as $section => $root) {
                if (isset($current['sections'][$section])) {
                    throw new ApiException(409, 'settings_revision_conflict', 'An existing folder connection cannot be replaced by guided setup.');
                }
                $current['sections'][$section] = $root;
            }
            $current['revision']++;
            $this->config->setValueArray(self::APP, $this->settingsKey($workspaceId), $current, true);
        });
    }

    /** Journal writes happen under the same settings lock as configuration changes. */
    public function migration(string $workspaceId): ?array {
        return $this->config->getValueArray(self::APP, $this->migrationKey($workspaceId), [], true) ?: null;
    }

    public function saveMigration(string $workspaceId, array $state): void {
        $this->config->setValueArray(self::APP, $this->migrationKey($workspaceId), $state, true);
    }

    /** Record/access edits, new folder bindings and root changes pause until migration finishes or stops. */
    public function requireNoMigration(string $workspaceId): void {
        if (in_array($this->migration($workspaceId)['status'] ?? '', ['running', 'paused'], true)) {
            throw new ApiException(409, 'document_migration_active', 'A document migration is in progress. Resume or stop it in Document folders before making this change.');
        }
    }

    /** Called under the settings lock after every moved folder has been verified. */
    public function finishMigration(string $workspaceId, array $state): void {
        $current = $this->settings($workspaceId);
        $root = ['folderId' => $state['folderId'], 'subpath' => ''];
        // Recover a request interrupted after settings were saved but before the journal was completed.
        if ($current['revision'] === $state['revision'] + 1 && ($current['sections'][$state['section']] ?? null) === $root) { return; }
        if ($current['revision'] !== $state['revision']) {
            throw new ApiException(409, 'settings_revision_conflict', 'Document settings changed. Stop this migration and preview the remaining folders again.');
        }
        $current['sections'][$state['section']] = $root; $current['revision']++;
        $this->config->setValueArray(self::APP, $this->settingsKey($workspaceId), $current, true);
    }

    public function migrationKey(string $workspaceId): string {
        return 'documents.migration.' . substr(hash('sha256', $workspaceId), 0, 40);
    }

    /** Call only inside the record lock; IDs are saved as each folder is created for safe retries. */
    public function saveBinding(string $workspaceId, string $recordId, array $binding): void {
        $this->config->setValueArray(self::APP, $this->bindingKey($workspaceId, $recordId), $binding, true);
    }

    /** Serialize lazy initialization and metadata exports across users sharing a workspace. */
    public function locked(string $scope, callable $operation): mixed {
        $key = hash('sha256', 'vansor-document-workspaces:' . $scope);
        try {
            $this->locks->acquireLock($key, ILockingProvider::LOCK_EXCLUSIVE);
            try {
                $this->config->clearCache();
                return $operation();
            } finally { $this->locks->releaseLock($key, ILockingProvider::LOCK_EXCLUSIVE); }
        } catch (LockedException) {
            throw new ApiException(423, 'document_workspace_busy', 'This document workspace is busy. Retry shortly.');
        }
    }

    /** Names are deterministic so a workspace can be backed up with its app configuration. */
    public function settingsKey(string $workspaceId): string {
        return 'documents.settings.' . substr(hash('sha256', $workspaceId), 0, 40);
    }

    public function bindingKey(string $workspaceId, string $recordId): string {
        return 'documents.record.' . substr(hash('sha256', $workspaceId . '/' . $recordId), 0, 40);
    }
}
