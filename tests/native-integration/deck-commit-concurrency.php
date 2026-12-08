<?php
declare(strict_types=1);

/** Execute real Deck commit/store code with a deterministic intervening request. */
namespace OCP\Config {
    interface IUserConfig {}
}
namespace OCP\Lock {
    interface ILockingProvider { public const LOCK_EXCLUSIVE = 2; }
}
namespace Psr\Log {
    interface LoggerInterface {}
}
namespace OCA\VansorRelations\AppInfo {
    final class Application { public const APP_ID = 'vansor_relations'; }
}
namespace OCA\VansorRelations\Service {
    /** The record boundary invokes an interleaved request after its durable update. */
    final class RecordService {
        public array $record;
        public \Closure $afterUpdate;
        public function get(string $id): array { return $this->record; }
        public function update(string $id, array $input): array {
            $input['revision']++;
            $this->record = $input;
            ($this->afterUpdate)();
            return ['record' => $input];
        }
    }
    final class CalendarIntegrationService {}
    final class WorkspaceService {
        public function selectedMembers(array $context, array $userIds): array {
            return array_values(array_filter($context['members'], static fn(array $member): bool => in_array($member['userId'], $userIds, true)));
        }
    }
}
namespace {
    require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

    use OCA\VansorRelations\Domain\DeckSnapshot;
    use OCA\VansorRelations\Service\DeckExchangeService;
    use OCA\VansorRelations\Service\IntegrationStore;
    use OCA\VansorRelations\Service\RecordService;
    use OCA\VansorRelations\Service\CalendarIntegrationService;
    use OCA\VansorRelations\Service\WorkspaceService;

    $config = new class implements \OCP\Config\IUserConfig {
        private array $values = [];
        public function getValueString(string $user, string $app, string $key, string $default = ''): string { return $this->values[$user][$app][$key] ?? $default; }
        public function setValueString(string $user, string $app, string $key, string $value): void { $this->values[$user][$app][$key] = $value; }
        public function clearCache(string $user): void {}
    };
    $locks = new class implements \OCP\Lock\ILockingProvider {
        public function acquireLock(string $key, int $type): void {}
        public function releaseLock(string $key, int $type): void {}
    };
    $logger = new class implements \Psr\Log\LoggerInterface {};
    $store = new IntegrationStore($config, $logger, $locks);
    $records = new RecordService();
    $records->record = record(['kind' => 'task', 'status' => 'open', 'revision' => 1, 'data' => ['dueAt' => '2027-01-15']]);
    $context = ['userId' => 'alice', 'workspaceId' => 'w1', 'role' => 'admin', 'members' => members()];
    $snapshot = DeckSnapshot::task($records->record);
    $snapshot['title'] = 'Reviewed incoming title';
    $state = $store->state($context, 'r1');
    $state['deck'] = ['status' => 'linked', 'boardId' => 1, 'stackId' => 2, 'cardId' => 3, 'exchangeVersion' => 0,
        'pendingExchange' => ['token' => 'first-preview', 'createdAt' => time(), 'version' => 0, 'revision' => 1,
            'binding' => ['boardId' => 1, 'stackId' => 2, 'cardId' => 3], 'snapshot' => $snapshot]];
    $store->saveState($context, 'r1', $state);
    $records->afterUpdate = static function () use ($store, $context): void {
        $calendar = $store->state($context, 'r1');
        $calendar['calendar']['status'] = 'pending';
        $store->saveState($context, 'r1', $calendar);
        $competing = $store->state($context, 'r1');
        $competing['deck']['pendingExchange']['token'] = 'second-preview';
        $store->saveState($context, 'r1', $competing);
    };
    $service = new DeckExchangeService($store, $records, new CalendarIntegrationService(), $locks, new WorkspaceService());
    rejects(fn() => $service->commit($context, 'r1', ['token' => 'first-preview', 'action' => 'pull', 'snapshot' => $snapshot]), 409, 'integration_state_changed');
    $saved = $store->state($context, 'r1');
    check($saved['deck']['pendingExchange']['token'] === 'second-preview', 'The competing preview was discarded.');
    check($saved['calendar']['status'] === 'pending', 'The record update lost Calendar dirty state.');
    check($records->record['revision'] === 2, 'The independently saved record update was rolled back.');
    echo json_encode(['passed' => 1, 'failed' => 0, 'checks' => ['Deck commit rejects a superseded preview while preserving newer Deck and Calendar state']], JSON_PRETTY_PRINT) . "\n";
}
