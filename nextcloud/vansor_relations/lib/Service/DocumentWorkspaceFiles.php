<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Exception\ApiException;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\Node;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IURLGenerator;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

/** All resolution uses the authenticated user's Files tree and public Nextcloud APIs. */
final class DocumentWorkspaceFiles {
    public const LIST_LIMIT = 500;
    public const SECTION_FOLDERS = ['funding' => 'Funding', 'stakeholders' => 'Stakeholders', 'products' => 'Products and Ideas', 'work' => 'Work'];

    public function __construct(private IRootFolder $rootFolder, private IURLGenerator $urls,
        private ILockingProvider $locks, private DocumentWorkspaceStore $store) {
    }

    /** A root may be an existing shared folder; configuring it never grants Files permissions. */
    public function folder(int $id, string $userId, bool $write = false): Folder {
        $readable = null;
        try {
            foreach ($id > 0 ? $this->rootFolder->getUserFolder($userId)->getById($id) : [] as $node) {
                if ($node instanceof Folder && $node->isReadable()) {
                    if ($node->isCreatable()) { return $node; }
                    $readable ??= $node;
                }
            }
        } catch (NotFoundException | NotPermittedException) {
            // Deliberately do not distinguish missing nodes from hidden nodes.
        }
        if (!$write && $readable !== null) { return $readable; }
        throw new ApiException($write ? 403 : 404, 'document_folder_unavailable', 'The document folder is unavailable or Nextcloud does not grant the required access.');
    }

    public function file(int $id, string $userId): File {
        try {
            foreach ($id > 0 ? $this->rootFolder->getUserFolder($userId)->getById($id) : [] as $node) {
                if ($node instanceof File && $node->isReadable()) { return $node; }
            }
        } catch (NotFoundException | NotPermittedException) {
        }
        throw new ApiException(404, 'file_unavailable', 'The file is unavailable or Nextcloud does not grant you access.');
    }

    public function describe(Node $node, string $userId): array {
        $result = ['id' => $node->getId(), 'name' => $node->getName(),
            'url' => $this->urls->linkToRouteAbsolute('files.view.showFile', ['fileid' => $node->getId()])];
        if ($node instanceof Folder) {
            $result['path'] = $this->rootFolder->getUserFolder($userId)->getRelativePath($node->getPath());
            $result['canUpload'] = $node->isCreatable();
        } else {
            $result += ['mimeType' => $node->getMimeType(), 'size' => $node->getSize(), 'etag' => $node->getEtag()];
        }
        return $result;
    }

    /** Relative paths are deliberately plain; no traversal, hidden separators or absolute paths. */
    public static function subpath(mixed $value): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > 500
            || preg_match('~[\\\\\x00-\x1f\x7f]~u', $value)) {
            throw new ApiException(422, 'invalid_document_subpath', 'Use a relative folder path without backslashes or control characters.');
        }
        if ($value === '') { return ''; }
        $parts = explode('/', $value);
        if (count($parts) > 12) { throw new ApiException(422, 'invalid_document_subpath', 'Choose a path with at most 12 folder levels.'); }
        foreach ($parts as $part) {
            if ($part === '' || $part !== trim($part) || in_array($part, ['.', '..'], true) || mb_strlen($part) > 180) {
                throw new ApiException(422, 'invalid_document_subpath', 'Use named relative folders, for example Document/Funding.');
            }
        }
        return $value;
    }

    /** Read mode reports the deepest existing parent and never calls newFolder. */
    public function root(array $config, string $userId, bool $create = false): array {
        $folder = $this->folder((int)$config['folderId'], $userId);
        $complete = true;
        foreach ($config['subpath'] === '' ? [] : explode('/', $config['subpath']) as $part) {
            if (!$folder->nodeExists($part)) {
                $complete = false;
                if (!$create) { break; }
                $folder = $this->createFolder($folder, $part, true);
                continue;
            }
            $next = $folder->get($part);
            if (!$next instanceof Folder || !$next->isReadable()) {
                throw new ApiException(404, 'document_folder_unavailable', 'A configured document folder is unavailable. Check it in Nextcloud Files.');
            }
            $folder = $next;
        }
        return ['folder' => $folder, 'complete' => $complete];
    }

    /** Prepare one fixed section folder, then resolve its actual ID again before reporting success. */
    public function prepareSectionFolder(int $parentId, string $section, string $userId): array {
        $parent = $this->folder($parentId, $userId, true);
        $name = self::SECTION_FOLDERS[$section]; $created = false;
        $folder = $this->inFolder($parent, function () use ($parent, $name, &$created): Folder {
            if ($parent->nodeExists($name)) { return $this->usableSectionFolder($parent->get($name)); }
            try { $folder = $parent->newFolder($name); $created = true; return $folder; }
            catch (\Throwable $error) {
                // Another Files client may have created the exact folder while this request was running.
                if ($parent->nodeExists($name)) { return $this->usableSectionFolder($parent->get($name)); }
                throw $error;
            }
        });
        $resolved = $this->root(['folderId' => $parentId, 'subpath' => $name], $userId);
        if (!$resolved['complete'] || $resolved['folder']->getId() !== $folder->getId()) {
            throw new ApiException(409, 'document_setup_changed', 'A section folder changed during setup. Preview the folders again before retrying.');
        }
        $verified = $this->usableSectionFolder($resolved['folder']);
        return ['folder' => $this->describe($verified, $userId), 'created' => $created];
    }

    /** A same-name file or unreadable/read-only folder must never be replaced or silently bypassed. */
    private function usableSectionFolder(Node $node): Folder {
        if (!$node instanceof Folder) {
            throw new ApiException(409, 'document_path_occupied', 'A file already uses a recommended folder name. Choose another parent or connect the section separately.');
        }
        if (!$node->isReadable() || !$node->isCreatable()) {
            throw new ApiException(403, 'document_folder_unavailable', 'Nextcloud does not allow documents to be added to this section folder.');
        }
        return $node;
    }

    /** Never adopt an unrelated same-name record folder. Bind every newly created folder immediately. */
    public function initialize(array $context, array $record): array {
        return $this->store->locked('settings:' . $context['workspaceId'], fn(): array => $this->initializeBinding($context, $record));
    }

    /** The caller holds its record lock; the settings lock also excludes migration planning/execution. */
    private function initializeBinding(array $context, array $record): array {
        $workspaceId = $context['workspaceId']; $recordId = $record['id']; $userId = $context['userId'];
        $this->store->requireNoMigration($workspaceId);
        $binding = $this->store->binding($workspaceId, $recordId);
        if ($binding === null) {
            $section = DocumentChecklist::section($record['kind']);
            $config = $this->store->settings($workspaceId)['sections'][$section] ?? null;
            if ($config === null) { throw new ApiException(409, 'document_root_required', 'A workspace manager must choose a document folder for this section first.'); }
            $parent = $this->root($config, $userId, true)['folder'];
            $name = preg_replace('~[\\\\/\x00-\x1f\x7f]~u', '-', $record['name']) ?? '';
            $name = trim(mb_substr($name, 0, 160), " .\t\n\r\0\x0B");
            if ($name === '') { $name = 'Record ' . substr($recordId, 0, 8); }
            $folder = $this->createFolder($parent, $name);
            $binding = ['folderId' => $folder->getId(), 'rootFolderId' => $config['folderId'], 'section' => $section,
                'categories' => [], 'createdAt' => gmdate(DATE_ATOM)];
            $this->store->saveBinding($workspaceId, $recordId, $binding);
        } else { $folder = $this->folder((int)$binding['folderId'], $userId); }
        foreach (DocumentChecklist::CATEGORIES as $key => $category) {
            if (isset($binding['categories'][$key])) { continue; }
            $child = $this->createFolder($folder, $category['folderName']);
            $binding['categories'][$key] = $child->getId();
            $this->store->saveBinding($workspaceId, $recordId, $binding);
        }
        return $binding;
    }

    /** Bound category folders must remain children of this record's folder. Renames are safe. */
    public function category(array $binding, string $key, string $userId, bool $write = false): Folder {
        $id = (int)($binding['categories'][$key] ?? 0); $readable = null;
        try {
            foreach ($id > 0 ? $this->rootFolder->getUserFolder($userId)->getById($id) : [] as $node) {
                if ($node instanceof Folder && $node->isReadable() && $node->getParent()->getId() === (int)$binding['folderId']) {
                    if ($node->isCreatable()) { return $node; }
                    $readable ??= $node;
                }
            }
        } catch (NotFoundException | NotPermittedException) {
        }
        if (!$write && $readable !== null) { return $readable; }
        throw new ApiException($write ? 403 : 404, 'document_category_unavailable', 'The document category is unavailable, moved outside its record folder, or Nextcloud does not grant the required access.');
    }

    /** One direct listing per category; unknown or truncated results never establish readiness. */
    public function listing(array $binding, string $userId): array {
        $categories = []; $files = []; $complete = true;
        foreach (DocumentChecklist::CATEGORIES as $key => $definition) {
            $item = ['key' => $key, 'label' => $definition['label'], 'directory' => $definition['folderName'],
                'folder' => null, 'files' => [], 'available' => false, 'canUpload' => false, 'truncated' => false];
            try {
                $folder = $this->category($binding, $key, $userId);
                $item['folder'] = $this->describe($folder, $userId);
                $item['canUpload'] = $folder->isCreatable(); $item['available'] = true;
                $nodes = $folder->getDirectoryListing();
                $item['truncated'] = count($nodes) > self::LIST_LIMIT;
                foreach (array_slice($nodes, 0, self::LIST_LIMIT) as $node) {
                    if (!$node->isReadable()) { $complete = false; continue; }
                    if ($node instanceof File) { $item['files'][] = $this->describe($node, $userId) + ['category' => $key]; }
                }
                usort($item['files'], static fn(array $a, array $b): int => strnatcasecmp($a['name'], $b['name']));
                if ($item['truncated']) { $complete = false; }
                array_push($files, ...$item['files']);
            } catch (ApiException | NotFoundException | NotPermittedException) { $complete = false; }
            $categories[] = $item;
        }
        return ['categories' => $categories, 'files' => $files, 'complete' => $complete];
    }

    /** Copy and export use the same folder mutex as FileAccessService uploads. */
    public function createFile(Folder $folder, string $name, mixed $contents): File {
        return $this->inFolder($folder, fn(): File => $folder->newFile($folder->getNonExistingName($name), $contents));
    }

    public function copy(File $source, Folder $folder): File {
        return $this->inFolder($folder, fn(): File => $source->copy($folder->getPath() . '/' . $folder->getNonExistingName($source->getName())));
    }

    private function createFolder(Folder $parent, string $name, bool $configuredPath = false): Folder {
        return $this->inFolder($parent, function () use ($parent, $name, $configuredPath): Folder {
            if ($configuredPath && $parent->nodeExists($name)) {
                $existing = $parent->get($name);
                if ($existing instanceof Folder && $existing->isReadable()) { return $existing; }
                throw new ApiException(409, 'document_path_occupied', 'The configured folder path is occupied by a file. Choose another path.');
            }
            return $parent->newFolder($parent->getNonExistingName($name));
        });
    }

    private function inFolder(Folder $folder, callable $operation): mixed {
        if (!$folder->isCreatable()) { throw new ApiException(403, 'folder_read_only', 'Nextcloud does not allow changes in this folder.'); }
        $key = 'vansor-files-upload:' . $folder->getId();
        try {
            $this->locks->acquireLock($key, ILockingProvider::LOCK_EXCLUSIVE);
            try { return $operation(); }
            finally { $this->locks->releaseLock($key, ILockingProvider::LOCK_EXCLUSIVE); }
        } catch (LockedException) { throw new ApiException(423, 'file_busy', 'This folder is busy. Retry shortly.'); }
    }
}
