<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Exception\ApiException;
use OCP\Config\IUserConfig;
use OCP\Lock\ILockingProvider;
use Psr\Log\LoggerInterface;

/** Keeps integration choices and acknowledgements private to one user/workspace. */
final class IntegrationStore {
    public function __construct(private IUserConfig $config, private LoggerInterface $logger, private ILockingProvider $locks) {
    }

    public function settings(array $context): array {
        return array_replace([
            'calendarEnabled' => false, 'calendarKey' => '', 'deckEnabled' => false,
            'deckBoardId' => null, 'deckStackId' => null, 'deckAutoLink' => false,
        ], $this->read($context['userId'], 'settings.' . $context['workspaceId']));
    }

    public function saveSettings(array $context, array $settings): void {
        $this->updateSettings($context, static fn(array $current): array => array_replace($current, $settings));
    }

    /** A new card enables Deck without replacing concurrent Calendar choices. */
    public function connectDeck(array $context, array $binding): void {
        $this->updateSettings($context, static fn(array $current): array => array_replace($current, [
            'deckEnabled' => true,
            'deckBoardId' => $current['deckBoardId'] ?? $binding['boardId'],
            'deckStackId' => $current['deckStackId'] ?? $binding['stackId'],
        ]));
    }

    private function updateSettings(array $context, callable $update): void {
        $key = 'settings.' . $context['workspaceId'];
        // Nextcloud's database locking provider accepts at most 64 characters.
        $lock = hash('sha256', 'vansor-integration-settings/' . $context['userId'] . '/' . $key);
        $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        try {
            $this->config->clearCache($context['userId']);
            $this->write($context['userId'], $key, $update($this->settings($context)));
        } finally {
            $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    public function state(array $context, string $recordId): array {
        $state = array_replace(['recordId' => $recordId, 'calendar' => ['events' => [], 'pending' => [], 'status' => 'not-connected'], 'deck' => ['status' => 'not-connected']],
            $this->read($context['userId'], $this->prefix($context) . $recordId));
        $state['_baseline'] = ['calendar' => $this->hash($state['calendar']), 'deck' => $this->hash($state['deck'])];
        return $state;
    }

    /** Merge independent app updates; reject stale writes to the same connection. */
    public function saveState(array $context, string $recordId, array $state): void {
        $key = $this->prefix($context) . $recordId;
        $lock = hash('sha256', 'vansor-integration-state/' . $context['userId'] . '/' . $key);
        $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        try {
            // IUserConfig caches reads per request. Reload inside the shared write lock.
            $this->config->clearCache($context['userId']);
            $current = $this->state($context, $recordId);
            foreach (['calendar', 'deck'] as $app) {
                $expected = $state['_baseline'][$app] ?? null;
                $proposed = $this->hash($state[$app] ?? []);
                if ($expected === null) {
                    throw new ApiException(409, 'integration_state_changed', 'Read the current connection before updating it.');
                }
                if ($proposed === $expected) { continue; }
                if ($current['_baseline'][$app] !== $expected && $current['_baseline'][$app] !== $proposed) {
                    throw new ApiException(409, 'integration_state_changed', 'This connection changed in another request. Refresh and retry.');
                }
                $current[$app] = $state[$app];
            }
            unset($current['_baseline']);
            $this->write($context['userId'], $key, $current);
        } finally {
            $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    public function recordIds(array $context): array {
        $prefix = $this->prefix($context);
        return array_values(array_map(static fn(string $key): string => substr($key, strlen($prefix)),
            array_filter($this->config->getKeys($context['userId'], Application::APP_ID), static fn(string $key): bool => str_starts_with($key, $prefix))));
    }

    /** A saved record stays saved even if the optional integration state is unavailable. */
    public function changed(array $context, array $record): array {
        try {
            if (!$this->settings($context)['calendarEnabled']) {
                return ['status' => 'disabled'];
            }
            $state = $this->state($context, $record['id']);
            if (DeadlineEvents::items($record) === [] && empty($state['calendar']['events']) && empty($state['calendar']['pending'])) {
                return ['status' => 'not-applicable'];
            }
            $state['calendar']['status'] = 'pending';
            $this->saveState($context, $record['id'], $state);
            return ['status' => 'pending', 'mode' => 'while-open'];
        } catch (\Throwable $error) {
            $this->logger->warning('Relations record saved; optional synchronization state failed.', ['app' => Application::APP_ID, 'exception' => $error]);
            return ['status' => 'error', 'message' => 'The record was saved. Calendar synchronization will retry when Relations is opened.'];
        }
    }

    private function prefix(array $context): string {
        return 'int.' . substr(hash('sha256', $context['workspaceId']), 0, 16) . '.';
    }

    private function hash(array $value): string {
        return hash('sha256', json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }

    private function read(string $userId, string $key): array {
        $value = json_decode($this->config->getValueString($userId, Application::APP_ID, $key, '{}'), true);
        return is_array($value) ? $value : [];
    }

    private function write(string $userId, string $key, array $value): void {
        $this->config->setValueString($userId, Application::APP_ID, $key, json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }
}
