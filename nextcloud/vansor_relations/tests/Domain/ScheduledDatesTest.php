<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\ScheduledDates;

return [
    'named dates normalize stable identities and preserve timed precision for customers and proposals' => static function (): void {
        $validator = new RecordValidator();
        foreach (ScheduledDates::KINDS as $kind) {
            $input = record(['kind' => $kind, 'data' => ['scheduledDates' => [
                ['label' => 'Discovery call', 'dueAt' => '2027-01-15'],
                ['id' => 'proposal-cutoff', 'label' => 'Submit proposal', 'dueAt' => '2027-01-15T17:00:00+01:00', 'category' => 'proposal', 'notes' => 'Internal instructions'],
            ]]]);
            $saved = $validator->normalize($input, 'w1', 'alice', members());
            $dates = $saved['data']['scheduledDates'];
            check($dates[0]['id'] !== $dates[1]['id'] && $dates[1]['id'] === 'proposal-cutoff', 'Date identity was lost.');
            check($dates[0]['category'] === 'other' && $dates[0]['completed'] === false, 'Date defaults differ.');
            check($dates[1]['dueAt'] === '2027-01-15T17:00:00+01:00' && $dates[1]['notes'] === 'Internal instructions', 'Timestamp or notes changed.');
            $saved['data']['scheduledDates'] = array_reverse($dates);
            $again = $validator->normalize($saved, 'w1', 'alice', members(), $saved);
            check($again['data']['scheduledDates'][0]['id'] === 'proposal-cutoff', 'Reordering changed an identity.');
        }
    },
    'named date validation rejects malformed rows duplicate identities and impossible times' => static function (): void {
        $valid = ['id' => 'one', 'label' => 'Review', 'dueAt' => '2027-01-15'];
        foreach ([
            null, ['not-a-list' => $valid], [$valid, $valid],
            [['label' => '', 'dueAt' => '2027-01-15']],
            [array_replace($valid, ['dueAt' => '2027-02-29'])],
            [array_replace($valid, ['dueAt' => '2027-01-15T17:00'])],
            [array_replace($valid, ['dueAt' => '2027-01-15T25:00Z'])],
            [array_replace($valid, ['category' => 'invented'])],
            [array_replace($valid, ['completed' => 'true'])],
            [array_replace($valid, ['label' => str_repeat('x', 181)])],
            [array_replace($valid, ['notes' => str_repeat('x', 4001)])],
            [array_replace($valid, ['remoteUrl' => 'https://example.invalid'])],
            array_fill(0, 101, $valid),
        ] as $invalid) { rejects(fn() => ScheduledDates::normalize($invalid), 422, 'validation_failed'); }
        $validator = new RecordValidator();
        rejects(fn() => $validator->normalize(record(['kind' => 'task', 'data' => ['scheduledDates' => [$valid]]]), 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'each named date has its own stable Calendar identity even on the same day' => static function (): void {
        $customer = record(['visibility' => 'workspace', 'data' => ['nextReviewAt' => '2027-02-01', 'scheduledDates' => [
            ['id' => 'one', 'label' => 'Discovery', 'dueAt' => '2027-01-15', 'completed' => false],
            ['id' => 'two', 'label' => 'Proposal', 'dueAt' => '2027-01-15', 'completed' => true],
            ['id' => 'three', 'label' => 'Early meeting', 'dueAt' => '2027-01-01T00:30:00+01:00', 'notes' => 'Do not expose'],
        ]]]);
        $events = DeadlineEvents::items($customer);
        check(count($events) === 4 && isset($events['nextReviewAt']), 'Primary and repeated dates must coexist.');
        check(DeadlineEvents::uid($customer, 'scheduled:one') !== DeadlineEvents::uid($customer, 'scheduled:two'), 'Same-day dates collided.');
        $customer['data']['scheduledDates'] = array_reverse($customer['data']['scheduledDates']);
        check(DeadlineEvents::items($customer)['scheduled:one'] === $events['scheduled:one'], 'Reordering changed the event.');
        $timed = DeadlineEvents::ics($customer, 'scheduled:three', $events['scheduled:three'], 'https://example.invalid/');
        check(str_contains($timed, 'DTSTART:20261231T233000Z') && !str_contains($timed, 'VALUE=DATE'), 'Timed date lost its exact instant.');
        check(!str_contains($timed, 'Do not expose'), 'Internal notes entered Calendar.');
        $completed = DeadlineEvents::ics($customer, 'scheduled:two', $events['scheduled:two'], 'https://example.invalid/');
        check(str_contains($completed, 'SUMMARY:Completed:') && str_contains($completed, 'DTSTART;VALUE=DATE:20270115'), 'Completion or all-day precision changed.');
    },
    'restricted named dates redact row labels and archived sources remove all events' => static function (): void {
        $customer = record(['name' => 'Private customer', 'data' => ['scheduledDates' => [['id' => 'one', 'label' => 'Secret proposal', 'dueAt' => '2027-01-15']]]]);
        $deadline = DeadlineEvents::items($customer)['scheduled:one'];
        $ics = DeadlineEvents::ics($customer, 'scheduled:one', $deadline, 'https://example.invalid/');
        check(str_contains($ics, 'Private Relations deadline') && !str_contains($ics, 'Private customer') && !str_contains($ics, 'Secret proposal'), 'Private label leaked.');
        $customer['status'] = 'archived';
        check(DeadlineEvents::items($customer) === [], 'Archived source kept generated dates.');
    },
];
