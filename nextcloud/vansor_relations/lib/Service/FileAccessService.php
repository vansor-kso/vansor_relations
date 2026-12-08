<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Exception\ApiException;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IURLGenerator;
use OCP\Lock\ILockingProvider;
use OCP\Lock\LockedException;

/** Uses the current user's file tree; record permission never grants file access. */
final class FileAccessService {
    public function __construct(private IRootFolder $rootFolder, private IURLGenerator $urlGenerator, private ILockingProvider $locks) {
    }

    public function metadata(int $fileId, string $userId): array {
        if ($fileId < 1) {
            throw new ApiException(422, 'invalid_file_id', 'Choose an existing Nextcloud file.');
        }
        try {
            $nodes = $this->rootFolder->getUserFolder($userId)->getById($fileId);
            foreach ($nodes as $node) {
                if ($node instanceof File && $node->isReadable()) {
                    return ['id' => $node->getId(), 'name' => $node->getName(), 'mimeType' => $node->getMimeType(), 'size' => $node->getSize(), 'url' => $this->urlGenerator->linkToRouteAbsolute('files.view.showFile', ['fileid' => $node->getId()])];
                }
            }
        } catch (NotFoundException | NotPermittedException) {
            // Deliberately do not distinguish a hidden file from a missing file.
        }
        throw new ApiException(404, 'file_unavailable', 'The file is unavailable or Nextcloud does not grant you access.');
    }

    /** Browse only nodes visible through the authenticated user's file tree. */
    public function browse(?int $folderId, string $userId): array {
        $folder = $this->folder($folderId, $userId);
        $items = [];
        foreach ($folder->getDirectoryListing() as $node) {
            if ($node->isReadable()) {
                $items[] = ['id' => $node->getId(), 'name' => $node->getName(), 'type' => $node instanceof Folder ? 'folder' : 'file',
                    'mimeType' => $node->getMimeType(), 'size' => $node->getSize()];
            }
        }
        usort($items, static fn(array $a, array $b): int => ($a['type'] === $b['type'] ? strnatcasecmp($a['name'], $b['name']) : ($a['type'] === 'folder' ? -1 : 1)));
        return ['folder' => ['id' => $folder->getId(), 'name' => $folder->getName(), 'canUpload' => $folder->isCreatable()], 'items' => array_slice($items, 0, 1000), 'total' => count($items)];
    }

    /** Create a new file without overwriting an existing file or changing sharing. */
    public function upload(array $upload, ?int $folderId, string $userId): array {
        $name = $this->validateUpload($upload);
        $folder = $folderId === null ? $this->rootFolder->getUserFolder($userId)->getOrCreateFolder('Relations') : $this->folder($folderId, $userId, true);
        if (!$folder->isCreatable()) {
            throw new ApiException(403, 'folder_read_only', 'Nextcloud does not allow uploads to this folder.');
        }
        // A folder-scoped app mutex makes name selection and creation one operation.
        // Node::lock(EXCLUSIVE) would also block our own child-file write in Nextcloud.
        $lock = 'vansor-files-upload:' . $folder->getId();
        try {
            $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
            try {
                $stream = fopen($upload['tmp_name'], 'rb');
                if ($stream === false) {
                    throw new ApiException(422, 'upload_failed', 'The uploaded file could not be read.');
                }
                try {
                    $file = $folder->newFile($folder->getNonExistingName($name), $stream);
                } finally {
                    if (is_resource($stream)) {
                        fclose($stream);
                    }
                }
            } finally {
                $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
            }
        } catch (LockedException) {
            throw new ApiException(423, 'file_busy', 'This folder is busy. Retry the upload shortly.');
        }
        return $this->metadata($file->getId(), $userId);
    }

    /** Validate before a lazy document workspace creates any folders. */
    public function validateUpload(array $upload): string {
        if (($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK || !is_string($upload['tmp_name'] ?? null) || !is_uploaded_file($upload['tmp_name'])) {
            throw new ApiException(422, 'upload_failed', 'Choose a file within this Nextcloud server’s upload limit.');
        }
        if (($upload['size'] ?? 0) > 25 * 1024 * 1024) {
            throw new ApiException(413, 'file_too_large', 'Relations accepts uploads up to 25 MiB. Larger files can be uploaded in Nextcloud Files and then selected here.');
        }
        $name = trim((string)($upload['name'] ?? ''));
        if ($name === '' || in_array($name, ['.', '..'], true) || mb_strlen($name) > 240 || preg_match('/[\\\\\/\x00-\x1f\x7f]/', $name)) {
            throw new ApiException(422, 'invalid_filename', 'Choose a filename without path separators or control characters.');
        }
        return $name;
    }

    private function folder(?int $id, string $userId, bool $write = false): Folder {
        $root = $this->rootFolder->getUserFolder($userId);
        if ($id === null) {
            return $root;
        }
        foreach ($id > 0 ? $root->getById($id) : [] as $node) {
            if ($node instanceof Folder && $node->isReadable() && (!$write || $node->isCreatable())) {
                return $node;
            }
        }
        if ($write) { throw new ApiException(403, 'folder_read_only', 'Nextcloud does not allow uploads to this folder.'); }
        throw new ApiException(404, 'folder_unavailable', 'The folder is unavailable or Nextcloud does not grant you access.');
    }
}
