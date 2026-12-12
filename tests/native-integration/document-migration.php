<?php
declare(strict_types=1);

/** Exercise migration against disposable native Files, including interrupted requests and ACL changes. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\DocumentMigrationFiles;
use OCA\VansorRelations\Service\DocumentMigrationService;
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
check($admin !== null && $other !== null, 'Use a disposable Nextcloud runtime with fictional admin and editor users.');
$config = Server::get(IAppConfig::class); $locks = Server::get(ILockingProvider::class); $root = Server::get(IRootFolder::class);
$store = new DocumentWorkspaceStore($config, $locks); $urls = Server::get(IURLGenerator::class);
$files = new DocumentWorkspaceFiles($root, $urls, $locks, $store);
$moves = new DocumentMigrationFiles($files, Server::get(\OCP\EventDispatcher\IEventDispatcher::class), Server::get(\OCP\Share\IManager::class), $session);
$checks = []; $suffix = bin2hex(random_bytes(6)); $fixture = null; $otherFixture = null; $share = null; $shareCreated = false; $workspaceId = ''; $recordIds = [];
$teamGroup = null; $teamId = null; $teamManager = null;
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; };
$session->setUser($admin); $db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Migration fixture ' . $suffix, 'admin', []);
    $repo->setMember($workspaceId, $other->getUID(), 'editor');
    $request = clone Server::get(IRequest::class);
    $property = new ReflectionProperty($request, 'items'); $requestItems = $property->getValue($request);
    $requestItems['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $property->setValue($request, $requestItems);
    $make = static function () use ($repo, $request, $store, $files, $moves, $session, $urls): array {
        $workspaces = clone Server::get(WorkspaceService::class);
        (new ReflectionProperty($workspaces, 'request'))->setValue($workspaces, $request); $workspaces->invalidate();
        $records = new RecordService($repo, $workspaces, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
        return [new DocumentWorkspaceService($workspaces, $records, $store, $files, Server::get(FileAccessService::class), $session, $urls),
            new DocumentMigrationService($workspaces, $records, $store, $files, $moves, $session), $records];
    };
    $newRecord = static function (string $name, string $visibility = 'workspace', array $data = []) use ($repo, $workspaceId, &$recordIds): string {
        $id = Ids::uuid(); $recordIds[] = $id;
        $repo->insertRecord(record(['id' => $id, 'workspaceId' => $workspaceId, 'kind' => 'funding', 'name' => $name,
            'ownerId' => 'admin', 'ownerName' => 'Administrator', 'visibility' => $visibility, 'revision' => 1, 'data' => $data]));
        return $id;
    };
    $fixture = $root->getUserFolder('admin')->newFolder('Workspace-migration-fixture-' . $suffix);
    $sourceRoot = $fixture->newFolder('Original'); $destination = $fixture->newFolder('Shared destination');
    $source = $fixture->newFile('evidence.txt', 'Fictional migration fixture only.');
    [$documents, $migrations] = $make();
    $documents->saveSettings(['revision' => 0, 'section' => 'funding', 'folderId' => $sourceRoot->getId(), 'subpath' => '']);
    $first = $newRecord('Example A'); $second = $newRecord('Example B'); $private = $newRecord('Private example', 'restricted');
    $dependent = $newRecord('Related example', 'workspace', ['relatedIds' => [$private]]);
    $identities = [];
    foreach ([$first, $second, $private, $dependent] as $id) {
        [$documents] = $make(); $result = $documents->copy($id, ['fileId' => $source->getId(), 'category' => 'supporting']);
        $identities[$id] = ['folderId' => $result['workspace']['folder']['id'], 'fileId' => $result['file']['id']];
    }
    $collision = $destination->newFolder('Example A'); $kept = $collision->newFile('keep.txt', 'Never overwrite me.');
    $parameters = ['revision' => 1, 'section' => 'funding', 'folderId' => $destination->getId()];
    $privateFolder = $files->folder($identities[$private]['folderId'], 'admin');
    $publicFolder = $files->folder($identities[$first]['folderId'], 'admin');
    $privateFolder->move($publicFolder->getPath() . '/Nested private record');
    [, $migrations] = $make(); $nested = $migrations->preview($parameters);
    check(!$nested['canStart'] && array_column($nested['entries'], 'action', 'recordId')[$first] === 'blocked', 'A public folder could carry an excluded private record into the shared destination.');
    $files->folder($identities[$private]['folderId'], 'admin')->move($sourceRoot->getPath() . '/Private example');
    $passed('An excluded record nested inside another selected folder blocks migration before any move');

    // Hidden document metadata must not remove its binding from the nested-folder exclusion index.
    $hiddenId = Ids::uuid(); $recordIds[] = $hiddenId;
    $repo->insertRecord(record(['id' => $hiddenId, 'workspaceId' => $workspaceId, 'kind' => 'document', 'name' => 'Hidden file fixture',
        'ownerId' => 'admin', 'revision' => 1, 'data' => ['fileId' => PHP_INT_MAX]]));
    $hiddenFolder = $publicFolder->newFolder('Hidden record folder');
    $store->saveBinding($workspaceId, $hiddenId, ['folderId' => $hiddenFolder->getId(), 'section' => 'work', 'categories' => []]);
    [, $migrations, $visibleRecords] = $make();
    check(!isset($visibleRecords->readable()[$hiddenId]), 'Hidden document fixture unexpectedly remained readable.');
    check(!$migrations->preview($parameters)['canStart'], 'A Files-hidden record folder escaped nested-folder exclusion.');
    $hiddenFolder->move($sourceRoot->getPath() . '/Hidden record folder');
    $passed('Nested exclusion includes bindings of records hidden by independent Files permissions');

    [, $migrations] = $make(); $plan = $migrations->preview($parameters);
    check($plan['canStart'] && count($sourceRoot->getDirectoryListing()) === 5 && count($destination->getDirectoryListing()) === 1,
        'A read-only migration preview changed Files.');
    $actions = array_column($plan['entries'], 'action', 'recordId');
    check($actions[$first] === 'move' && $actions[$second] === 'move' && $actions[$private] === 'excluded' && $actions[$dependent] === 'excluded', 'Restricted or inherited records were not excluded.');
    $rows = array_column($plan['entries'], null, 'recordId');
    check($rows[$first]['targetName'] !== 'Example A' && $kept->getContent() === 'Never overwrite me.', 'A collision was not assigned a separate target name.');
    $passed('Read-only preview preserves sources and collisions and excludes transitive restricted records');

    $start = $parameters + ['planHash' => $plan['planHash'], 'confirmFilesAccess' => true];
    rejects(fn() => $migrations->run(array_replace($start, ['confirmFilesAccess' => false])), 422, 'document_migration_confirmation');
    $changedName = $destination->newFolder('Example B');
    rejects(fn() => $migrations->run($start), 409, 'document_migration_preview_changed');
    $changedName->delete();
    check($store->migration($workspaceId) === null && count($sourceRoot->getDirectoryListing()) === 5, 'Failed confirmation or stale preview wrote a journal or moved files.');
    $passed('Explicit audience confirmation and a current complete plan are required before the first move');

    // Competing Files create occurs after our optimistic check but before native rename locks.
    $events = Server::get(\OCP\EventDispatcher\IEventDispatcher::class);
    $candidate = array_values(array_filter($plan['entries'], static fn(array $entry): bool => $entry['action'] === 'move'))[0];
    $racingFolder = null; $concurrentRecordBlocked = false;
    $collisionListener = static function ($event) use ($candidate, $destination, $make, $private, &$racingFolder, &$concurrentRecordBlocked): void {
        $nodes = $event->getSubject();
        if ($racingFolder !== null || !is_array($nodes) || $nodes[0]->getId() !== $candidate['folderId']) { return; }
        [, , $concurrentRecords] = $make(); $before = $concurrentRecords->get($private);
        try { $concurrentRecords->update($private, $before); }
        catch (\OCA\VansorRelations\Exception\ApiException $error) {
            $concurrentRecordBlocked = in_array($error->errorCode, ['document_workspace_busy', 'document_migration_active'], true);
        }
        $racingFolder = $destination->newFolder($candidate['targetName']);
        $racingFolder->newFile('concurrent.txt', 'Concurrent Files content must survive.');
    };
    $events->addListener('\\OCP\\Files::preRename', $collisionListener);
    try { [, $migrations] = $make(); $raced = $migrations->run($start)['migration']; }
    finally { $events->removeListener('\\OCP\\Files::preRename', $collisionListener); }
    check($raced['status'] === 'paused' && $raced['error']['code'] === 'document_migration_collision', 'A concurrent destination creation did not stop the native move safely.');
    check($concurrentRecordBlocked, 'A record mutation could run while migration held its execution lock.');
    check($files->folder($candidate['folderId'], 'admin')->getParent()->getId() === $sourceRoot->getId(), 'A collision moved or removed the original source.');
    check($racingFolder->get('concurrent.txt')->getContent() === 'Concurrent Files content must survive.' && $store->settings($workspaceId)['revision'] === 1,
        'The racing destination or document settings were changed.');
    $migrations->stop(['migrationId' => $raced['id']]); $racingFolder->delete();
    $unrelated = $fixture->newFolder('Unrelated before'); $unrelated->move($fixture->getPath() . '/Unrelated after');
    $unrelated->delete();
    $passed('A collision after preflight is rejected under native path locks; source, concurrent bytes and settings survive');

    [, $migrations] = $make(); $plan = $migrations->preview($parameters); $start['planHash'] = $plan['planHash'];
    $running = $migrations->run($start)['migration'];
    check($running['status'] === 'running' && $running['moved'] === 1 && $running['pending'] === 1 && $running['excluded'] === 2, 'A request did not move exactly one selected folder.');
    check($store->settings($workspaceId)['revision'] === 1, 'Settings changed before all moves were verified.');
    [$documents] = $make();
    rejects(fn() => $documents->saveSettings(['revision' => 1, 'section' => 'work', 'folderId' => $destination->getId()]), 409, 'document_migration_active');
    rejects(fn() => $documents->copy($first, ['fileId' => $source->getId(), 'category' => 'supporting']), 409, 'document_migration_active');
    [, , $guardedRecords] = $make(); $before = $guardedRecords->get($private);
    rejects(fn() => $guardedRecords->update($private, $before), 409, 'document_migration_active');
    rejects(fn() => $guardedRecords->delete($first, $guardedRecords->get($first)['revision']), 409, 'document_migration_active');
    rejects(fn() => $guardedRecords->create(['kind' => 'funding', 'name' => 'Blocked during move']), 409, 'document_migration_active');
    $guardedWorkspace = clone Server::get(WorkspaceService::class);
    (new ReflectionProperty($guardedWorkspace, 'request'))->setValue($guardedWorkspace, $request); $guardedWorkspace->invalidate();
    rejects(fn() => $guardedWorkspace->changeMember($other->getUID(), 'viewer'), 409, 'document_migration_active');
    check($guardedRecords->fresh($private)['revision'] === $before['revision'], 'A restricted ancestor or membership changed during migration.');
    $passed('Journaled one-folder steps keep settings unchanged and block competing root edits and app uploads');
    $passed('Active migration serializes record visibility, reference, create/delete and workspace access changes');

    // Simulate process termination after the native move, before its journal acknowledgement.
    $journal = $store->migration($workspaceId);
    $pending = array_values(array_filter($journal['entries'], static fn(array $entry): bool => $entry['status'] === 'pending'))[0];
    $files->folder($pending['folderId'], 'admin')->move($destination->getPath() . '/' . $pending['targetName']);
    [, $migrations] = $make(); $completed = $migrations->run(['migrationId' => $running['id']])['migration'];
    check($completed['status'] === 'completed' && $completed['moved'] === 2 && $store->settings($workspaceId)['revision'] === 2, 'Recovery did not recognize the already moved folder.');
    foreach ([$first, $second] as $id) {
        check($files->folder($identities[$id]['folderId'], 'admin')->getParent()->getId() === $destination->getId(), 'A record folder lost its stable ID.');
        check($files->file($identities[$id]['fileId'], 'admin')->getContent() === 'Fictional migration fixture only.', 'A file lost its stable ID or contents.');
    }
    foreach ([$private, $dependent] as $id) { check($files->folder($identities[$id]['folderId'], 'admin')->getParent()->getId() === $sourceRoot->getId(), 'An excluded folder moved.'); }
    check($kept->getContent() === 'Never overwrite me.', 'Migration overwrote unrelated destination data.');
    [, $migrations] = $make(); $again = $migrations->run(['migrationId' => $running['id']])['migration'];
    check($again['status'] === 'completed' && $store->settings($workspaceId)['revision'] === 2, 'Retrying a completed journal duplicated work or settings changes.');
    $passed('Interrupted native move recovery preserves all IDs, excluded folders and unrelated files without duplication');

    $finalRecord = $newRecord('Future example'); [$documents] = $make();
    $future = $documents->copy($finalRecord, ['fileId' => $source->getId(), 'category' => 'background']);
    check($files->folder($future['workspace']['folder']['id'], 'admin')->getParent()->getId() === $destination->getId(), 'New record folders did not use the committed destination.');
    $privatePlan = $migrations->preview(['revision' => 2, 'section' => 'funding', 'folderId' => $destination->getId(), 'includeRestricted' => true]);
    rejects(fn() => $migrations->run(['revision' => 2, 'section' => 'funding', 'folderId' => $destination->getId(), 'includeRestricted' => true,
        'planHash' => $privatePlan['planHash'], 'confirmFilesAccess' => true]), 422, 'document_migration_confirmation');
    $passed('Committed destinations affect future folders while restricted inclusion requires separate confirmation');

    $next = $fixture->newFolder('Next destination');
    [, $migrations] = $make(); $secondPlan = $migrations->preview(['revision' => 2, 'section' => 'funding', 'folderId' => $next->getId()]);
    $progress = $migrations->run(['revision' => 2, 'section' => 'funding', 'folderId' => $next->getId(), 'planHash' => $secondPlan['planHash'], 'confirmFilesAccess' => true])['migration'];
    check($progress['status'] === 'running', 'Second migration should still have pending folders.');
    $stopped = $migrations->stop(['migrationId' => $progress['id']])['migration'];
    check($stopped['status'] === 'stopped' && $store->settings($workspaceId)['revision'] === 2, 'Stopping changed the future destination or rolled back completed Files moves.');
    [$documents] = $make(); $documents->copy($finalRecord, ['fileId' => $source->getId(), 'category' => 'background']);
    $passed('Stopping retains completed bindings, leaves remaining folders in place and releases the migration guard');

    // A user share belongs to another home storage, exercising the native cross-storage move path.
    $session->setUser($other);
    $otherFixture = $root->getUserFolder($other->getUID())->newFolder('Migration-shared-fixture-' . $suffix);
    $shares = Server::get(\OCP\Share\IManager::class); $share = $shares->newShare();
    $share->setNode($otherFixture)->setShareType(\OCP\Share\IShare::TYPE_USER)->setSharedBy($other->getUID())
        ->setSharedWith('admin')->setPermissions(\OCP\Constants::PERMISSION_ALL)->setMailSend(false);
    $share = $shares->createShare($share); $shareCreated = true;
    $session->setUser($admin);
    Server::get(\OCP\Files\ISetupManager::class)->tearDown();
    Server::get(\OCP\Files\ISetupManager::class)->setupForUser($admin);
    [, $migrations] = $make();
    $crossInput = ['revision' => 2, 'section' => 'funding', 'folderId' => $otherFixture->getId()];
    $crossPlan = $migrations->preview($crossInput);
    check($crossPlan['canStart'], 'Cross-storage destination could not be previewed.');
    $cross = $migrations->run($crossInput + ['planHash' => $crossPlan['planHash'], 'confirmFilesAccess' => true])['migration'];
    for ($step = 0; $cross['status'] === 'running' && $step < 10; $step++) {
        [, $migrations] = $make(); $cross = $migrations->run(['migrationId' => $cross['id']])['migration'];
    }
    check($cross['status'] === 'completed', 'Cross-storage migration did not complete: ' . json_encode($cross));
    foreach ([$first, $second] as $id) {
        check($files->folder($identities[$id]['folderId'], 'admin')->getParent()->getId() === $otherFixture->getId(), 'Cross-storage move lost a record folder identity.');
        check($files->file($identities[$id]['fileId'], 'admin')->getContent() === 'Fictional migration fixture only.', 'Cross-storage move lost a file ID or its bytes.');
    }
    $passed('Native cross-storage moves into another user’s shared folder preserve record, category and file identities');

    // Real companion backend fixtures are provisioned only in this disposable runtime, never by app code.
    $apps = Server::get(\OCP\App\IAppManager::class);
    check($apps->isEnabledForUser('groupfolders', $admin), 'Install the checksum-pinned groupfolders fixture before this suite.');
    $apps->loadApp('groupfolders');
    $teamManager = Server::get(\OCA\GroupFolders\Folder\FolderManager::class);
    $teamGroup = Server::get(\OCP\IGroupManager::class)->createGroup('Migration-team-' . $suffix);
    $teamGroup->addUser($admin); $teamGroup->addUser($other);
    $teamName = 'Migration Team ' . $suffix; $teamId = $teamManager->createFolder($teamName);
    $teamManager->addApplicableGroup($teamId, $teamGroup->getGID());
    $teamManager->setGroupPermissions($teamId, $teamGroup->getGID(), \OCP\Constants::PERMISSION_READ);
    $setup = Server::get(\OCP\Files\ISetupManager::class); $setup->tearDown(); $setup->setupForUser($admin);
    $teamFolder = $root->getUserFolder('admin')->get($teamName);
    check($teamFolder->getMountPoint()->getMountType() === 'group', 'The Team fixture did not use a real group mount.');
    [, $migrations] = $make();
    rejects(fn() => $migrations->preview(['revision' => 3, 'section' => 'funding', 'folderId' => $teamFolder->getId()]), 403, 'document_folder_unavailable');
    $teamManager->setGroupPermissions($teamId, $teamGroup->getGID(), \OCP\Constants::PERMISSION_ALL);
    $setup->tearDown(); $setup->setupForUser($admin); $teamFolder = $root->getUserFolder('admin')->get($teamName);
    [$documents] = $make();
    $documents->saveSettings(['revision' => 3, 'section' => 'funding', 'folderId' => $sourceRoot->getId()]);
    $teamPersonal = $newRecord('Personal to Team'); [$documents] = $make();
    $personalCopy = $documents->copy($teamPersonal, ['fileId' => $source->getId(), 'category' => 'supporting']);
    [, $migrations] = $make(); $teamInput = ['revision' => 4, 'section' => 'funding', 'folderId' => $teamFolder->getId()];
    $teamPlan = $migrations->preview($teamInput);
    check($teamPlan['canStart'], 'Supported local Team storage was rejected.');
    $teamProgress = $migrations->run($teamInput + ['planHash' => $teamPlan['planHash'], 'confirmFilesAccess' => true])['migration'];
    for ($step = 0; $teamProgress['status'] === 'running' && $step < 10; $step++) {
        [, $migrations] = $make(); $teamProgress = $migrations->run(['migrationId' => $teamProgress['id']])['migration'];
    }
    check($teamProgress['status'] === 'completed', 'Team-folder migration failed: ' . json_encode($teamProgress));
    check($files->folder($personalCopy['workspace']['folder']['id'], 'admin')->getParent()->getId() === $teamFolder->getId(), 'Home-to-Team move changed the folder identity.');
    check($files->file($personalCopy['file']['id'], 'admin')->getContent() === 'Fictional migration fixture only.', 'Home-to-Team move changed the file ID or bytes.');
    $session->setUser($other); $setup->tearDown(); $setup->setupForUser($other);
    check($files->file($personalCopy['file']['id'], $other->getUID())->getContent() === 'Fictional migration fixture only.', 'An existing Team group member could not access the moved fixture.');
    check($teamGroup->inGroup($admin) && $teamGroup->inGroup($other)
        && $teamManager->getFolderPermissionsForUser($other, $teamId) === \OCP\Constants::PERMISSION_ALL, 'Migration changed existing Team membership or permissions.');
    $session->setUser($admin); $setup->tearDown(); $setup->setupForUser($admin);
    $passed('Real local Team folders enforce native write permission and preserve home/share folder and file IDs for existing members');

    [, $migrations] = $make();
    $unsupportedSource = $migrations->preview(['revision' => 5, 'section' => 'funding', 'folderId' => $sourceRoot->getId()]);
    check(!$unsupportedSource['canStart'] && in_array('blocked', array_column($unsupportedSource['entries'], 'action'), true), 'Team-backed sources were not blocked before moving hidden descendants.');
    rejects(fn() => $moves->validate($files->folder($personalCopy['workspace']['folder']['id'], 'admin'), $sourceRoot, 'Unsupported Team move'), 409, 'document_migration_source_unsupported');
    check($files->folder($personalCopy['workspace']['folder']['id'], 'admin')->getParent()->getId() === $teamFolder->getId()
        && $store->settings($workspaceId)['revision'] === 5, 'Rejected Team-source migration changed Files or settings.');
    $passed('Team-backed sources are rejected before writes because native public listings can hide descendants');

    $hiddenTarget = $root->getUserFolder('admin')->get($teamName)->newFolder('ACL hidden occupied');
    $hiddenTargetFile = $hiddenTarget->newFile('private.txt', 'Hidden destination bytes must survive.');
    $aclRules = Server::get(\OCA\GroupFolders\ACL\RuleManager::class);
    $aclRule = new \OCA\GroupFolders\ACL\Rule(new \OCA\GroupFolders\ACL\UserMapping\UserMapping('user', 'admin'),
        $hiddenTarget->getId(), \OCP\Constants::PERMISSION_READ, 0);
    $teamManager->setFolderACL($teamId, true); $aclRules->saveRule($aclRule);
    $aclFactory = Server::get(\OCA\GroupFolders\ACL\ACLManagerFactory::class);
    // Fixture-only cache reset models the next HTTP request after changing native Team ACLs.
    $aclManagers = (new ReflectionProperty($aclFactory, 'managers'))->getValue($aclFactory); $aclManagers->clear();
    $setup->tearDown(); $setup->setupForUser($admin);
    try {
        $aclDestination = $root->getUserFolder('admin')->get($teamName);
        check(!$aclDestination->nodeExists('ACL hidden occupied'), 'The advanced-ACL collision fixture was not hidden from ordinary Files lookup.');
        $aclSource = $fixture->newFolder('ACL move candidate'); $aclSource->newFile('source.txt', 'Original source bytes.');
        $aclSource = $files->folder($aclSource->getId(), 'admin');
        $aclEntry = ['folderId' => $aclSource->getId(), 'sourcePath' => $aclSource->getPath(), 'etag' => $aclSource->getEtag(),
            'targetName' => 'ACL hidden occupied', 'inventory' => $moves->inventory($aclSource)];
        rejects(fn() => $moves->move($aclEntry, $aclDestination, 'admin'), 409, 'document_migration_collision');
        check($files->folder($aclSource->getId(), 'admin')->getParent()->getId() === $fixture->getId(), 'An ACL-hidden collision moved the original source.');
        $session->setUser($other); $setup->tearDown(); $setup->setupForUser($other);
        check($files->file($hiddenTargetFile->getId(), $other->getUID())->getContent() === 'Hidden destination bytes must survive.', 'An ACL-hidden destination was overwritten.');
    } finally {
        $aclRules->deleteRule($aclRule); $teamManager->setFolderACL($teamId, false); $aclManagers->clear();
        $session->setUser($admin); $setup->tearDown(); $setup->setupForUser($admin);
    }
    $passed('Real advanced Team ACLs cannot conceal a destination collision from the conservative native cache guard');

    // A non-local capability (object/encrypted/remote) is rejected before any source or settings change.
    $homeMount = $files->folder($sourceRoot->getId(), 'admin')->getMountPoint(); $originalStorage = $homeMount->getStorage();
    $homeMount->wrapStorage(static fn($path, $storage) => new class(['storage' => $storage]) extends \OC\Files\Storage\Wrapper\Wrapper {
        public function isLocal(): bool { return false; }
    });
    try {
        [, $migrations] = $make();
        rejects(fn() => $migrations->preview(['revision' => 5, 'section' => 'funding', 'folderId' => $sourceRoot->getId()]), 409, 'document_migration_storage_unsupported');
        check($store->settings($workspaceId)['revision'] === 5 && $store->migration($workspaceId)['status'] === 'completed', 'Unsupported storage changed settings or started a journal.');
    } finally { $homeMount->wrapStorage(static fn() => $originalStorage); }
    $passed('Unsupported non-local storage fails before writes even when native Files grants read and create permissions');

    $encryptedFixture = $fixture->newFolder('Encrypted flag fixture');
    $encryptedCache = $encryptedFixture->getStorage()->getCache();
    $encryptedCache->update($encryptedFixture->getId(), ['encrypted' => 1]);
    try { rejects(fn() => $moves->requireSupported($files->folder($encryptedFixture->getId(), 'admin')), 409, 'document_migration_storage_unsupported'); }
    finally { $encryptedCache->update($encryptedFixture->getId(), ['encrypted' => 0]); }
    $encryptedChild = $encryptedFixture->newFolder('Encrypted descendant');
    $encryptedCache->update($encryptedChild->getId(), ['encrypted' => 1]);
    try { rejects(fn() => $moves->inventory($files->folder($encryptedFixture->getId(), 'admin')), 409, 'document_migration_storage_unsupported'); }
    finally { $encryptedCache->update($encryptedChild->getId(), ['encrypted' => 0]); }
    $passed('Native encryption flags on folders and descendants fail before a migration can start');

    $session->setUser($other); [, $otherMigration] = $make();
    rejects(fn() => $otherMigration->status(), 403, 'manager_required');
    $repo->setMember($workspaceId, $other->getUID(), 'manager'); [, $otherMigration] = $make();
    rejects(fn() => $otherMigration->preview(['revision' => 5, 'section' => 'funding', 'folderId' => $next->getId()]), 403, 'document_folder_unavailable');
    $passed('Workspace manager and independent Files permissions are both required');
} finally {
    $session->setUser($admin);
    if ($teamId !== null) {
        Server::get(\OCA\GroupFolders\Mount\FolderStorageManager::class)->deleteStoragesForFolder($teamManager->getFolder($teamId));
        $teamManager->removeFolder($teamId);
    }
    if ($teamGroup !== null) { $teamGroup->delete(); }
    if ($shareCreated) { Server::get(\OCP\Share\IManager::class)->deleteShare($share); }
    if ($otherFixture !== null) { $otherFixture->delete(); }
    if ($fixture !== null) { $fixture->delete(); }
    if ($workspaceId !== '') {
        $config->deleteKey('vansor_relations', $store->settingsKey($workspaceId));
        $config->deleteKey('vansor_relations', $store->migrationKey($workspaceId));
        foreach ($recordIds as $recordId) { $config->deleteKey('vansor_relations', $store->bindingKey($workspaceId, $recordId)); }
    }
    $db->rollBack(); $config->clearCache(); $session->setUser($previousUser);
}
$report = ['nextcloud' => implode('.', array_slice(\OCP\Util::getVersion(), 0, 3)),
    'scope' => 'Disposable Nextcloud35 Files with pinned local groupfolders23.0.1. Same-home, cross-home-share and home/share-to-Team moves, native read/write permissions, locked collisions, record/access serialization, unsupported storage rejection and recovery. External/custom/encrypted/object storage is unsupported; advanced Team ACL variants require installation acceptance.',
    'passed' => count($checks), 'failed' => 0, 'checks' => $checks];
if (isset($argv[2])) { file_put_contents($argv[2], json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n"); }
echo json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
