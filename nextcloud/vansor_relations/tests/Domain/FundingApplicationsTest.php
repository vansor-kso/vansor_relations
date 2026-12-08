<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\FundingApplications;
use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\RecordValidator;

return [
    'funding application decisions preserve unknown amounts and historical dates with stable nested IDs' => static function (): void {
        $input = [['name' => 'Fictional historical award', 'status' => 'awarded', 'currency' => 'EUR', 'requestedAmount' => null, 'awardedAmount' => 0,
            'scheduledDates' => [['label' => 'Report', 'dueAt' => '2027-01-15T10:00:00+01:00']], 'payments' => [['amount' => 0, 'receivedAt' => '2026-12-01']]]];
        $before = $input;
        $normalized = FundingApplications::normalize($input);
        check($input === $before, 'Normalization changed the input.');
        check($normalized[0]['requestedAmount'] === null && $normalized[0]['awardedAmount'] === 0, 'Unknown or zero amount was lost.');
        check($normalized[0]['submittedAt'] === '' && $normalized[0]['decisionAt'] === '', 'Historical dates were invented.');
        check($normalized[0]['scheduledDates'][0]['completed'] === false, 'Award completed a report.');
        check(count(array_unique([$normalized[0]['id'], $normalized[0]['scheduledDates'][0]['id'], $normalized[0]['payments'][0]['id']])) === 3, 'Nested identities missing.');
        check(FundingApplications::normalize($normalized) === $normalized, 'An existing identity changed.');
        $record = (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Example funding', 'data' => ['applications' => $input]], 'w1', 'alice', members());
        check($record['data']['applications'][0]['status'] === 'awarded', 'Application facts were not accepted by the canonical record validator.');
    },
    'funding application validation rejects invalid money dates receipts and unsupported metadata' => static function (): void {
        $base = ['id' => 'round', 'name' => 'Example round', 'currency' => 'EUR'];
        foreach ([['requestedAmount' => -1], ['requestedAmount' => INF], ['requestedAmount' => '100'], ['requestedAmount' => 1e12 + 1],
            ['currency' => '', 'requestedAmount' => 0], ['currency' => 'eur'], ['status' => 'automatic-award'],
            ['submittedAt' => '2027-02-29'], ['decisionExpectedAt' => '2027-01-01T10:00:00'],
            ['payments' => [['amount' => 10]]], ['payments' => [['receivedAt' => '2027-01-01']]],
            ['payments' => [['amount' => 10, 'receivedAt' => '2027-01-01', 'accountId' => 1]]],
            ['scheduledDates' => [['id' => 'same', 'label' => 'One', 'dueAt' => '2027-01-01'], ['id' => 'same', 'label' => 'Two', 'dueAt' => '2027-01-02']]],
            ['payments' => [['id' => 'same', 'amount' => 1, 'receivedAt' => '2027-01-01'], ['id' => 'same', 'amount' => 2, 'receivedAt' => '2027-01-02']]],
            ['sourceUrl' => 'javascript:alert(1)'], ['sourceUrl' => 'https://user:pass@example.invalid/'], ['calendarId' => 'private'],
        ] as $invalid) {
            rejects(static fn() => FundingApplications::normalize([array_replace($base, $invalid)]), 422, 'validation_failed');
        }
        rejects(static fn() => FundingApplications::normalize([$base, $base]), 422, 'validation_failed');
        rejects(static fn() => FundingApplications::normalize(array_fill(0, 51, ['name' => 'Round'])), 422, 'validation_failed');
        rejects(static fn() => FundingApplications::normalize([array_replace($base, ['payments' => array_fill(0, 101, ['amount' => 1, 'receivedAt' => '2027-01-01'])])]), 422, 'validation_failed');
        $large = array_fill(0, 20, ['name' => 'Round', 'scheduledDates' => array_fill(0, 70, ['label' => 'Report', 'dueAt' => '2027-01-01'])]);
        check(strlen(json_encode(['applications' => $large], JSON_THROW_ON_ERROR)) < 131072, 'Test must exercise expansion, not input size.');
        rejects(static fn() => (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Large', 'data' => ['applications' => $large]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'post-award named obligations stay on Calendar with stable identities and private labels' => static function (): void {
        $fund = record(['kind' => 'funding', 'visibility' => 'workspace', 'data' => ['stage' => 'awarded', 'applications' => FundingApplications::normalize([
            ['id' => 'one', 'name' => 'Example first round', 'status' => 'awarded', 'decisionExpectedAt' => '2027-01-15',
                'scheduledDates' => [['id' => 'report', 'label' => 'Financial report', 'dueAt' => '2027-03-01T10:00:00+01:00'], ['id' => 'agreement', 'label' => 'Agreement', 'dueAt' => '2027-02-01', 'completed' => true]]],
            ['id' => 'two', 'name' => 'Example second round', 'status' => 'submitted', 'scheduledDates' => [['id' => 'report', 'label' => 'Second report', 'dueAt' => '2027-04-01']]],
        ])]]);
        $dates = DeadlineEvents::items($fund);
        check(count($dates) === 4 && $dates['application:one:decision']['done'], 'Expected decision was not separately completed by the explicit award.');
        check(!$dates['application:one:date:report']['done'] && $dates['application:one:date:agreement']['done'], 'Award ignored independent date completion.');
        $ics = DeadlineEvents::ics($fund, 'application:one:date:report', $dates['application:one:date:report'], 'https://example.invalid/');
        check(str_contains($ics, 'DTSTART:20270301T090000Z') && !str_contains($ics, 'Completed:'), 'Reporting date lost its exact time or was silently completed.');
        check(!str_contains($ics, 'ATTENDEE') && !str_contains($ics, 'ORGANIZER'), 'Calendar export created an invitation.');
        $uid = DeadlineEvents::uid($fund, 'application:one:date:report');
        $fund['data']['applications'] = array_reverse($fund['data']['applications']);
        $fund['data']['applications'][1]['name'] = 'Renamed round';
        check(DeadlineEvents::uid($fund, 'application:one:date:report') === $uid, 'Reordering or renaming changed the event UID.');
        check(DeadlineEvents::deckDates($fund)['duedate'] === '2027-03-01T09:00:00Z', 'Deck did not retain the next open reporting obligation.');
        $fund['visibility'] = 'restricted';
        $private = DeadlineEvents::items($fund);
        check($private['application:one:date:report']['label'] === 'Funding application date', 'Restricted application details leaked to the Calendar label.');
        $fund['status'] = 'archived';
        check(DeadlineEvents::items($fund) === [], 'Archived funding still generated dates.');
    },
    'Calendar edits target the original nested application date without changing financial decisions' => static function (): void {
        $data = ['stage' => 'researching', 'applications' => FundingApplications::normalize([
            ['id' => 'one', 'name' => 'One', 'status' => 'awarded', 'currency' => 'EUR', 'awardedAmount' => 50, 'decisionExpectedAt' => '2027-01-01',
                'scheduledDates' => [['id' => 'report', 'label' => 'Report', 'dueAt' => '2027-02-01']]],
            ['id' => 'two', 'name' => 'Two', 'scheduledDates' => [['id' => 'report', 'label' => 'Other report', 'dueAt' => '2027-03-01']]],
        ])];
        $data['applications'] = array_reverse($data['applications']);
        $before = $data;
        $updated = FundingApplications::applyCalendarDate($data, 'application:one:date:report', '2027-02-15T10:00:00+01:00');
        check($updated['applications'][1]['scheduledDates'][0]['dueAt'] === '2027-02-15T10:00:00+01:00', 'Calendar edited the wrong round.');
        check($updated['applications'][0] === $data['applications'][0], 'Calendar modified another round.');
        check($updated['applications'][1]['status'] === 'awarded' && $updated['applications'][1]['awardedAmount'] === 50 && $updated['stage'] === 'researching', 'Calendar inferred an application decision or modified money.');
        $updated = FundingApplications::applyCalendarDate($updated, 'application:one:decision', '2027-01-20');
        check($updated['applications'][1]['decisionExpectedAt'] === '2027-01-20', 'Expected decision did not pull into its field.');
        check($data === $before, 'Calendar mapper mutated its input.');
        foreach (['application:missing:decision', 'application:two:decision', 'application:one:date:missing', 'application:one:amount'] as $key) {
            rejects(static fn() => FundingApplications::applyCalendarDate($data, $key, '2027-05-01'), 409, 'calendar_application_date_missing');
        }
    },
];
