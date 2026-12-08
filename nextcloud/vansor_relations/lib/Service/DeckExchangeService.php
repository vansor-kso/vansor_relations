<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\DeckSnapshot;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Exception\ApiException;
use OCP\Lock\ILockingProvider;

/** Tracks reviewed Deck changes without bypassing either application's access rules. */
final class DeckExchangeService {
    public function __construct(private IntegrationStore $store, private RecordService $records,
        private CalendarIntegrationService $calendar, private ILockingProvider $locks, private WorkspaceService $workspaces) {
    }

    public function links(array $context): array {
        if (!$this->store->settings($context)['deckEnabled']) {
            return ['recordIds' => []];
        }
        $readable = $this->records->readable();
        return ['recordIds' => array_values(array_filter($this->store->recordIds($context), function (string $id) use ($context, $readable): bool {
            return isset($readable[$id]) && $readable[$id]['kind'] === 'task' && !empty($this->store->state($context, $id)['deck']['baseline']);
        }))];
    }

    public function state(array $context, string $id, array $observedAssignees = []): array {
        $record = $this->records->get($id);
        $deck = $this->store->state($context, $id)['deck'];
        unset($deck['pendingExchange']);
        $local = $record['kind'] === 'task' ? DeckSnapshot::task($record) : null;
        // Display rosters can be capped. Classify the actual participants separately
        // so a valid inherited member cannot be treated as a Deck-only assignee.
        $selectedIds = [
            ...($local['assignees'] ?? []), ...($deck['baseline']['local']['assignees'] ?? []),
            ...($deck['baseline']['remote']['assignees'] ?? []), ...$observedAssignees,
        ];
        $selected = $this->workspaces->selectedMembers($context, $selectedIds);
        $members = array_filter($context['members'], static fn(array $member): bool => ($member['enabled'] ?? true) === true);
        $memberIds = array_values(array_unique([...array_diff(array_column($members, 'userId'), $selectedIds), ...array_column($selected, 'userId')]));
        return ['record' => $record, 'connection' => $deck,
            'local' => $local, 'memberIds' => $memberIds, 'memberIdsComplete' => $context['membersComplete'] ?? true,
            'sourceUrl' => $this->calendar->sourceUrl($record),
            'marker' => '<!-- vansor-relations:' . hash('sha256', $context['workspaceId'] . '/' . $id) . ' -->'];
    }

    /** Freeze the record revision and observed card before a directional write. */
    public function preview(array $context, string $id, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $record = $this->records->get($id);
        $this->requireTask($record);
        $binding = $this->binding($input);
        $remote = DeckSnapshot::normalize($input['snapshot'] ?? null);
        $view = $this->state($context, $id, $remote['assignees']);
        $state = $this->store->state($context, $id);
        $token = Ids::uuid();
        $state['deck']['pendingExchange'] = ['token' => $token, 'revision' => $record['revision'], 'binding' => $binding,
            'snapshot' => $remote, 'version' => $state['deck']['exchangeVersion'] ?? 0, 'createdAt' => time()];
        $this->store->saveState($context, $id, $state);
        return ['token' => $token, ...$view];
    }

    /** Accept only an acknowledged card snapshot from the current revision's preview. */
    public function commit(array $context, string $id, array $input): array {
        $lock = 'vansor-deck-exchange:' . hash('sha256', $context['workspaceId'] . '/' . $context['userId'] . '/' . $id);
        $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        try {
            return $this->commitLocked($context, $id, $input);
        } finally {
            $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    private function commitLocked(array $context, string $id, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $record = $this->records->get($id);
        $this->requireTask($record);
        $state = $this->store->state($context, $id);
        $plan = $state['deck']['pendingExchange'] ?? [];
        $validatedDeckBaseline = $state['_baseline']['deck'];
        if (!is_string($input['token'] ?? null) || ($plan['token'] ?? '') !== $input['token'] || ($plan['createdAt'] ?? 0) < time() - 600
            || ($plan['version'] ?? -1) !== ($state['deck']['exchangeVersion'] ?? 0)) {
            throw new ApiException(409, 'deck_plan_changed', 'The Deck preview changed or expired. Refresh before applying it.');
        }
        AccessPolicy::requireRevision($record, $plan['revision']);
        $action = $input['action'] ?? '';
        if (!in_array($action, ['connect', 'pull', 'push', 'observe'], true)) {
            throw new ApiException(422, 'invalid_deck_action', 'Choose a Deck synchronization direction.');
        }
        $remote = DeckSnapshot::normalize($input['snapshot'] ?? $plan['snapshot']);
        $binding = $plan['binding'];
        $previousCard = $state['deck']['cardId'] ?? null;
        if ($action !== 'connect' && $previousCard !== null && $previousCard !== $binding['cardId']) {
            throw new ApiException(409, 'deck_card_changed', 'The linked Deck card changed. Reconnect it explicitly.');
        }
        $changed = false;
        $updated = $record;
        if ($action === 'pull' || ($action === 'connect' && ($input['importFields'] ?? false) === true)) {
            $updated = DeckSnapshot::apply($record, $remote, $this->workspaces->selectedMembers($context, $remote['assignees']));
        }
        // A shared stable source identity also lets other authorized members reuse this task.
        $source = 'deck:' . $binding['boardId'] . ':' . $binding['cardId'];
        $updated['data']['customFields']['deckSource'] = $source;
        if (DeckSnapshot::task($record) !== DeckSnapshot::task($updated)
            || ($record['data']['customFields']['deckSource'] ?? '') !== $source) {
            $record = $this->records->update($id, $updated)['record'];
            $changed = true;
        }
        $state = $this->store->state($context, $id);
        // RecordService may dirty Calendar state. Its fresh snapshot must not accept
        // a competing Deck preview that replaced the token validated above.
        $state['_baseline']['deck'] = $validatedDeckBaseline;
        $state['deck'] = [...$binding, 'status' => 'linked', 'lastSynced' => Ids::now(), 'error' => null,
            'exchangeVersion' => $plan['version'] + 1,
            'baseline' => ['local' => DeckSnapshot::task($record), 'remote' => $remote]];
        $this->store->saveState($context, $id, $state);
        $this->store->connectDeck($context, $binding);
        return ['status' => 'synced', 'changed' => $changed, 'record' => $record, 'connection' => $state['deck']];
    }

    /** Idempotent imports use a stable source key and preserve workspace visibility choices. */
    public function import(array $context, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $binding = $this->binding($input);
        $snapshot = DeckSnapshot::normalize($input['snapshot'] ?? null);
        $source = 'deck:' . $binding['boardId'] . ':' . $binding['cardId'];
        $lock = 'vansor-deck-import:' . hash('sha256', $context['workspaceId'] . '/' . $source);
        $this->locks->acquireLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        try {
            foreach ($this->records->readable() as $existing) {
                $connected = $this->store->state($context, $existing['id'])['deck'];
                $sameBinding = ($connected['boardId'] ?? null) === $binding['boardId'] && ($connected['cardId'] ?? null) === $binding['cardId'];
                if ($existing['kind'] === 'task' && (($existing['data']['customFields']['deckSource'] ?? '') === $source || $sameBinding)) {
                    $changed = false;
                    if (empty($connected['baseline']) || ($existing['data']['customFields']['deckSource'] ?? '') !== $source) {
                        $preview = $this->preview($context, $existing['id'], [...$binding, 'snapshot' => $snapshot]);
                        $result = $this->commit($context, $existing['id'], ['token' => $preview['token'], 'action' => 'connect', 'snapshot' => $snapshot]);
                        $existing = $result['record'];
                        $changed = $result['changed'];
                    }
                    return ['status' => 'existing', 'changed' => $changed, 'record' => $existing];
                }
            }
            $related = $input['relatedId'] ?? '';
            if (!is_string($related) || strlen($related) > 64) {
                throw new ApiException(422, 'invalid_related_record', 'Choose an accessible related record.');
            }
            if ($related !== '') {
                $this->records->get($related);
            }
            $record = ['kind' => 'task', 'name' => $snapshot['title'], 'status' => 'open', 'roles' => [], 'tags' => [], 'priority' => 'normal',
                'ownerId' => $context['userId'], 'visibility' => ($input['visibility'] ?? '') === 'workspace' ? 'workspace' : 'restricted',
                'allowedUserIds' => [], 'data' => ['relatedId' => $related, 'customFields' => ['deckSource' => $source]]];
            $record = $this->records->create(DeckSnapshot::apply($record, $snapshot, $this->workspaces->selectedMembers($context, $snapshot['assignees'])))['record'];
            $preview = $this->preview($context, $record['id'], [...$binding, 'snapshot' => $snapshot]);
            $result = $this->commit($context, $record['id'], ['token' => $preview['token'], 'action' => 'connect', 'snapshot' => $snapshot]);
            return [...$result, 'changed' => true, 'status' => 'imported'];
        } finally {
            $this->locks->releaseLock($lock, ILockingProvider::LOCK_EXCLUSIVE);
        }
    }

    private function binding(array $input): array {
        $result = [];
        foreach (['boardId', 'stackId', 'cardId'] as $key) {
            $result[$key] = IntegrationService::positiveId($input[$key] ?? null);
        }
        return $result;
    }

    private function requireTask(array $record): void {
        if ($record['kind'] !== 'task') {
            throw new ApiException(422, 'deck_followup_required', 'Create or import a linked follow-up to synchronize task fields with Deck.');
        }
    }
}
