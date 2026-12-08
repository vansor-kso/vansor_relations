<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\Circles\CirclesManager;
use OCA\Circles\Model\Circle;
use OCA\Circles\Model\Member;
use OCA\VansorRelations\Exception\ApiException;
use OCP\App\IAppManager;
use OCP\IUserSession;
use Psr\Container\ContainerInterface;

/** Optional Teams reads through its documented public manager/models, under the current user only. */
final class WorkspaceTeamProvider {
    public function __construct(private ContainerInterface $container, private IAppManager $apps, private IUserSession $session) {}

    public function available(): bool {
        return $this->session->getUser() !== null && $this->apps->isEnabledForUser('circles') && class_exists(CirclesManager::class);
    }

    /** The public membership model includes inherited membership; never use cached search results as access. */
    public function currentIds(): array {
        return $this->read(function (CirclesManager $manager): array {
            $current = $manager->getLocalFederatedUser($this->session->getUser()->getUID());
            $ids = [];
            foreach ($current->getMemberships() as $membership) {
                if ($membership->getLevel() < Member::LEVEL_MEMBER || ($membership->getCircleConfig() & (Circle::CFG_SINGLE | Circle::CFG_SYSTEM | Circle::CFG_BACKEND))) continue;
                try {
                    $link = $manager->getLink($membership->getCircleId(), $current->getSingleId());
                    if ($link->getLevel() >= Member::LEVEL_MEMBER && !($link->getCircleConfig() & (Circle::CFG_SINGLE | Circle::CFG_SYSTEM | Circle::CFG_BACKEND))) $ids[] = $membership->getCircleId();
                } catch (\OCA\Circles\Exceptions\MembershipNotFoundException) { /* Membership was revoked after listing. */ }
            }
            return array_values(array_unique($ids));
        });
    }

    /** Resolve an existing, locally hosted Team without granting a super/app session. */
    public function principal(string $id): array {
        return $this->read(function (CirclesManager $manager) use ($id): array {
            $team = $manager->getCircle($id);
            $this->assertTeam($team);
            return ['kind' => 'team', 'id' => $team->getSingleId(), 'displayName' => $team->getDisplayName() ?: $team->getName()];
        });
    }

    /** Validate one selected local account independently of any capped display roster. */
    public function contains(string $id, string $userId): bool {
        return $this->read(function (CirclesManager $manager) use ($id, $userId): bool {
            $this->assertTeam($manager->getCircle($id));
            $user = $manager->getLocalFederatedUser($userId);
            try { return $manager->getLink($id, $user->getSingleId())->getLevel() >= Member::LEVEL_MEMBER; }
            catch (\OCA\Circles\Exceptions\MembershipNotFoundException) { return false; }
        });
    }

    /** List only local confirmed users from this selected Team; remote roster fetching stays disabled. */
    public function roster(string $id, int $limit = 1000): array {
        return $this->read(function (CirclesManager $manager) use ($id, $limit): array {
            $team = $manager->getCircle($id); $this->assertTeam($team);
            $users = []; $complete = true;
            foreach ($team->getInheritedMembers(false, false) as $member) {
                if (!$member->isLocal() || $member->getUserType() !== Member::TYPE_USER || $member->getLevel() < Member::LEVEL_MEMBER) continue;
                $userId = $member->getUserId();
                if ($userId === '' || isset($users[$userId])) continue;
                if (count($users) >= $limit) { $complete = false; break; }
                // Membership is confirmed separately from a member's invitation/status label.
                try { $link = $manager->getLink($id, $member->getSingleId()); }
                catch (\OCA\Circles\Exceptions\MembershipNotFoundException) { continue; }
                if ($link->getLevel() >= Member::LEVEL_MEMBER) $users[$userId] = $userId;
            }
            return ['ids' => array_values($users), 'complete' => $complete];
        });
    }

    private function assertTeam(Circle $team): void {
        if (!$team->isLocal() || $team->getSource() !== Member::TYPE_CIRCLE || $team->isConfig(Circle::CFG_SINGLE | Circle::CFG_SYSTEM | Circle::CFG_BACKEND)) {
            throw new ApiException(422, 'principal_unavailable', 'Choose an existing local Nextcloud Team.');
        }
    }

    /** The Teams README documents this manager API; never impersonate a member or mutate a Team. */
    private function read(callable $operation): mixed {
        if (!$this->available()) throw new ApiException(503, 'teams_unavailable', 'Nextcloud Teams is not enabled or its membership service is unavailable.');
        try {
            $manager = $this->container->get(CirclesManager::class);
            $owned = false;
            try { $current = $manager->getCurrentFederatedUser(); }
            catch (\OCA\Circles\Exceptions\FederatedUserNotFoundException) { $current = null; }
            if ($current !== null && (!$current->isLocal() || $current->getUserType() !== Member::TYPE_USER || $current->getUserId() !== $this->session->getUser()->getUID())) {
                throw new ApiException(503, 'teams_unavailable', 'Nextcloud Teams has a different active identity. Reload before checking workspace access.');
            }
            if ($current === null) {
                $manager->startSession($manager->getLocalFederatedUser($this->session->getUser()->getUID()));
                $owned = true;
            }
            try { return $operation($manager); }
            finally { if ($owned) $manager->stopSession(); }
        } catch (ApiException $error) { throw $error; }
        catch (\Throwable) { throw new ApiException(503, 'teams_unavailable', 'Nextcloud Teams is not enabled or its membership service is unavailable.'); }
    }
}
