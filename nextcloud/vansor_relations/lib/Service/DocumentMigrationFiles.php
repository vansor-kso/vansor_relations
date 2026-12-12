<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\DocumentMigration;
use OCA\VansorRelations\Exception\ApiException;
use OCP\EventDispatcher\IEventDispatcher;
use OCP\Exceptions\AbortedEventException;
use OCP\Files\Events\Node\BeforeNodeRenamedEvent;
use OCP\Files\Folder;
use OCP\Files\IHomeStorage;
use OCP\Files\Node;
use OCP\Files\Storage\ISharedStorage;
use OCP\IUserSession;
use OCP\Share\IManager;
use OCP\Share\IShare;

/** Uses public native node moves and verifies the entire retained folder/file identity tree. */
final class DocumentMigrationFiles {
    public function __construct(private DocumentWorkspaceFiles $files, private IEventDispatcher $events,
        private IManager $shares, private IUserSession $session) {
    }

    /** Native home sources preserve inspectable contents; local Team folders are destinations only. */
    public function requireSupported(Node $node, bool $allowTeam = true, int $depth = 0): void {
        $storage = $node->getStorage(); $mount = $node->getMountPoint();
        if ($depth < 8 && !$node->isEncrypted() && $storage->isLocal()) {
            if ($mount->getMountType() === 'group') {
                if (!$allowTeam) {
                    throw new ApiException(409, 'document_migration_source_unsupported', 'Move existing Team-folder sources through Nextcloud Files. Their public listings cannot verify every hidden descendant; existing record connections use the retained file IDs.');
                }
                return;
            }
            $owner = $node->getOwner();
            if ($mount->getMountType() === '' && $storage->instanceOfStorage(IHomeStorage::class)
                && $owner instanceof \OCP\IUser && $storage->getId() === 'home::' . $owner->getUID()) { return; }
            if ($mount->getMountType() === 'shared' && $storage->instanceOfStorage(ISharedStorage::class)) {
                $source = $storage instanceof ISharedStorage ? $storage->getShare()->getNode() : $this->sharedSource($node);
                if ($source !== null) { $this->requireSupported($source, $allowTeam, $depth + 1); return; }
            }
        }
        throw new ApiException(409, 'document_migration_storage_unsupported', 'Migration supports native local home folders, their shares, and local Team folders. External, object, encrypted, or unrecognized storage must be handled separately in Nextcloud Files.');
    }

    /** Public share lookup handles core wrappers without reaching through private storage internals. */
    private function sharedSource(Node $node): ?Node {
        $userId = $this->session->getUser()?->getUID();
        if ($userId === null) { return null; }
        $rootId = (int)$node->getMountPoint()->getStorageRootId();
        $root = $this->files->folder($rootId, $userId);
        foreach ([IShare::TYPE_USER, IShare::TYPE_GROUP] as $type) {
            foreach ($this->shares->getSharedWith($userId, $type, $root, 1) as $share) {
                if ($share->getNodeId() === $rootId) { return $share->getNode(); }
            }
        }
        return null;
    }

    /** Inventory native IDs without reading document bytes; nested mounts fail before a move. */
    public function inventory(Folder $folder, ?int &$remaining = null): array {
        $rows = []; $queue = [[$folder, '']]; $mount = $folder->getMountPoint()->getMountPoint();
        $remaining ??= DocumentMigration::MAX_TOTAL_NODES;
        DocumentMigration::requireNodeBudget(1, $remaining); $remaining--;
        while ($queue) {
            [$current, $relative] = array_pop($queue);
            if ($current->isEncrypted()) {
                throw new ApiException(409, 'document_migration_storage_unsupported', 'This source contains encrypted content. Handle encrypted folders separately in Nextcloud Files.');
            }
            if (!$current->isReadable() || $current->getMountPoint()->getMountPoint() !== $mount) {
                throw new ApiException(409, 'document_migration_unavailable', 'A source contains unreadable files or another mounted folder. Move that content separately in Files.');
            }
            $rows[] = [$relative, $current->getId(), $current instanceof Folder ? 'folder' : 'file'];
            if ($current instanceof Folder) {
                $children = $current->getDirectoryListing();
                DocumentMigration::requireNodeBudget(count($rows) + count($queue) + count($children));
                DocumentMigration::requireNodeBudget(count($children), $remaining); $remaining -= count($children);
                foreach ($children as $child) { $queue[] = [$child, $relative . '/' . $child->getName()]; }
                unset($children);
            }
        }
        usort($rows, static fn(array $a, array $b): int => strcmp($a[0], $b[0]));
        return ['nodes' => count($rows), 'identity' => hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR)),
            'folderIds' => array_values(array_column(array_filter($rows, static fn(array $row): bool => $row[2] === 'folder'), 1))];
    }

    /** A move must never include its destination, rename a mount, or overwrite an unrelated folder. */
    public function validate(Folder $source, Folder $destination, string $targetName): void {
        $this->requireSupported($source, false); $this->requireSupported($destination);
        $sourcePath = rtrim($source->getPath(), '/'); $targetPath = rtrim($destination->getPath(), '/');
        if ($sourcePath === $targetPath || str_starts_with($targetPath . '/', $sourcePath . '/')) {
            throw new ApiException(409, 'document_migration_descendant', 'Choose a destination outside every record folder being moved.');
        }
        if (!$source->isReadable() || !$source->isDeletable() || !$source->getStorage()->isDeletable($source->getInternalPath())
            || !$destination->isReadable() || !$destination->isCreatable()
            || rtrim($source->getMountPoint()->getMountPoint(), '/') === $sourcePath) {
            throw new ApiException(403, 'document_migration_unavailable', 'Nextcloud does not allow this folder move, or the source is a mount root.');
        }
        // Team ACLs can hide an occupied name from nodeExists; the public cache ID lookup stays conservative.
        $internalTarget = trim($destination->getInternalPath() . '/' . $targetName, '/');
        $targetId = $destination->getStorage()->getCache()->getId($internalTarget);
        if (($targetId > 0 && $targetId !== $source->getId())
            || ($destination->nodeExists($targetName) && $destination->get($targetName)->getId() !== $source->getId())) {
            throw new ApiException(409, 'document_migration_collision', 'The planned destination name is now occupied. Stop and preview the remaining folders again.');
        }
    }

    /** Recover an acknowledged or interrupted move by checking location and every stable identity. */
    public function atDestination(array $entry, Folder $destination, string $userId): bool {
        $source = $this->files->folder($entry['folderId'], $userId);
        if ($source->getParent()->getId() !== $destination->getId() || $source->getName() !== $entry['targetName']) { return false; }
        if ($this->inventory($source)['identity'] !== $entry['inventory']['identity']) {
            throw new ApiException(409, 'document_migration_identity_changed', 'Folder contents changed during the move. Inspect the destination before resuming; no files will be overwritten.');
        }
        return true;
    }

    /** The journal is persisted by the caller before this potentially slow native operation. */
    public function move(array $entry, Folder $destination, string $userId): void {
        if ($this->atDestination($entry, $destination, $userId)) { return; }
        $source = $this->files->folder($entry['folderId'], $userId);
        if ($source->getPath() !== $entry['sourcePath'] || $source->getEtag() !== $entry['etag']
            || $this->inventory($source)['identity'] !== $entry['inventory']['identity']) {
            throw new ApiException(409, 'document_migration_source_changed', 'A source folder changed since preview. Stop this migration and preview the remaining folders again.');
        }
        $this->validate($source, $destination, $entry['targetName']);
        $targetPath = rtrim($destination->getPath(), '/') . '/' . $entry['targetName'];
        $blocked = null;
        // NC35 dispatches this typed event after locking both paths, before the native rename.
        // Its older generic event runs before those locks and cannot safely prevent overwrites.
        $guard = function (BeforeNodeRenamedEvent $event) use ($entry, $destination, $targetPath, &$blocked): void {
            try {
                if ($event->getTarget()->getPath() !== $targetPath) { return; }
                $lockedSource = $event->getSource();
                if (!$lockedSource instanceof Folder || $lockedSource->getId() !== $entry['folderId']) {
                    throw new ApiException(409, 'document_migration_source_changed', 'The source identity changed before the move. Stop and preview again.');
                }
                $lockedDestination = $event->getTarget()->getParent();
                if ($lockedDestination->getId() !== $destination->getId()) {
                    throw new ApiException(409, 'document_migration_destination_changed', 'The destination identity changed before the move. Stop and preview again.');
                }
                $this->validate($lockedSource, $lockedDestination, $entry['targetName']);
            } catch (\Throwable $error) {
                $blocked = $error instanceof ApiException ? $error : new ApiException(409, 'document_migration_unavailable', 'Nextcloud could not verify the locked destination. No folder was overwritten; refresh Files before resuming.');
                // This public exception explicitly aborts the native hook. Other exceptions may be logged and swallowed.
                throw new AbortedEventException($blocked->getMessage(), 0, $blocked);
            }
        };
        $this->events->addListener(BeforeNodeRenamedEvent::class, $guard, PHP_INT_MAX);
        try {
            try { $moved = $source->move($targetPath); }
            catch (\Throwable $error) { throw $blocked ?? $error; }
            if ($blocked !== null) { throw $blocked; }
        } finally { $this->events->removeListener(BeforeNodeRenamedEvent::class, $guard); }
        if ($moved->getId() !== $entry['folderId'] || !$this->atDestination($entry, $destination, $userId)) {
            throw new ApiException(409, 'document_migration_identity_changed', 'Nextcloud did not preserve the expected folder identities. Inspect the saved migration destination before proceeding.');
        }
    }
}
