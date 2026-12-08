<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DeckSnapshot;
use OCA\VansorRelations\Domain\DeadlineEvents;

return [
    'Deck title-only changes preserve all-day schedule precision' => static function (): void {
        $task = record(['kind' => 'task', 'status' => 'open', 'data' => ['startAt' => '2027-01-03', 'dueAt' => '2027-01-10']]);
        $remote = DeckSnapshot::task($task);
        $remote['title'] = 'Title edited in Deck';
        $changed = DeckSnapshot::apply($task, $remote, members());
        check($changed['data']['startAt'] === '2027-01-03' && $changed['data']['dueAt'] === '2027-01-10', 'Equal midnight instants changed all-day dates into timed values.');
        $ics = DeadlineEvents::ics($changed, 'dueAt', DeadlineEvents::items($changed)['dueAt'], 'https://example.invalid/');
        check(str_contains($ics, 'DTSTART;VALUE=DATE:20270110'), 'Calendar lost the original all-day semantics.');
    },
    'Deck unchanged timestamps retain the local explicit offset' => static function (): void {
        $task = record(['kind' => 'task', 'status' => 'open', 'data' => ['startAt' => '2027-01-03T08:30:00+01:00', 'dueAt' => '2027-01-10T18:00:00-05:00']]);
        $remote = DeckSnapshot::task($task);
        $remote['description'] = 'Changed description';
        $changed = DeckSnapshot::apply($task, $remote, members());
        check($changed['data']['startAt'] === $task['data']['startAt'] && $changed['data']['dueAt'] === $task['data']['dueAt'], 'An equal UTC instant replaced the original timezone representation.');
    },
    'Deck actual schedule changes apply and clearing a deadline remains supported' => static function (): void {
        $task = record(['kind' => 'task', 'status' => 'open', 'data' => ['startAt' => '2027-01-03', 'dueAt' => '2027-01-10']]);
        $remote = DeckSnapshot::task($task);
        $remote['startdate'] = '2027-01-04T10:00:00.000Z';
        $remote['duedate'] = null;
        $changed = DeckSnapshot::apply($task, $remote, members());
        check($changed['data']['startAt'] === $remote['startdate'] && $changed['data']['dueAt'] === null, 'A real remote date change was ignored.');
    },
];
