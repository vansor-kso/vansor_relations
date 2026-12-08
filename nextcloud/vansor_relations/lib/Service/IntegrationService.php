<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\DeckAutomation;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Exception\ApiException;
use OCP\App\IAppManager;
use OCP\IURLGenerator;
use OCP\IUserSession;

/** Coordinates optional, explicitly selected per-user Nextcloud integrations. */
final class IntegrationService {
    public function __construct(private IntegrationStore $store, private CalendarIntegrationService $calendar,
        private IAppManager $apps, private IUserSession $session, private IURLGenerator $urls, private RecordService $records) {
    }

    public function status(array $context): array {
        return ['files' => ['available' => true], 'calendar' => ['available' => $this->enabled('dav'), 'appEnabled' => $this->enabled('calendar')],
            'deck' => ['available' => $this->enabled('deck'), 'apiBase' => $this->urls->getWebroot() . '/index.php/apps/deck/api/v1.0'],
            'settings' => $this->store->settings($context), 'mode' => 'while-open'];
    }

    public function saveSettings(array $context, array $input): array {
        $allowed = ['calendarEnabled', 'calendarKey', 'deckEnabled', 'deckBoardId', 'deckStackId', 'deckAutoLink'];
        if (array_diff(array_keys($input), $allowed)) {
            throw new ApiException(422, 'invalid_integration_settings', 'An unsupported integration setting was supplied.');
        }
        $settings = array_replace($this->store->settings($context), $input);
        foreach (['calendarEnabled', 'deckEnabled', 'deckAutoLink'] as $key) {
            if (!is_bool($settings[$key])) {
                throw new ApiException(422, 'invalid_integration_settings', $key . ' must be true or false.');
            }
        }
        if (!is_string($settings['calendarKey']) || strlen($settings['calendarKey']) > 200) {
            throw new ApiException(422, 'invalid_integration_settings', 'Choose a calendar from the writable calendar list.');
        }
        // A stale companion app must not prevent saving or pausing the other connection.
        $calendarChanged = array_intersect(['calendarEnabled', 'calendarKey'], array_keys($input)) !== [];
        $deckChanged = array_intersect(['deckEnabled', 'deckBoardId', 'deckStackId', 'deckAutoLink'], array_keys($input)) !== [];
        if ($calendarChanged && $settings['calendarEnabled']) {
            $this->calendar->requireCalendar($context, $settings['calendarKey']);
        }
        foreach (['deckBoardId', 'deckStackId'] as $key) {
            $settings[$key] = self::positiveId($settings[$key], true);
        }
        if ($deckChanged && $settings['deckEnabled'] && (!$this->enabled('deck') || $settings['deckBoardId'] === null || $settings['deckStackId'] === null)) {
            throw new ApiException(422, 'deck_unavailable', 'Enable Nextcloud Deck and choose a board and stack before enabling connections.');
        }
        if ($settings['deckAutoLink'] && (array_key_exists('deckAutoLink', $input) || ($deckChanged && $settings['deckEnabled']))) {
            AccessPolicy::requireEdit($context['role']);
        }
        $this->store->saveSettings($context, array_intersect_key($settings, $input));
        return $this->status($context);
    }

    /** Discover eligible tasks without creating cards or changing records during a GET. */
    public function pendingDeck(array $context, array $records): array {
        $settings = $this->store->settings($context);
        $pending = []; $automatic = [];
        if (!$settings['deckEnabled']) {
            return ['deckRecordIds' => [], 'automaticDeckRecordIds' => []];
        }
        foreach ($records as $id => $record) {
            if ($record['deletedAt'] !== null) { continue; }
            $connection = $this->store->state($context, $id)['deck'];
            if (DeckAutomation::eligible($context, $settings, $record, $connection, $records)) {
                $automatic[] = $id;
            } elseif (empty($connection['automatic']) && in_array($connection['status'], ['pending', 'error'], true)) {
                $pending[] = $id;
            }
        }
        return ['deckRecordIds' => $pending, 'automaticDeckRecordIds' => $automatic];
    }

    public function recordStatus(array $context, string $id): array {
        $deck = $this->store->state($context, $id)['deck'];
        return ['calendar' => $this->calendar->summary($context, $id), 'deck' => [
            'status' => $deck['status'], 'lastSynced' => $deck['lastSynced'] ?? null, 'error' => $deck['error'] ?? null,
            'cardId' => $deck['cardId'] ?? null, 'boardId' => $deck['boardId'] ?? null, 'stackId' => $deck['stackId'] ?? null,
            'automatic' => !empty($deck['automatic']),
            'url' => !empty($deck['cardId']) ? $this->deckUrl($deck['boardId'], $deck['cardId']) : null,
        ]];
    }

    public function deckPlan(array $context, array $record, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        if (!$this->enabled('deck')) {
            throw new ApiException(404, 'deck_unavailable', 'Nextcloud Deck is not enabled for your account.');
        }
        $state = $this->store->state($context, $record['id']);
        $previous = $state['deck'];
        $automatic = ($input['automatic'] ?? false) === true;
        $settings = $this->store->settings($context);
        if ($automatic && !DeckAutomation::eligible($context, $settings, $record, $previous, $this->records->readable())) {
            throw new ApiException(409, 'deck_automation_not_applicable', 'Automatic Deck linking is disabled or this task is outside your selected scope.');
        }
        // Automatic requests cannot redirect a task to a board supplied by a caller.
        $board = self::positiveId($automatic ? $settings['deckBoardId'] : ($input['boardId'] ?? null));
        $stack = self::positiveId($automatic ? $settings['deckStackId'] : ($input['stackId'] ?? null));
        $card = self::positiveId($automatic ? null : ($input['cardId'] ?? null), true);
        if ($card === null && ($previous['boardId'] ?? null) === $board && ($previous['stackId'] ?? null) === $stack && !empty($previous['cardId'])) {
            $card = $previous['cardId'];
        }
        $dates = DeadlineEvents::deckDates($record);
        $marker = '<!-- vansor-relations:' . hash('sha256', $record['workspaceId'] . '/' . $record['id']) . ' -->';
        $plan = ['boardId' => $board, 'stackId' => $stack, 'cardId' => $card, 'status' => 'pending', 'marker' => $marker,
            'automatic' => $automatic, 'recordRevision' => $record['revision'], 'requestId' => Ids::uuid(),
            'title' => mb_substr($record['visibility'] === 'restricted' ? 'Private Relations record' : $record['name'], 0, 255),
            'description' => '[Open the source record in Relations](' . $this->calendar->sourceUrl($record) . ")\n\n" . $marker,
            'startdate' => $dates['startdate'], 'duedate' => $dates['duedate']];
        $state['deck'] = $plan;
        $this->store->saveState($context, $record['id'], $state);
        return $plan;
    }

    public function deckResult(array $context, string $id, array $input): array {
        AccessPolicy::requireEdit($context['role']);
        $state = $this->store->state($context, $id);
        // A failed automatic request must not relabel a newer manual or successful connection.
        if (($input['automatic'] ?? false) === true && (empty($state['deck']['automatic'])
            || ($state['deck']['requestId'] ?? null) !== ($input['requestId'] ?? ''))) {
            return $this->recordStatus($context, $id);
        }
        if (empty($state['deck']['boardId']) || empty($state['deck']['stackId'])) {
            throw new ApiException(409, 'deck_plan_missing', 'Choose a Deck board and stack first.');
        }
        if (($input['status'] ?? '') === 'error') {
            $state['deck']['status'] = 'error';
            $state['deck']['error'] = mb_substr(is_string($input['error'] ?? null) ? $input['error'] : 'Deck connection failed.', 0, 400);
        } elseif (($input['status'] ?? '') === 'linked') {
            $card = self::positiveId($input['cardId'] ?? null);
            if (!empty($state['deck']['cardId']) && $state['deck']['cardId'] !== $card) {
                throw new ApiException(409, 'deck_plan_changed', 'The selected Deck card changed. Retry the connection.');
            }
            $state['deck']['cardId'] = $card;
            $state['deck']['status'] = 'linked';
            $state['deck']['lastSynced'] = Ids::now();
            $state['deck']['error'] = null;
        } else {
            throw new ApiException(422, 'invalid_deck_result', 'Choose linked or error for the connection result.');
        }
        $this->store->saveState($context, $id, $state);
        return $this->recordStatus($context, $id);
    }

    public static function positiveId(mixed $value, bool $nullable = false): ?int {
        if ($value === null && $nullable) {
            return null;
        }
        if (!is_int($value) || $value < 1 || $value > 9007199254740991) {
            throw new ApiException(422, 'invalid_integration_id', 'Choose an existing item with a positive numeric ID.');
        }
        return $value;
    }

    private function enabled(string $app): bool {
        return $this->apps->isEnabledForUser($app, $this->session->getUser());
    }

    private function deckUrl(int $board, int $card): string {
        return $this->urls->getWebroot() . '/index.php/apps/deck/#/board/' . $board . '/card/' . $card;
    }
}
