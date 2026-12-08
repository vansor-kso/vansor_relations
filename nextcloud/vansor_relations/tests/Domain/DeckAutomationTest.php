<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DeckAutomation;

return [
    'automatic Deck linking requires a deliberate personal choice and editable workspace role' => static function (): void {
        $context = ['userId' => 'alice', 'role' => 'editor'];
        $settings = ['deckEnabled' => true, 'deckAutoLink' => true, 'deckBoardId' => 1, 'deckStackId' => 2];
        $task = record(['kind' => 'task', 'visibility' => 'workspace', 'status' => 'open']);
        check(DeckAutomation::eligible($context, $settings, $task, []), 'An eligible owned task was omitted.');
        foreach (['deckEnabled', 'deckAutoLink', 'deckBoardId', 'deckStackId'] as $key) {
            check(!DeckAutomation::eligible($context, array_replace($settings, [$key => false]), $task, []), 'An incomplete choice exported tasks.');
        }
        check(!DeckAutomation::eligible(array_replace($context, ['role' => 'viewer']), $settings, $task, []), 'A viewer exported a task.');
    },
    'automatic Deck linking excludes restricted, foreign, complete and already connected records' => static function (): void {
        $context = ['userId' => 'alice', 'role' => 'admin'];
        $settings = ['deckEnabled' => true, 'deckAutoLink' => true, 'deckBoardId' => 1, 'deckStackId' => 2];
        $task = record(['kind' => 'task', 'visibility' => 'workspace', 'status' => 'open']);
        foreach ([['kind' => 'funding'], ['ownerId' => 'bob'], ['visibility' => 'restricted'], ['status' => 'completed'], ['status' => 'cancelled'],
            ['deletedAt' => '2026-12-07'], ['data' => ['completedAt' => '2026-12-07']], ['data' => ['customFields' => ['deckSource' => 'deck:9:8']]]] as $change) {
            check(!DeckAutomation::eligible($context, $settings, array_replace($task, $change), []), 'An out-of-scope task was automatically exported.');
        }
        check(!DeckAutomation::eligible($context, $settings, $task, ['cardId' => 12]), 'An existing card was duplicated.');
        check(!DeckAutomation::eligible($context, $settings, $task, ['boardId' => 3, 'status' => 'pending']), 'A manual destination was replaced.');
        check(DeckAutomation::eligible($context, $settings, $task, ['boardId' => 1, 'automatic' => true, 'status' => 'error']), 'A failed automatic connection could not retry.');
    },
    'automatic Deck scope respects restricted or missing ancestors and terminates public cycles' => static function (): void {
        $context = ['userId' => 'alice', 'role' => 'admin'];
        $settings = ['deckEnabled' => true, 'deckAutoLink' => true, 'deckBoardId' => 1, 'deckStackId' => 2];
        $task = record(['kind' => 'task', 'visibility' => 'workspace', 'status' => 'open', 'data' => ['relatedId' => 'parent']]);
        $parent = record(['id' => 'parent', 'visibility' => 'workspace', 'data' => ['relatedIds' => ['ancestor']]]);
        $ancestor = record(['id' => 'ancestor', 'visibility' => 'restricted']);
        check(!DeckAutomation::eligible($context, $settings, $task, [], ['parent' => $parent, 'ancestor' => $ancestor]), 'A restricted ancestor was exported through a public-looking task.');
        check(!DeckAutomation::eligible($context, $settings, $task, [], ['parent' => $parent]), 'An unavailable ancestor was treated as public.');
        $ancestor['visibility'] = 'workspace'; $ancestor['data']['relatedIds'] = ['parent'];
        check(DeckAutomation::eligible($context, $settings, $task, [], ['parent' => $parent, 'ancestor' => $ancestor]), 'A fully public reference cycle did not terminate.');
    },
];
