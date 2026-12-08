<?php
declare(strict_types=1);

/** Real Files and app-state fixtures; only the uniquely named fixture tree is removed afterwards. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\DocumentChecklist;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\DocumentWorkspaceFiles;
use OCA\VansorRelations\Service\DocumentWorkspaceService;
use OCA\VansorRelations\Service\DocumentWorkspaceStore;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\Files\IRootFolder;
use OCP\IAppConfig;
use OCP\IDBConnection;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Lock\ILockingProvider;
use OCP\Server;

$db = Server::get(IDBConnection::class); $repo = new Repository($db);
Server::get(\OCP\App\IAppManager::class)->loadApp('vansor_relations');
$session = Server::get(IUserSession::class); $previousUser = $session->getUser();
$users = Server::get(IUserManager::class); $admin = $users->get('admin'); $other = $users->get('vansor-review') ?? $users->get('editor');
check($admin !== null && $other !== null, 'Use a disposable Nextcloud runtime with admin and vansor-review or editor fixture users.');
$otherId = $other->getUID();
$config = Server::get(IAppConfig::class); $locks = Server::get(ILockingProvider::class); $root = Server::get(IRootFolder::class);
$store = new DocumentWorkspaceStore($config, $locks);
$fileHelper = new DocumentWorkspaceFiles($root, Server::get(IURLGenerator::class), $locks, $store);
$checks = []; $suffix = bin2hex(random_bytes(6)); $fixture = null; $workspaceId = ''; $recordIds = [];
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; };
$session->setUser($admin); $db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Document workspace fixture ' . $suffix, 'admin', []);
    $repo->setMember($workspaceId, $otherId, 'editor');
    // Clone only the request's headers to select this isolated workspace after RecordService refreshes its context.
    $request = clone Server::get(IRequest::class);
    $property = new ReflectionProperty($request, 'items'); $requestItems = $property->getValue($request);
    $requestItems['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $property->setValue($request, $requestItems);
    $make = static function () use ($repo, $request, $store, $fileHelper, $session): array {
        $workspaces = clone Server::get(WorkspaceService::class);
        (new ReflectionProperty($workspaces, 'request'))->setValue($workspaces, $request); $workspaces->invalidate();
        $records = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
        return [new DocumentWorkspaceService($workspaces, $records, $store, $fileHelper,
            Server::get(FileAccessService::class), $session, Server::get(IURLGenerator::class)), $records];
    };
    $makeRecord = static function (string $name, array $data = [], string $visibility = 'workspace', string $kind = 'funding') use ($repo, $workspaceId, &$recordIds): string {
        $id = Ids::uuid(); $recordIds[] = $id;
        $repo->insertRecord(record(['id' => $id, 'workspaceId' => $workspaceId, 'kind' => $kind, 'name' => $name,
            'ownerId' => 'admin', 'ownerName' => 'Administrator', 'visibility' => $visibility, 'revision' => 1, 'data' => $data]));
        return $id;
    };
    $fixture = $root->getUserFolder('admin')->newFolder('Relations-document-fixture-' . $suffix);
    $source = $fixture->newFile('proposal.txt', 'Fictional proposal version one.');
    $checklist = [['id' => 'proposal', 'label' => 'Final proposal', 'category' => 'proposal', 'required' => true,
        'expectedFileName' => 'proposal.txt', 'notes' => 'Fictional test requirement only.']];
    $id = $makeRecord('Example', ['documentChecklist' => $checklist, 'description' => 'Unrelated information must survive checklist updates.']);
    [$service] = $make();
    $state = $service->record($id);
    check($state['status'] === 'not-configured' && $state['progress']['percentPresent'] === null && count($fixture->getDirectoryListing()) === 1, 'Unconfigured reads created folders or invented progress.');
    $settings = $service->saveSettings(['revision' => 0, 'section' => 'funding', 'folderId' => $fixture->getId(), 'subpath' => 'Document/Funding']);
    check($settings['revision'] === 1 && !$fixture->nodeExists('Document'), 'Configuring a relative root created its path.');
    $state = $service->record($id); $service->summary($id); $service->manifest($id);
    check($state['status'] === 'pending' && $state['complete'] && $state['progress']['percentPresent'] === 0 && !$fixture->nodeExists('Document'), 'GET record/summary/manifest created folders.');
    $passed('Settings and all GET endpoints leave absent document paths and record folders absent');

    rejects(fn() => $service->saveSettings(['revision' => 0, 'section' => 'funding', 'folderId' => $fixture->getId(), 'subpath' => 'Wrong']), 409, 'settings_revision_conflict');
    foreach (['../Private', '/absolute', 'Document//Funding', 'Document\\Funding', 'Document/..'] as $bad) {
        rejects(fn() => $service->saveSettings(['revision' => 1, 'section' => 'funding', 'folderId' => $fixture->getId(), 'subpath' => $bad]), 422, 'invalid_document_subpath');
    }
    rejects(fn() => $service->upload($id, ['category' => 'proposal'], ['error' => UPLOAD_ERR_NO_FILE]), 422, 'upload_failed');
    rejects(fn() => $service->copy($id, ['fileId' => $source->getId(), 'category' => 'proposal', 'checklistItemId' => 'proposal', 'revision' => 999]), 409, 'revision_conflict');
    check(!$fixture->nodeExists('Document'), 'Invalid upload, stale metadata or invalid settings caused lazy folder creation.');
    $passed('Settings CAS, path validation, upload preflight and stale checklist revisions reject before filesystem writes');

    $copied = $service->copy($id, ['fileId' => $source->getId(), 'category' => 'proposal', 'checklistItemId' => 'proposal', 'revision' => 1]);
    $state = $copied['workspace']; $binding = $store->binding($workspaceId, $id);
    check($state['initialized'] && $state['status'] === 'ready' && $state['folder']['name'] === 'Example', 'First valid copy did not initialize the item folder.');
    foreach (DocumentChecklist::CATEGORIES as $key => $category) {
        check($fileHelper->category($binding, $key, 'admin')->getName() === $category['folderName'], 'A standard category folder is missing.');
    }
    check($source->getContent() === 'Fictional proposal version one.' && $copied['file']['id'] !== $source->getId(), 'Copy moved or changed its source.');
    check($state['progress']['presentRequired'] === 1 && !$state['progress']['readyToSubmit'] && $copied['record']['revision'] === 2, 'Presence was incorrectly treated as review or checklist link was not saved.');
    check($copied['record']['data']['description'] === 'Unrelated information must survive checklist updates.', 'Checklist update discarded unrelated record information.');
    $passed('First copy creates the item and three categories, preserves its source and saves revisioned file links');

    [$service] = $make();
    $again = $service->copy($id, ['fileId' => $source->getId(), 'category' => 'proposal']);
    check($again['file']['name'] !== 'proposal.txt' && $again['file']['id'] !== $copied['file']['id'], 'A same-name copy overwrote an existing file.');
    $siblingId = $makeRecord('Example'); [$service] = $make();
    $sibling = $service->copy($siblingId, ['fileId' => $source->getId(), 'category' => 'background']);
    check($sibling['workspace']['folder']['id'] !== $state['folder']['id'] && $sibling['workspace']['folder']['name'] !== 'Example', 'A different record silently adopted a same-name folder.');
    $passed('Duplicate filenames and same-name records receive separate non-overwriting Files objects');

    [$service] = $make(); $expectedVersions = [['id' => $copied['file']['id'], 'etag' => $copied['file']['etag']]];
    $review = $service->review($id, ['revision' => 2, 'itemId' => 'proposal', 'reviewed' => true, 'expectedFiles' => $expectedVersions]);
    check($review['workspace']['progress']['readyToSubmit'] && $review['record']['revision'] === 3, 'Explicit review did not capture current ETags.');
    $changed = $fileHelper->file($copied['file']['id'], 'admin'); $changed->putContent('Fictional proposal version two: externally edited in Files.');
    // The local storage ETag may reuse its one-second timestamp in one PHP request; model a later Files edit deterministically.
    $changed->touch($changed->getMTime() + 2);
    [$service] = $make(); $afterEdit = $service->record($id);
    check($afterEdit['progress']['presentRequired'] === 1 && $afterEdit['progress']['reviewedRequired'] === 0 && !$afterEdit['progress']['readyToSubmit'], 'An external file change retained stale review approval: ' . json_encode([$expectedVersions, $afterEdit['files'], $changed->getEtag()]));
    rejects(fn() => $service->review($id, ['revision' => 3, 'itemId' => 'proposal', 'reviewed' => true, 'expectedFiles' => $expectedVersions]), 409, 'document_versions_changed');
    $passed('External Files edits invalidate reviews and reject approval of a version the reviewer did not inspect');

    $folder = $fileHelper->folder($state['folder']['id'], 'admin');
    $folder->move($fixture->getPath() . '/Renamed and moved Example');
    [$service] = $make(); $moved = $service->record($id);
    check($moved['folder']['id'] === $state['folder']['id'] && $moved['folder']['name'] === 'Renamed and moved Example' && $moved['progress']['presentRequired'] === 1, 'Stable folder binding broke after a Files rename/move.');
    $service->saveSettings(['revision' => 1, 'section' => 'funding', 'folderId' => $fixture->getId(), 'subpath' => 'New/Funding']);
    check(!$fixture->nodeExists('New') && $service->record($id)['folder']['id'] === $state['folder']['id'], 'Changing the section root moved an existing binding or eagerly created a path.');
    $briefId = $makeRecord('Example Programme'); [$service] = $make();
    $brief = $service->brief($briefId, ['revision' => 1]);
    check(count($brief['files']) === 3 && str_contains($brief['workspace']['folder']['path'], '/New/Funding/Example Programme'), 'Explicit record information did not initialize the new configured location.');
    $manifestFile = $fileHelper->file($brief['files'][1]['id'], 'admin'); $exported = json_decode($manifestFile->getContent(), true, 512, JSON_THROW_ON_ERROR);
    check($exported['schemaVersion'] === 1 && str_contains($exported['apiBase'], '/apps/vansor_relations/api/v1')
        && str_contains($exported['endpoints']['upload']['path'], '/apps/vansor_relations/api/v1/'), 'Agent manifest does not point to real native API routes: ' . json_encode([$exported['apiBase'], $exported['endpoints']['upload']['path']]));
    [$service] = $make(); $briefAgain = $service->brief($briefId, ['revision' => 1]);
    check($briefAgain['files'][0]['name'] !== $brief['files'][0]['name'], 'Saving record information overwrote a previous editable snapshot.');
    $passed('Stable IDs survive folder moves; new roots affect future folders; explicit record snapshots are machine-readable and non-overwriting');

    $privateId = $makeRecord('Restricted fixture', [], 'restricted'); $session->setUser($other); [$otherService] = $make();
    $hidden = $otherService->record($id);
    check($hidden['status'] === 'unavailable' && !$hidden['accessible'] && $hidden['folder'] === null && $hidden['files'] === []
        && $hidden['progress']['percentPresent'] === null && !$hidden['progress']['readyToSubmit'], 'A workspace editor without Files access saw private paths or false progress.');
    $otherSettings = $otherService->settings(); $fundingSetting = array_values(array_filter($otherSettings['sections'], static fn(array $item): bool => $item['key'] === 'funding'))[0];
    check($fundingSetting['root'] === null && $fundingSetting['subpath'] === '', 'An inaccessible selected root leaked its private folder path.');
    rejects(fn() => $otherService->record($privateId), 404, 'record_unavailable');
    rejects(fn() => $otherService->saveSettings(['revision' => 2, 'section' => 'funding', 'folderId' => null]), 403, 'manager_required');
    rejects(fn() => $otherService->copy($id, ['fileId' => $source->getId(), 'category' => 'proposal']), 404, 'file_unavailable');
    $summary = $otherService->summary($id . ',' . $privateId);
    check(count($summary['items']) === 1 && $summary['items'][0]['recordId'] === $id && !$summary['items'][0]['complete'], 'Summary disclosed a restricted record or falsely completed hidden Files work.');
    $passed('Workspace record rights never grant Files access; private paths stay hidden and restricted records are omitted');

    $repo->setMember($workspaceId, $otherId, 'viewer'); [$viewerService] = $make();
    rejects(fn() => $viewerService->brief($id, ['revision' => 3]), 403, 'read_only');
    rejects(fn() => $viewerService->review($id, ['revision' => 3, 'itemId' => 'proposal', 'reviewed' => false]), 403, 'read_only');
    $session->setUser($admin); [$service] = $make();
    $proposalFolder = $fileHelper->category($binding, 'proposal', 'admin'); $proposalFolder->delete();
    $missing = $service->record($id);
    check(!$missing['complete'] && $missing['progress']['percentPresent'] === null && !$missing['progress']['readyToSubmit'], 'A removed category was recreated or treated as complete.');
    rejects(fn() => $service->copy($id, ['fileId' => $source->getId(), 'category' => 'proposal']), 403, 'document_category_unavailable');
    check(!$fileHelper->folder($binding['folderId'], 'admin')->nodeExists('PROPOSAL_AND_APPENDIX'), 'A missing bound folder was silently recreated.');
    rejects(fn() => $service->summary(implode(',', array_map(static fn(int $i): string => 'record-' . $i, range(1, 51)))), 422, 'too_many_records');
    $passed('Viewers cannot mutate, removed bound folders fail closed, and summary reads are bounded');
} finally {
    $session->setUser($admin);
    if ($fixture !== null) { $fixture->delete(); }
    if ($workspaceId !== '') {
        $config->deleteKey('vansor_relations', $store->settingsKey($workspaceId));
        foreach ($recordIds as $recordId) { $config->deleteKey('vansor_relations', $store->bindingKey($workspaceId, $recordId)); }
    }
    $db->rollBack(); $config->clearCache(); $session->setUser($previousUser);
}
$report = ['nextcloud' => implode('.', array_slice(\OCP\Util::getVersion(), 0, 3)),
    'database' => Server::get(\OCP\IConfig::class)->getSystemValue('dbtype'),
    'fixturePolicy' => 'Real public Files API in the disposable runtime; uniquely named fictional folder removed; app/record database transaction rolled back; no production files used.',
    'uploadCoverage' => 'Invalid multipart preflight plus actual native copy/brief writes. Valid multipart upload is a separate HTTP/browser acceptance check.',
    'passed' => count($checks), 'failed' => 0, 'checks' => $checks];
if (isset($argv[2])) { file_put_contents($argv[2], json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"); }
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
