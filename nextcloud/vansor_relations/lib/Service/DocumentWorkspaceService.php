<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Exception\ApiException;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IUserSession;
use OCP\IURLGenerator;

/** Connects record requirements to live Nextcloud Files without changing sharing or submitting anything. */
final class DocumentWorkspaceService {
    public const PERMISSIONS_NOTE = 'Documents keep their Nextcloud Files permissions. Connecting a folder does not share it. A restricted record does not make an already-shared folder private. Only save information here that its Files collaborators may read.';

    public function __construct(private WorkspaceService $workspaces, private RecordService $records,
        private DocumentWorkspaceStore $store, private DocumentWorkspaceFiles $files,
        private FileAccessService $uploads, private IUserSession $session, private IURLGenerator $urls) {
    }

    /** Folder settings are shared by the workspace; availability is evaluated for the current viewer. */
    public function settings(): array {
        $context = $this->context(); $settings = $this->store->settings($context['workspaceId']); $sections = [];
        foreach (DocumentChecklist::SECTIONS as $key => $definition) {
            $config = $settings['sections'][$key] ?? null;
            $item = ['key' => $key, 'label' => $definition['label'], 'configured' => $config !== null,
                'folderId' => null, 'subpath' => '', 'root' => null, 'destination' => null, 'destinationExists' => false,
                'recommendedFolderName' => DocumentWorkspaceFiles::SECTION_FOLDERS[$key], 'status' => 'not-configured', 'canWrite' => false];
            if ($config !== null) {
                $item['status'] = 'unavailable';
                try {
                    $root = $this->files->folder((int)$config['folderId'], $context['userId']);
                    $resolved = $this->files->root($config, $context['userId']);
                    $item = array_replace($item, ['folderId' => $config['folderId'], 'subpath' => $config['subpath'],
                        'root' => $this->files->describe($root, $context['userId']), 'status' => 'ready',
                        'destination' => $resolved['complete'] ? $this->files->describe($resolved['folder'], $context['userId']) : null,
                        'destinationExists' => $resolved['complete'],
                        'canWrite' => AccessPolicy::edits($context['role']) && $resolved['folder']->isCreatable()]);
                } catch (ApiException | NotFoundException | NotPermittedException) {
                    $item['reason'] = 'The selected folder is missing or Nextcloud does not grant you access. Ask its owner to check Files permissions.';
                }
            }
            $sections[] = $item;
        }
        return ['revision' => $settings['revision'], 'canConfigure' => AccessPolicy::manages($context['role']),
            'shared' => true, 'sections' => $sections, 'permissionsNote' => self::PERMISSIONS_NOTE];
    }

    /** Configure only an existing root. Relative children remain absent until the first explicit write. */
    public function saveSettings(array $input): array {
        $context = $this->context(); AccessPolicy::requireManage($context['role']);
        $section = $input['section'] ?? '';
        if (!is_string($section) || !isset(DocumentChecklist::SECTIONS[$section])) {
            throw new ApiException(422, 'invalid_document_section', 'Choose Funding, Stakeholders, Products & ideas, or Work.');
        }
        if (!array_key_exists('folderId', $input)) { throw new ApiException(422, 'invalid_folder_id', 'Choose an existing Nextcloud folder.'); }
        $config = null;
        if ($input['folderId'] !== null) {
            if (!is_int($input['folderId']) || $input['folderId'] < 1) { throw new ApiException(422, 'invalid_folder_id', 'Choose an existing Nextcloud folder.'); }
            $this->files->folder($input['folderId'], $context['userId'], true);
            $config = ['folderId' => $input['folderId'], 'subpath' => DocumentWorkspaceFiles::subpath($input['subpath'] ?? '')];
            $this->files->root($config, $context['userId']);
        }
        $this->store->configure($context['workspaceId'], $input['revision'] ?? null, $section, $config);
        return $this->settings();
    }

    /** A guided setup preview only reads Files and never changes roots or creates folders. */
    public function previewSetup(array $input): array {
        $context = $this->context(); AccessPolicy::requireManage($context['role']);
        $parentId = $this->setupParent($input); $settings = $this->store->settings($context['workspaceId']);
        if ($settings['revision'] !== $input['revision']) {
            throw new ApiException(409, 'settings_revision_conflict', 'Document folder settings changed in another session. Reload them before saving.');
        }
        return $this->setupPlan($context, $settings, $parentId);
    }

    /** One explicit action prepares only missing destinations; existing bindings are never replaced. */
    public function prepareSetup(array $input): array {
        $context = $this->context(); AccessPolicy::requireManage($context['role']);
        $parentId = $this->setupParent($input); $prepared = []; $kept = [];
        $this->store->configureMissing($context['workspaceId'], $input['revision'], function (array $settings) use ($context, $parentId, &$prepared, &$kept): array {
            $this->workspaces->invalidate(); $fresh = $this->context(); AccessPolicy::requireManage($fresh['role']);
            if ($fresh['workspaceId'] !== $context['workspaceId'] || $fresh['userId'] !== $context['userId']) {
                throw new ApiException(404, 'workspace_unavailable', 'Your workspace access changed. Reload before preparing document folders.');
            }
            $plan = $this->setupPlan($fresh, $settings, $parentId);
            $kept = array_column(array_filter($plan['sections'], static fn(array $item): bool => $item['action'] === 'keep'), 'key');
            if (array_filter($plan['sections'], static fn(array $item): bool => $item['action'] === 'blocked')) {
                throw new ApiException(409, 'document_setup_unavailable', 'One or more recommended folders cannot be used. Choose another parent folder or connect those sections separately.');
            }
            $roots = [];
            try {
                foreach ($plan['sections'] as $item) {
                    if ($item['action'] === 'keep') { continue; }
                    $verified = $this->files->prepareSectionFolder($parentId, $item['key'], $fresh['userId']);
                    $roots[$item['key']] = ['folderId' => $verified['folder']['id'], 'subpath' => ''];
                    $prepared[] = ['key' => $item['key'], 'action' => $verified['created'] ? 'created' : 'reused', 'folder' => $verified['folder']];
                }
            } catch (\Throwable $error) {
                $message = $error instanceof ApiException ? $error->getMessage() : 'Nextcloud could not finish preparing these folders.';
                throw new ApiException($error instanceof ApiException ? $error->status : 503,
                    $error instanceof ApiException ? $error->errorCode : 'document_setup_incomplete',
                    $message . ' Folder connections were not changed. Some empty folders may already exist; preview again to reuse them.');
            }
            return $roots;
        });
        return $this->settings() + ['setup' => ['prepared' => $prepared, 'kept' => $kept, 'checkedAt' => gmdate(DATE_ATOM)]];
    }

    /** Validate all setup inputs before calling a Files mutation. */
    private function setupParent(array $input): int {
        $revision = $input['revision'] ?? null;
        if (!is_int($revision) || $revision < 0) {
            throw new ApiException($revision === null ? 428 : 422, 'settings_revision_required', 'Reload the document folder settings before saving.');
        }
        if (!is_int($input['folderId'] ?? null) || $input['folderId'] < 1) {
            throw new ApiException(422, 'invalid_folder_id', 'Choose an existing Nextcloud folder.');
        }
        return $input['folderId'];
    }

    /** Check every destination before the first write, including name collisions and create permission. */
    private function setupPlan(array $context, array $settings, int $parentId): array {
        $parent = $this->files->describe($this->files->folder($parentId, $context['userId'], true), $context['userId']);
        $sections = [];
        foreach (DocumentChecklist::SECTIONS as $key => $definition) {
            $name = DocumentWorkspaceFiles::SECTION_FOLDERS[$key];
            $item = ['key' => $key, 'label' => $definition['label'], 'folderName' => $name, 'action' => 'keep', 'path' => null, 'folder' => null];
            if (!isset($settings['sections'][$key])) {
                $item['path'] = rtrim($parent['path'] ?? '', '/') . '/' . $name;
                try {
                    $resolved = $this->files->root(['folderId' => $parentId, 'subpath' => $name], $context['userId']);
                    $item['action'] = $resolved['complete'] ? 'reuse' : 'create';
                    if (!$resolved['folder']->isCreatable()) { throw new ApiException(403, 'folder_read_only', 'Nextcloud does not allow documents to be added here.'); }
                    if ($resolved['complete']) { $item['folder'] = $this->files->describe($resolved['folder'], $context['userId']); }
                } catch (ApiException | NotFoundException | NotPermittedException) {
                    $item['action'] = 'blocked';
                    $item['reason'] = 'This name is occupied by a file, or Nextcloud does not grant the required folder access.';
                }
            }
            $sections[] = $item;
        }
        $pending = array_filter($sections, static fn(array $item): bool => in_array($item['action'], ['create', 'reuse'], true));
        $blocked = array_filter($sections, static fn(array $item): bool => $item['action'] === 'blocked');
        return ['revision' => $settings['revision'], 'parent' => $parent, 'sections' => $sections,
            'canPrepare' => (bool)$pending && !$blocked, 'permissionsNote' => self::PERMISSIONS_NOTE, 'checkedAt' => gmdate(DATE_ATOM)];
    }

    /** Pure read: neither a record view nor an overview may create a folder. */
    public function record(string $id): array {
        $context = $this->context();
        return $this->snapshot($context, $this->records->get($id));
    }

    /** A bounded summary includes only readable records and reports unknown progress honestly. */
    public function summary(string $ids): array {
        $requested = $ids === '' ? [] : array_values(array_unique(explode(',', $ids)));
        if (count($requested) > 50 || strlen($ids) > 2500) { throw new ApiException(422, 'too_many_records', 'Request at most 50 document summaries at a time.'); }
        $context = $this->context(); $readable = $this->records->readable(); $items = [];
        foreach ($requested as $id) {
            if (!isset($readable[$id])) { continue; }
            $state = $this->snapshot($context, $readable[$id]);
            $items[] = array_intersect_key($state, array_flip(['recordId', 'recordRevision', 'section', 'status', 'configured', 'initialized', 'accessible', 'complete', 'progress']));
        }
        return ['items' => $items, 'checkedAt' => gmdate(DATE_ATOM)];
    }

    /** Multipart upload validates the file before lazy folder creation. */
    public function upload(string $id, array $input, array $upload): array {
        return $this->addFile($id, $input, $upload);
    }

    /** Existing documents are copied; their source and permissions remain untouched. */
    public function copy(string $id, array $input): array {
        return $this->addFile($id, $input, null);
    }

    /** Explicit review stores the actual current versions, never a client-provided approval claim. */
    public function review(string $id, array $input): array {
        $context = $this->context(); AccessPolicy::requireEdit($context['role']); $record = $this->records->get($id);
        AccessPolicy::requireRevision($record, $input['revision'] ?? null);
        if (!is_bool($input['reviewed'] ?? null)) { throw new ApiException(422, 'invalid_review', 'Choose whether these current document versions have been reviewed.'); }
        $items = DocumentChecklist::normalize($record['data']['documentChecklist'] ?? []);
        $index = $this->itemIndex($items, $input['itemId'] ?? null); $reviews = [];
        if ($input['reviewed']) {
            if (!isset($input['expectedFiles']) || !is_array($input['expectedFiles']) || !$input['expectedFiles']) {
                throw new ApiException(428, 'document_versions_required', 'Refresh the document list and confirm the versions you reviewed.');
            }
            $expected = DocumentChecklist::normalize([array_replace($items[$index], ['reviewedFiles' => $input['expectedFiles']])])[0]['reviewedFiles'];
            $state = $this->snapshot($context, $record); $row = $state['progress']['rows'][$index];
            if ($row['present'] !== true || count($row['files']) > DocumentChecklist::FILE_LIMIT) {
                throw new ApiException(409, 'documents_not_ready', 'All files for this requirement must be present and readable before you review it.');
            }
            foreach ($row['files'] as $file) {
                if (!is_string($file['etag'] ?? null) || $file['etag'] === '') { throw new ApiException(409, 'document_version_unknown', 'Nextcloud could not verify this file version. Refresh before reviewing.'); }
                $reviews[] = ['id' => $file['id'], 'etag' => $file['etag']];
            }
            $expectedVersions = array_column($expected, 'etag', 'id'); $currentVersions = array_column($reviews, 'etag', 'id');
            ksort($expectedVersions); ksort($currentVersions);
            if ($expectedVersions !== $currentVersions) {
                throw new ApiException(409, 'document_versions_changed', 'These documents changed after you opened the list. Refresh, inspect the current versions and review again.');
            }
        }
        $items[$index]['reviewedFiles'] = $reviews;
        $updated = $this->saveChecklist($record, $items);
        return ['record' => $updated, 'workspace' => $this->snapshot($context, $updated)];
    }

    /** Machine-readable manifest is a live read, not an instruction to create folders or submit work. */
    public function manifest(string $id): array {
        $context = $this->context(); $record = $this->records->get($id);
        return $this->manifestPayload($record, $this->snapshot($context, $record));
    }

    /** Save a new snapshot without overwriting documents or a human's edited previous snapshot. */
    public function brief(string $id, array $input): array {
        $context = $this->context(); AccessPolicy::requireEdit($context['role']); $record = $this->records->get($id);
        AccessPolicy::requireRevision($record, $input['revision'] ?? null);
        return $this->store->locked('record:' . $context['workspaceId'] . ':' . $id, function () use ($context, $record): array {
            $fresh = $this->records->fresh($record['id']);
            AccessPolicy::requireRevision($fresh, $record['revision']);
            $context = $this->context(); AccessPolicy::requireEdit($context['role']); $record = $fresh;
            $binding = $this->files->initialize($context, $record);
            $folder = $this->files->folder((int)$binding['folderId'], $context['userId'], true);
            $state = $this->snapshot($context, $record); $manifest = $this->manifestPayload($record, $state);
            $jsonFlags = JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR;
            $text = '# ' . str_replace(["\r", "\n"], ' ', $record['name']) . "\n\n"
                . 'Saved at: ' . $state['checkedAt'] . "\n\nSaved record revision: " . $record['revision'] . "\n\n" . self::PERMISSIONS_NOTE . "\n\n"
                . "This is a dated snapshot. Current files and checklist progress are available in Relations.\n\n"
                . "## Record information\n\n```json\n" . json_encode($record, $jsonFlags) . "\n```\n";
            $contents = ['RECORD_INFO.md' => $text, 'RELATIONS_RECORD.json' => json_encode($manifest, $jsonFlags) . "\n",
                'CHECKLIST.json' => json_encode(['schemaVersion' => 1, 'recordId' => $record['id'], 'recordRevision' => $record['revision'],
                    'checkedAt' => $state['checkedAt'], 'documentChecklist' => $state['checklist'], 'progress' => $state['progress']], $jsonFlags) . "\n"];
            $saved = [];
            foreach ($contents as $name => $content) { $saved[] = $this->files->describe($this->files->createFile($folder, $name, $content), $context['userId']); }
            return ['workspace' => $this->snapshot($context, $record), 'files' => $saved];
        });
    }

    private function addFile(string $id, array $input, ?array $upload): array {
        $context = $this->context(); AccessPolicy::requireEdit($context['role']); $record = $this->records->get($id);
        $category = $input['category'] ?? '';
        if (!is_string($category) || !isset(DocumentChecklist::CATEGORIES[$category])) { throw new ApiException(422, 'invalid_document_category', 'Choose supporting, background or proposal documents.'); }
        $items = DocumentChecklist::normalize($record['data']['documentChecklist'] ?? []); $index = null;
        if (isset($input['checklistItemId']) && $input['checklistItemId'] !== '') {
            AccessPolicy::requireRevision($record, $input['revision'] ?? null);
            $index = $this->itemIndex($items, $input['checklistItemId']);
            if ($items[$index]['category'] !== $category || count($items[$index]['fileIds']) >= DocumentChecklist::FILE_LIMIT) {
                throw new ApiException(422, 'checklist_file_mismatch', 'Choose this requirement’s category and no more than 20 files per requirement.');
            }
        }
        $source = null;
        if ($upload !== null) { $this->uploads->validateUpload($upload); }
        else {
            if (!is_int($input['fileId'] ?? null) || $input['fileId'] < 1) { throw new ApiException(422, 'invalid_file_id', 'Choose an existing Nextcloud file to copy.'); }
            $source = $this->files->file($input['fileId'], $context['userId']);
        }
        return $this->store->locked('record:' . $context['workspaceId'] . ':' . $id, function () use ($context, $record, $category, $upload, $source, $items, $index): array {
            $fresh = $this->records->fresh($record['id']);
            if ($index !== null) { AccessPolicy::requireRevision($fresh, $record['revision']); }
            $context = $this->context(); AccessPolicy::requireEdit($context['role']); $record = $fresh;
            $binding = $this->files->initialize($context, $record);
            $folder = $this->files->category($binding, $category, $context['userId'], true);
            if ($upload !== null) {
                $uploaded = $this->uploads->upload($upload, $folder->getId(), $context['userId']);
                $node = $this->files->file($uploaded['id'], $context['userId']);
            } else { $node = $this->files->copy($source, $folder); }
            $file = $this->files->describe($node, $context['userId']) + ['category' => $category];
            $result = ['file' => $file]; $latest = $record;
            if ($index !== null) {
                $items[$index]['fileIds'][] = $file['id']; $items[$index]['reviewedFiles'] = [];
                try { $latest = $this->saveChecklist($record, $items); $result['record'] = $latest; }
                catch (ApiException $error) {
                    if ($error->status !== 409) { throw $error; }
                    $result['warning'] = 'The file was saved, but the record changed in another session. Refresh and attach this file to its requirement again.';
                    $latest = $this->records->fresh($record['id']);
                }
            }
            $result['workspace'] = $this->snapshot($context, $latest);
            return $result;
        });
    }

    private function snapshot(array $context, array $record): array {
        $binding = $this->store->binding($context['workspaceId'], $record['id']);
        $section = $binding['section'] ?? DocumentChecklist::section($record['kind']);
        $config = $this->store->settings($context['workspaceId'])['sections'][$section] ?? null;
        $state = ['recordId' => $record['id'], 'recordRevision' => $record['revision'], 'section' => $section,
            'configured' => $binding !== null || $config !== null, 'initialized' => $binding !== null,
            'status' => 'not-configured', 'accessible' => false, 'complete' => false, 'canWrite' => false,
            'folder' => null, 'categories' => [], 'files' => [], 'checklist' => DocumentChecklist::normalize($record['data']['documentChecklist'] ?? []),
            'permissionsNote' => self::PERMISSIONS_NOTE, 'checkedAt' => gmdate(DATE_ATOM)];
        foreach (DocumentChecklist::CATEGORIES as $key => $definition) {
            $state['categories'][] = ['key' => $key, 'label' => $definition['label'], 'directory' => $definition['folderName'],
                'folder' => null, 'files' => [], 'available' => false, 'canUpload' => false, 'truncated' => false];
        }
        try {
            if ($binding !== null) {
                $state['status'] = 'unavailable';
                $folder = $this->files->folder((int)$binding['folderId'], $context['userId']);
                $state = array_replace($state, $this->files->listing($binding, $context['userId']));
                $state['folder'] = $this->files->describe($folder, $context['userId']);
                $state['accessible'] = true; $state['status'] = 'ready';
                $state['canWrite'] = AccessPolicy::edits($context['role']) && (bool)array_filter($state['categories'], static fn(array $item): bool => $item['canUpload']);
            } elseif ($config !== null) {
                $state['status'] = 'unavailable'; $resolved = $this->files->root($config, $context['userId']);
                $state['status'] = 'pending'; $state['accessible'] = true; $state['complete'] = true;
                $state['canWrite'] = AccessPolicy::edits($context['role']) && $resolved['folder']->isCreatable();
                foreach ($state['categories'] as &$item) { $item['canUpload'] = $state['canWrite']; }
                unset($item);
            }
        } catch (ApiException | NotFoundException | NotPermittedException) {
            $state['status'] = 'unavailable'; $state['accessible'] = false; $state['complete'] = false;
        }
        $state['progress'] = DocumentChecklist::evaluate($state['checklist'], $state['files'], $state['accessible'], $state['complete']);
        return $state;
    }

    private function manifestPayload(array $record, array $state): array {
        $base = $this->urls->linkToRoute('vansor_relations.documentWorkspace.record', ['id' => $record['id']]);
        return ['schemaVersion' => 1, 'apiBase' => dirname($this->urls->linkToRoute('vansor_relations.api.listRecords')),
            'workspaceHeader' => ['X-Vansor-Workspace' => $record['workspaceId']]] + array_intersect_key($state, array_flip(['recordId', 'recordRevision', 'section', 'status', 'configured', 'initialized', 'accessible', 'complete']))
            + ['record' => $record, 'workspace' => array_intersect_key($state, array_flip(['folder', 'categories', 'files', 'checklist', 'progress', 'permissionsNote', 'checkedAt'])),
                'endpoints' => ['manifest' => ['method' => 'GET', 'path' => $base . '/manifest'],
                    'upload' => ['method' => 'POST', 'path' => $base . '/upload', 'encoding' => 'multipart/form-data', 'fields' => ['file', 'category'], 'maxBytes' => 25 * 1024 * 1024],
                    'copy' => ['method' => 'POST', 'path' => $base . '/copy', 'fields' => ['fileId', 'category']],
                    'updateChecklist' => ['method' => 'PUT', 'path' => $this->urls->linkToRoute('vansor_relations.api.updateRecord', ['id' => $record['id']]),
                        'fields' => ['revision', 'kind', 'name', 'roles', 'status', 'priority', 'ownerId', 'visibility', 'allowedUserIds', 'tags', 'data']],
                    'review' => ['method' => 'POST', 'path' => $base . '/review', 'fields' => ['revision', 'itemId', 'reviewed', 'expectedFiles']],
                    'saveInformation' => ['method' => 'POST', 'path' => $base . '/brief', 'fields' => ['revision']]],
                'guidance' => ['Authenticate as a workspace member using Nextcloud. File permissions are checked separately.',
                    'Read the latest record revision before changing metadata. PUT the complete record and merge data.documentChecklist into its existing data; preserve unrelated fields.',
                    'Use exact filenames or file IDs from this manifest. Presence is not human approval.',
                    'Review is explicit and applies only to current file versions. Nothing is submitted automatically.']];
    }

    private function itemIndex(array $items, mixed $id): int {
        foreach ($items as $index => $item) { if ($item['id'] === $id) { return $index; } }
        throw new ApiException(422, 'checklist_item_unavailable', 'Choose a current document requirement.');
    }

    private function saveChecklist(array $record, array $items): array {
        return $this->records->update($record['id'], array_replace($record,
            ['data' => array_replace($record['data'], ['documentChecklist' => $items])]))['record'];
    }

    private function context(): array {
        $context = $this->workspaces->context();
        if ($this->session->getUser()?->getUID() !== $context['userId']) { throw new ApiException(401, 'authentication_required', 'Sign in to Nextcloud to use this workspace.'); }
        return $context;
    }
}
