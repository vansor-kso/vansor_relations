<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\References;

return [
    'funding ranges source meaning and unknown coordinates remain distinct' => static function (): void {
        $validator = new RecordValidator();
        $data = ['amountMin' => 0, 'amountMax' => 100000, 'currency' => 'HUF', 'referenceMin' => 5000000, 'referenceMax' => 10000000,
            'deadlineStatus' => 'rolling', 'deadlineText' => 'Continuous review', 'windowStartMonth' => '2027-01', 'windowEndMonth' => '2027-06',
            'sourceData' => '{"original":"Preserved"}', 'latitude' => 0, 'longitude' => 0];
        $result = $validator->normalize(['kind' => 'funding', 'name' => 'Programme', 'data' => $data], 'w1', 'alice', members());
        foreach ($data as $key => $value) { check($result['data'][$key] === $value, 'Lost funding meaning: ' . $key); }
        foreach ([['amountMin' => 100, 'amountMax' => 5], ['referenceMin' => 30, 'referenceMax' => 10],
            ['windowStartMonth' => '2027-12', 'windowEndMonth' => '2027-01'], ['windowStartMonth' => '2027-13'], ['latitude' => 45],
            ['deadlineAt' => '2027-01-01', 'deadlineStatus' => 'rolling']] as $invalid) {
            rejects(static fn() => $validator->normalize(['kind' => 'funding', 'name' => 'Invalid', 'data' => $invalid], 'w1', 'alice', members()), 422, 'validation_failed');
        }
    },
    'phase identifiers certainty and exact local cutoff are validated' => static function (): void {
        $validator = new RecordValidator();
        $phase = ['id' => 'full', 'name' => 'Full proposal', 'dueAt' => '2027-06-10', 'dateStatus' => 'confirmed', 'time' => '17:00', 'timezone' => 'Etc/GMT-1'];
        $result = $validator->normalize(['kind' => 'funding', 'name' => 'Call', 'data' => ['deadlines' => [$phase]]], 'w1', 'alice', members());
        check($result['data']['deadlines'][0]['timezone'] === 'Etc/GMT-1', 'Timezone changed.');
        $phaseOnly = $validator->normalize(['kind' => 'funding', 'name' => 'Call', 'data' => ['deadlineStatus' => 'confirmed', 'deadlines' => [$phase]]], 'w1', 'alice', members());
        check(count($phaseOnly['data']['deadlines']) === 1, 'Authoritative phases required a duplicate scalar date.');
        rejects(static fn() => $validator->normalize(['kind' => 'funding', 'name' => 'Missing cutoff', 'data' => ['deadlineStatus' => 'confirmed', 'deadlines' => []]], 'w1', 'alice', members()), 422, 'validation_failed');
        rejects(static fn() => $validator->normalize(['kind' => 'funding', 'name' => 'Conflicting scalar', 'data' => ['deadlineStatus' => 'rolling', 'deadlineAt' => '2027-01-01', 'deadlines' => [$phase]]], 'w1', 'alice', members()), 422, 'validation_failed');
        foreach ([['id' => 'bad.id'], ['dueAt' => null], ['dueAt' => '2027-02-29'], ['dateStatus' => 'unknown'], ['timezone' => null],
            ['time' => '24:00'], ['sourceUrl' => 'javascript:alert(1)'], ['done' => 'false'],
            ['dueAt' => '2027-03-28', 'time' => '02:30', 'timezone' => 'Europe/Copenhagen']] as $change) {
            rejects(static fn() => $validator->normalize(['kind' => 'funding', 'name' => 'Invalid', 'data' => ['deadlines' => [array_replace($phase, $change)]]], 'w1', 'alice', members()), 422, 'validation_failed');
        }
        rejects(static fn() => $validator->normalize(['kind' => 'funding', 'name' => 'Duplicate', 'data' => ['deadlines' => [$phase, $phase]]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'only confirmed phase cutoffs reach Calendar with stable identities and exact timezone conversion' => static function (): void {
        $fund = record(['kind' => 'funding', 'visibility' => 'workspace', 'data' => ['deadlineAt' => '2027-06-10', 'deadlineStatus' => 'confirmed', 'nextReviewAt' => '2027-01-01', 'deadlines' => [
            ['id' => 'full', 'name' => 'Full proposal', 'dueAt' => '2027-06-10', 'dateStatus' => 'confirmed', 'time' => '17:00', 'timezone' => 'Etc/GMT-1'],
            ['id' => 'estimate', 'name' => 'Expected call', 'dueAt' => '2027-02-01', 'dateStatus' => 'provisional'],
            ['id' => 'rolling', 'name' => 'Rolling call', 'dueAt' => null, 'dateStatus' => 'rolling'],
        ]]]);
        $items = DeadlineEvents::items($fund);
        check(count($items) === 2 && isset($items['funding.full'], $items['nextReviewAt']), 'Unconfirmed cutoff became a Calendar event, or fallback duplicated a phase.');
        $ics = DeadlineEvents::ics($fund, 'funding.full', $items['funding.full'], 'https://example.invalid/');
        check(str_contains($ics, 'DTSTART:20270610T160000Z') && !str_contains($ics, 'DTEND'), 'Source CET clock converted incorrectly or gained an invented duration.');
        $fund['data']['deadlines'] = array_reverse($fund['data']['deadlines']);
        check(DeadlineEvents::items($fund)['funding.full'] === $items['funding.full'], 'Reordering changed the managed event.');
        $fund['visibility'] = 'restricted';
        check(!str_contains(DeadlineEvents::items($fund)['funding.full']['label'], 'Full proposal'), 'Private phase name leaked.');
    },
    'Deck keeps confirmed cutoffs and only valid planned starts' => static function (): void {
        $fund = record(['kind' => 'funding', 'data' => ['startAt' => '2027-05-01', 'nextReviewAt' => '2027-01-01', 'deadlines' => [
            ['id' => 'later', 'name' => 'Later phase', 'dueAt' => '2027-07-01', 'dateStatus' => 'confirmed'],
            ['id' => 'early', 'name' => 'Full proposal', 'dueAt' => '2027-06-10', 'dateStatus' => 'confirmed', 'time' => '17:00', 'timezone' => 'Europe/Copenhagen'],
        ]]]);
        $dates = DeadlineEvents::deckDates($fund);
        check($dates['startdate'] === '2027-05-01T00:00:00Z' && $dates['duedate'] === '2027-06-10T15:00:00Z', 'Deck lost the start or earliest confirmed local cutoff.');
        $fund['data']['startAt'] = '2027-08-01';
        check(DeadlineEvents::deckDates($fund)['startdate'] === null, 'Deck received a start after its cutoff.');
    },
    'initiative scoring inputs and workspace weights retain unknowns and reject invalid values' => static function (): void {
        $validator = new RecordValidator();
        $data = ['valueScore' => null, 'easeScore' => 0, 'demandScore' => 5, 'valueAmount' => 0, 'currency' => 'EUR', 'relatedId' => 'fund'];
        $item = $validator->normalize(['kind' => 'initiative', 'name' => 'Product idea', 'data' => $data], 'w1', 'alice', members());
        check($item['data']['valueScore'] === null && $item['data']['easeScore'] === 0, 'Unknown ratings became zero.');
        check(References::extract($item)[0]['id'] === 'fund', 'Initiative links bypassed canonical permission checks.');
        foreach ([['valueScore' => 6], ['easeScore' => '3'], ['fitScore' => 2.5], ['score' => 100], ['valueAmount' => 100]] as $invalid) {
            rejects(static fn() => $validator->normalize(['kind' => 'initiative', 'name' => 'Invalid', 'data' => $invalid], 'w1', 'alice', members()), 422, 'validation_failed');
        }
        $weights = $validator->settings([])['priorityWeights'];
        check(array_sum($weights) === 100, 'Default workspace weighting does not sum to 100.');
        $weights['fitScore'] = 0;
        rejects(static fn() => $validator->settings(['priorityWeights' => $weights]), 422, 'validation_failed');
    },
];
