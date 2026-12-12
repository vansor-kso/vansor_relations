<?php
declare(strict_types=1);

/** Exercise dynamic grants in a disposable Nextcloud; unique fixtures are removed afterwards. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';
set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, get_class($error) . ': ' . $error->getMessage() . "\n" . $error->getTraceAsString() . "\n"); exit(1); });

use OCA\VansorRelations\Db\Repository;
use OCA\VansorRelations\Db\WorkspaceGrantStore;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Service\WorkspaceService;
use OCA\VansorRelations\Service\WorkspaceAccessResolver;
use OCA\VansorRelations\Service\WorkspaceTeamProvider;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\DeckExchangeService;
use OCA\VansorRelations\Service\CalendarIntegrationService;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCP\App\IAppManager;
use OCP\IDBConnection;
use OCP\IRequest;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\IGroupManager;
use OCP\Server;
use OCP\Lock\ILockingProvider;
use OCP\Collaboration\AutoComplete\AutoCompleteFilterEvent;
use OCP\EventDispatcher\IEventDispatcher;

$apps = Server::get(IAppManager::class); $apps->loadApp('vansor_relations');
$session = Server::get(IUserSession::class); $previous = $session->getUser();
$users = Server::get(IUserManager::class); $groups = Server::get(IGroupManager::class);
$admin = $users->get('admin'); $editor = $users->get('editor') ?? $users->get('vansor-review'); $viewer = $users->get('viewer');
check($admin !== null && $editor !== null && $viewer !== null, 'Native access fixtures require admin, editor and viewer users.');
$db = Server::get(IDBConnection::class); $repo = new Repository($db); $store = new WorkspaceGrantStore($db);
$session->setUser($admin); $suffix = bin2hex(random_bytes(5)); $createdGroups = []; $teamIds = [];
$checks = []; $workspaceId = ''; $teamsInitially = $apps->isEnabledForUser('circles', $admin); $testFailure = null;
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; };
$db->beginTransaction();
try {
    $workspaceId = $repo->createWorkspace('Access fixture ' . $suffix, 'admin', []);
    $request = clone Server::get(IRequest::class);
    $itemsProperty = new ReflectionProperty($request, 'items'); $items = $itemsProperty->getValue($request);
    $items['server']['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId; $itemsProperty->setValue($request, $items);
    $make = static function () use ($request): WorkspaceService {
        $service = clone Server::get(WorkspaceService::class);
        (new ReflectionProperty($service, 'request'))->setValue($service, $request); $service->invalidate();
        return $service;
    };
    $g1 = $groups->createGroup('relations-readers-' . $suffix); $g2 = $groups->createGroup('relations-editors-' . $suffix);
    $createdGroups = [$g1, $g2]; $g1->addUser($editor); $g2->addUser($editor);
    $service = $make(); $initial = $service->access();
    check($initial['role'] === 'admin' && count($initial['members']) === 1, 'Migration changed the existing individual membership.');
    check($service->searchPrincipals('group', '')['items'] === [], 'Empty search enumerated server groups.');
    check(in_array($g1->getGID(), array_column($service->searchPrincipals('group', $g1->getGID())['items'], 'id'), true), 'Native filtered picker did not find the selected fixture group.');
    $saved = $service->saveGrant(['kind' => 'group', 'principalId' => $g1->getGID(), 'role' => 'viewer', 'revision' => $initial['revision']]);
    rejects(fn() => $service->saveGrant(['kind' => 'group', 'principalId' => $g2->getGID(), 'role' => 'editor', 'revision' => $initial['revision']]), 409, 'access_revision_conflict');
    $filter = static function (AutoCompleteFilterEvent $event) use ($g2): void {
        if ($event->getItemType() !== 'vansor_relations' || $event->getSearchTerm() !== $g2->getGID()) return;
        $results = $event->getResults(); $results['groups'] = []; $results['exact']['groups'] = []; $event->setResults($results);
    };
    $dispatcher = Server::get(IEventDispatcher::class); $dispatcher->addListener(AutoCompleteFilterEvent::class, $filter);
    try {
        check($service->searchPrincipals('group', $g2->getGID())['items'] === [], 'Native directory filter was bypassed.');
        rejects(fn() => $service->saveGrant(['kind' => 'group', 'principalId' => $g2->getGID(), 'role' => 'editor', 'revision' => $saved['revision']]), 422, 'principal_unavailable');
    } finally { $dispatcher->removeListener(AutoCompleteFilterEvent::class, $filter); }
    $saved = $service->saveGrant(['kind' => 'group', 'principalId' => $g2->getGID(), 'role' => 'editor', 'revision' => $saved['revision']]);
    $passed('migration preserves direct members; native search is bounded and stale grant revisions conflict');
    foreach (['show', 'search', 'saveGrant', 'deleteGrant'] as $method) {
        $reflection = new ReflectionMethod(\OCA\VansorRelations\Controller\AccessController::class, $method);
        check(count($reflection->getAttributes(\OCP\AppFramework\Http\Attribute\PublicPage::class)) === 0, 'An access endpoint became public.');
        check(count($reflection->getAttributes(\OCP\AppFramework\Http\Attribute\NoCSRFRequired::class)) === (in_array($method, ['show', 'search'], true) ? 1 : 0), 'Access mutations lost their CSRF protection.');
    }


    $session->setUser($editor); $context = $make()->context();
    check($context['role'] === 'editor', 'Highest overlapping group role did not win.');
    $access = $make()->access(); check($access['grants'] === [] && !$access['canManageGrants'], 'Nonmanager received grant-administration data.');
    rejects(fn() => $make()->searchPrincipals('user', 'admin'), 403, 'manager_required');
    $recordId = Ids::uuid();
    $repo->insertRecord(record(['id' => $recordId, 'workspaceId' => $workspaceId, 'ownerId' => $editor->getUID(), 'visibility' => 'restricted', 'allowedUserIds' => ['viewer']]));
    $g2->removeUser($editor); check($make()->context()['role'] === 'viewer', 'Removing the stronger group did not lower access.');
    $g1->removeUser($editor); rejects(fn() => $make()->context(), 404, 'workspace_unavailable');
    $passed('group membership changes immediately lower or revoke workspace access, including a record owner');

    $session->setUser($admin); $g1->addUser($editor); $g2->addUser($editor);
    $repo->setMember($workspaceId, $editor->getUID(), 'editor');
    $repo->setMember($workspaceId, 'viewer', 'viewer');
    $service = $make(); $service->changeMember($editor->getUID(), null);
    check($make()->selectedMembers(['workspaceId' => $workspaceId], [$editor->getUID()])[0]['role'] === 'editor', 'Removing direct access erased valid inherited access.');
    $g1->removeUser($editor); $g2->removeUser($editor);
    $repo->setMember($workspaceId, $editor->getUID(), 'editor');
    rejects(fn() => $make()->changeMember($editor->getUID(), null), 409, 'ownership_transfer_required');
    rejects(fn() => $make()->changeMember('admin', 'editor'), 409, 'last_administrator');
    $passed('individual removal respects remaining group access, ownership and the last active administrator');

    $g2->addUser($editor); $session->setUser($admin); $state = $make()->access();
    $state = $make()->saveGrant(['kind' => 'group', 'principalId' => $g2->getGID(), 'role' => 'manager', 'revision' => $state['revision']]);
    $managerGrant = current(array_filter($state['grants'], fn(array $g): bool => $g['principalId'] === $g2->getGID()));
    $session->setUser($editor); $state = $make()->access(); check($state['role'] === 'manager', 'Manager group did not grant management.');
    rejects(fn() => $make()->deleteGrant($managerGrant['id'], ['revision' => $state['revision']]), 403, 'administrator_required');
    rejects(fn() => $make()->changeMember('viewer', 'manager'), 403, 'administrator_required');
    rejects(fn() => $make()->saveGrant(['kind' => 'group', 'principalId' => $g1->getGID(), 'role' => 'admin', 'revision' => $state['revision']]), 422, 'invalid_access_grant');
    $session->setUser($admin); $state = $make()->access(); $make()->deleteGrant($managerGrant['id'], ['revision' => $state['revision']]);
    check($make()->selectedMembers(['workspaceId' => $workspaceId], [$editor->getUID()])[0]['role'] === 'editor', 'Deleting a group grant erased independent individual access.');
    $passed('only workspace admins manage manager grants; inherited grants never confer administrator');

    $session->setUser($admin); $targetContext = $make()->context();
    $targetContext['members'] = array_values(array_filter($targetContext['members'], fn(array $m): bool => $m['userId'] !== $editor->getUID()));
    $targetContext['membersComplete'] = false;
    $validation = $make()->validationMembers(['ownerId' => $editor->getUID(), 'data' => ['assigneeIds' => [$editor->getUID()]]], $targetContext);
    check(in_array($editor->getUID(), array_column($validation, 'userId'), true), 'A current member omitted from a capped list was rejected.');
    $viewer->setEnabled(false);
    check($make()->selectedMembers($targetContext, ['viewer']) === [], 'Disabled account remained an assignment target.');
    $viewer->setEnabled(true);
    $passed('selected users are checked freshly beyond a partial roster; disabled users cannot be assigned');

    $workspaceService = $make();
    $recordService = new RecordService($repo, $workspaceService, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
    $task = $recordService->create(['kind' => 'task', 'name' => 'Access mapping fixture', 'data' => []])['record'];
    $exchange = new DeckExchangeService(Server::get(IntegrationStore::class), $recordService, Server::get(CalendarIntegrationService::class), Server::get(ILockingProvider::class), $workspaceService);
    $snapshot = ['title' => 'Mapped task', 'description' => 'Fictional fixture', 'startdate' => null, 'duedate' => null, 'done' => false, 'tags' => [], 'assignees' => [$editor->getUID()]];
    $preview = $exchange->preview($targetContext, $task['id'], ['boardId' => 101, 'stackId' => 102, 'cardId' => 103, 'snapshot' => $snapshot]);
    check(in_array($editor->getUID(), $preview['memberIds'], true) && !$preview['memberIdsComplete'], 'Deck preview dropped a selected member outside a partial roster.');
    $pulled = $exchange->commit($targetContext, $task['id'], ['token' => $preview['token'], 'action' => 'connect', 'importFields' => true, 'snapshot' => $snapshot]);
    check(in_array($editor->getUID(), $pulled['record']['data']['assigneeIds'], true), 'Deck pull erased a current out-of-roster assignee.');
    $passed('Deck preview and pull preserve exact current assignees omitted from a partial roster');
    $partialWorkspace = $make();
    (new ReflectionProperty($partialWorkspace, 'contextCache'))->setValue($partialWorkspace, $targetContext);
    $partialRecords = new RecordService($repo, $partialWorkspace, new RecordValidator(), Server::get(FileAccessService::class), Server::get(IntegrationStore::class));
    check($partialRecords->get($task['id'])['data']['assigneeName'] === $editor->getUID(), 'Partial roster labelled a current assignee Former member.');
    $repo->audit($workspaceId, null, 'access.fixture', $editor->getUID(), ['membership']);
    $auditItem = current(array_filter($partialRecords->audit()['items'], fn(array $item): bool => $item['action'] === 'access.fixture'));
    check($auditItem['actorName'] === $editor->getUID(), 'Partial roster labelled a current audit actor Former member.');


    // A bounded backend response is simulated without creating 1,001 user accounts.
    // The exact selected user's authority still comes from the real Nextcloud group backend.
    $repo->setMember($workspaceId, 'viewer', null); $g1->addUser($viewer);
    $boundedGroups = new class($groups, $g1, $editor, $viewer) extends \OC\Group\Manager {
        public function __construct(private \OCP\IGroupManager $native, private \OCP\IGroup $fixture, private \OCP\IUser $first, private \OCP\IUser $last) {}
        public function get($gid) {
            if ($gid !== $this->fixture->getGID()) return $this->native->get($gid);
            return new class($this->fixture, $this->first, $this->last) extends \OC\Group\Group {
                public function __construct(private \OCP\IGroup $fixture, private \OCP\IUser $first, private \OCP\IUser $last) {}
                public function getDisplayName(): string { return $this->fixture->getDisplayName(); }
                public function searchUsers(string $search, ?int $limit = null, ?int $offset = null): array { return [...array_fill(0, 1000, $this->first), $this->last]; }
            };
        }
        public function getUserGroupIds(\OCP\IUser $user): array { return $this->native->getUserGroupIds($user); }
    };
    $bounded = new WorkspaceAccessResolver($repo, $store, $boundedGroups, $users, $session, Server::get(WorkspaceTeamProvider::class));
    $roster = $bounded->roster($workspaceId, 'admin', 'admin');
    check(!$roster['membersComplete'] && !in_array('viewer', array_column($roster['members'], 'userId'), true), 'The oversized inherited roster was not capped explicitly.');
    check(in_array('admin', array_column($roster['members'], 'userId'), true), 'The bounded roster omitted the current administrator.');
    check($bounded->member($workspaceId, 'viewer')['member']['role'] === 'viewer', 'A user beyond the listing cap lost their real group permission.');
    $g1->removeUser($viewer); $repo->setMember($workspaceId, 'viewer', 'viewer');
    $passed('the 1,000-entry inherited roster cap is explicit and never authorizes or rejects a selected user');



    if (!$teamsInitially) $apps->enableApp('circles');
    $apps->loadApp('circles');
    $manager = Server::get(\OCA\Circles\CirclesManager::class);
    $provider = Server::get(WorkspaceTeamProvider::class);
    $manager->stopSession(); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    $invitedTeam = $manager->createCircle('Relations Invitation ' . $suffix, null, false, true, false); $teamIds[] = $invitedTeam->getSingleId();
    $invitedTeam->addConfig(\OCA\Circles\Model\Circle::CFG_INVITE); $manager->updateConfig($invitedTeam);
    $invited = $manager->addMember($invitedTeam->getSingleId(), $manager->getLocalFederatedUser('viewer'));
    check($invited->getLevel() < \OCA\Circles\Model\Member::LEVEL_MEMBER, 'The fixture did not create a pending invitation.');
    // Native membership mutations dispatch synchronous share updates. With Deck
    // enabled, its recipient lookup leaves that recipient in the Circles session.
    // Start the next simulated admin request before reading workspace access.
    $manager->stopSession(); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    check(!$provider->contains($invitedTeam->getSingleId(), 'viewer'), 'A pending Team invitation granted workspace eligibility.');
    $manager->stopSession(); $session->setUser($viewer);
    check(!in_array($invitedTeam->getSingleId(), $provider->currentIds(), true), 'Pending invitation appeared as confirmed current-user membership.');
    $session->setUser($admin); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    $passed('pending Team invitations cannot confer workspace access');
    $team = $manager->createCircle('Relations Team ' . $suffix, null, false, true, false); $teamIds[] = $team->getSingleId();
    $nested = $manager->createCircle('Relations Nested ' . $suffix, null, false, true, false); $teamIds[] = $nested->getSingleId();
    $membership = $manager->addMember($nested->getSingleId(), $manager->getLocalFederatedUser('viewer'));
    $manager->stopSession(); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    $manager->addMember($team->getSingleId(), $manager->getFederatedUser($nested->getSingleId()));
    $manager->stopSession(); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    check($provider->contains($team->getSingleId(), 'viewer'), 'Public Teams membership did not include inherited members.');
    check($manager->getCurrentFederatedUser()->getUserId() === 'admin', 'Provider cleared a preexisting current-user session.');
    $state = $make()->access();
    $state = $make()->saveGrant(['kind' => 'team', 'principalId' => $team->getSingleId(), 'role' => 'editor', 'revision' => $state['revision']]);
    $repo->setMember($workspaceId, 'viewer', null);
    $manager->stopSession(); $session->setUser($viewer);
    check($make()->context()['role'] === 'editor', 'Inherited Team grant did not authorize the current user.');
    try { $manager->getCurrentFederatedUser(); throw new RuntimeException('Provider left its owned Teams session open.'); }
    catch (\OCA\Circles\Exceptions\FederatedUserNotFoundException) {}
    $session->setUser($admin); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    $manager->removeMember($membership->getId());
    $manager->stopSession(); $session->setUser($viewer);
    rejects(fn() => $make()->context(), 404, 'workspace_unavailable');
    $passed('real public Teams API supports inherited membership and revocation without owning or leaking another session');

    $session->setUser($admin); $manager->startSession($manager->getLocalFederatedUser($editor->getUID()));
    rejects(fn() => $provider->currentIds(), 503, 'teams_unavailable');
    rejects(fn() => $provider->contains($team->getSingleId(), 'viewer'), 503, 'teams_unavailable');
    check($manager->getCurrentFederatedUser()->getUserId() === $editor->getUID(), 'Conflicting Teams session was changed.');
    $manager->stopSession();
    $manager->startSession($manager->getLocalFederatedUser('admin'), true);
    $manager->addMember($team->getSingleId(), $manager->getLocalFederatedUser('viewer'));
    $manager->stopSession(); $session->setUser($viewer);
    check($make()->context()['role'] === 'editor', 'Team-only access was not established before disabling its provider.');
    $session->setUser($admin); $apps->disableApp('circles');
    $beforeFailure = $repo->countRecords($workspaceId);
    rejects(fn() => $exchange->import($targetContext, ['boardId' => 101, 'stackId' => 102, 'cardId' => 104, 'snapshot' => [...$snapshot, 'assignees' => ['viewer']]]), 503, 'membership_unavailable');
    check($repo->countRecords($workspaceId) === $beforeFailure, 'Unverified Team membership partially imported a Deck task.');
    $session->setUser($viewer); rejects(fn() => $make()->context(), 404, 'workspace_unavailable');
    $session->setUser($admin);
    check($make()->context()['role'] === 'admin' && !$make()->access()['providers']['teams']['available'], 'Unavailable Teams revoked independent direct admin access or appeared ready.');
    $passed('conflicting or disabled Teams fails closed while direct access remains available');
} catch (Throwable $error) {
    $testFailure = $error;
    throw $error;
} finally {
    $cleanupFailure = null;
    $cleanup = static function (callable $operation) use (&$cleanupFailure): void {
        try { $operation(); } catch (Throwable $error) { $cleanupFailure ??= $error; }
    };
    // PostgreSQL rejects further queries after a failed statement. End our owned
    // transaction first so teardown cannot replace the original assertion/error.
    $cleanup(static fn() => $db->rollBack());
    $cleanup(static fn() => $session->setUser($admin));
    if (class_exists(\OCA\Circles\CirclesManager::class)) {
        try {
            $manager = Server::get(\OCA\Circles\CirclesManager::class); $manager->stopSession(); $manager->startSession($manager->getLocalFederatedUser('admin'), true);
            foreach ($teamIds as $id) { try { $manager->destroyCircle($id); } catch (Throwable) {} }
            $manager->stopSession();
        } catch (Throwable) {}
    }
    $cleanup(static function () use ($viewer): void { if ($viewer !== null && !$viewer->isEnabled()) $viewer->setEnabled(true); });
    foreach ($createdGroups as $group) $cleanup(static fn() => $group->delete());
    $cleanup(static function () use ($apps, $teamsInitially): void { if ($teamsInitially) $apps->enableApp('circles'); else $apps->disableApp('circles'); });
    $cleanup(static fn() => $session->setUser($previous));
    if ($cleanupFailure !== null && $testFailure === null) throw $cleanupFailure;
}
echo json_encode(['suite' => 'native-workspace-access', 'passed' => count($checks), 'failed' => 0, 'checks' => $checks, 'productionChanges' => false], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
