<?php
declare(strict_types=1);

/** Use the installed Nextcloud Sabre implementation to verify alarm changes and recovery. */
require rtrim($argv[1], '/') . '/3rdparty/autoload.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\Domain\CalendarEventMapper as Mapper;
use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\FundingReminders;

function fundingFixture(): array {
    return record(['kind' => 'funding', 'visibility' => 'workspace', 'data' => [
        'deadlines' => [['id' => 'full', 'name' => 'Full proposal', 'dueAt' => '2027-01-15', 'dateStatus' => 'confirmed'],
            ['id' => 'tentative', 'name' => 'Tentative call', 'dueAt' => '2027-02-01', 'dateStatus' => 'provisional']],
        'scheduledDates' => [['id' => 'review', 'label' => 'Internal review', 'dueAt' => '2027-01-10', 'completed' => false]],
        'applications' => [['id' => 'round1', 'name' => '2027 round', 'status' => 'submitted', 'decisionExpectedAt' => '2027-03-20',
            'scheduledDates' => [['id' => 'report', 'label' => 'Progress report', 'dueAt' => '2027-06-15T10:00:00+02:00', 'completed' => false]]]],
    ]]);
}
function fundingEvent(array $record, string $key = 'funding.full', ?array $settings = null): string {
    return DeadlineEvents::ics($record, $key, DeadlineEvents::items($record)[$key], 'https://example.invalid/funding', $settings);
}

$tests = [
    'legacy Relations alarm branding updates without changing event identity or human alarms' => function (): void {
        $calendar = Mapper::read(fundingEvent(fundingFixture()));
        $event = $calendar->VEVENT;
        $uid = (string)$event->UID;
        $legacy = 'Funding deadline: review the linked Relations record.';
        $event->VALARM->DESCRIPTION = $legacy;
        // A human alarm can use identical wording; only the durable marker grants ownership.
        $event->add('VALARM', ['ACTION' => 'DISPLAY', 'TRIGGER' => '-PT1H', 'DESCRIPTION' => $legacy]);
        check(FundingReminders::apply($event, 7), 'A managed legacy description was not updated.');
        $alarms = $event->select('VALARM');
        check(count($alarms) === 2 && (string)$event->UID === $uid, 'Renaming added an alarm or changed the event UID.');
        $owned = array_values(array_filter($alarms, static fn(object $alarm): bool => (string)($alarm->{FundingReminders::MARKER} ?? '') === '1'));
        $human = array_values(array_filter($alarms, static fn(object $alarm): bool => (string)($alarm->{FundingReminders::MARKER} ?? '') !== '1'));
        check(count($owned) === 1 && (string)$owned[0]->DESCRIPTION === 'Funding deadline: review the linked Workspace record.', 'The owned alarm still has old branding.');
        check(count($human) === 1 && (string)$human[0]->DESCRIPTION === $legacy && (string)$human[0]->TRIGGER === '-PT1H', 'Renaming rewrote an unmarked human alarm.');
        check(!FundingReminders::apply($event, 7), 'Renamed alarm is repeatedly rewritten.');
    },
    'every exact funding obligation has one display alarm without inventing provisional cutoffs' => function (): void {
        $fund = fundingFixture(); $dates = DeadlineEvents::items($fund);
        check(count($dates) === 4 && !isset($dates['funding.tentative']), 'Wrong funding dates selected.');
        foreach (array_keys($dates) as $key) {
            $event = Mapper::read(fundingEvent($fund, $key))->VEVENT;
            check(count($event->select('VALARM')) === 1 && (string)$event->VALARM->ACTION === 'DISPLAY' && (string)$event->VALARM->TRIGGER === '-P7D', 'Missing default display alarm.');
            check(!isset($event->ATTENDEE) && !isset($event->ORGANIZER), 'Reminder introduced invitation participants.');
        }
    },
    'changing the lead time updates an unchanged record event and preserves its UID' => function (): void {
        $fund = fundingFixture(); $ics = fundingEvent($fund);
        $known = ['ics' => $ics, 'recordSnapshot' => Mapper::snapshot($fund, 'funding.full')];
        $policy = ['enabled' => true, 'daysBefore' => 14];
        $updated = Mapper::desired($fund, 'funding.full', $known, fundingEvent($fund, 'funding.full', $policy), $policy);
        $event = Mapper::read($updated)->VEVENT;
        check((string)$event->VALARM->TRIGGER === '-P14D' && count($event->select('VALARM')) === 1, 'Policy changed but alarm did not.');
        check((string)$event->UID === (string)Mapper::read($ics)->VEVENT->UID, 'The policy created a new event identity.');
        check(Mapper::desired($fund, 'funding.full', ['ics' => $updated, 'recordSnapshot' => $known['recordSnapshot']], $updated, $policy) === $updated, 'Unchanged alarm was repeatedly rewritten.');
    },
    'turning reminders off removes only app-owned alarms and restores without duplicates' => function (): void {
        $fund = fundingFixture(); $calendar = Mapper::read(fundingEvent($fund));
        $calendar->VEVENT->add('VALARM', ['ACTION' => 'DISPLAY', 'TRIGGER' => '-PT1H', 'DESCRIPTION' => 'User reminder']);
        $ics = $calendar->serialize(); $snapshot = Mapper::snapshot($fund, 'funding.full');
        $off = Mapper::desired($fund, 'funding.full', ['ics' => $ics, 'recordSnapshot' => $snapshot], $ics, ['enabled' => false, 'daysBefore' => 7]);
        $event = Mapper::read($off)->VEVENT;
        check(count($event->select('VALARM')) === 1 && (string)$event->VALARM->TRIGGER === '-PT1H', 'Disabling reminders removed a user alarm.');
        $on = Mapper::desired($fund, 'funding.full', ['ics' => $off, 'recordSnapshot' => $snapshot], $off);
        check(count(Mapper::read($on)->VEVENT->select('VALARM')) === 2, 'Re-enabling lost or duplicated alarms.');
    },
    'legacy events gain their default reminder and completing dates removes it' => function (): void {
        $fund = fundingFixture(); $legacy = fundingEvent($fund, 'funding.full', ['enabled' => false, 'daysBefore' => 7]);
        $snapshot = Mapper::snapshot($fund, 'funding.full');
        $updated = Mapper::desired($fund, 'funding.full', ['ics' => $legacy, 'recordSnapshot' => $snapshot], fundingEvent($fund));
        check(count(Mapper::read($updated)->VEVENT->select('VALARM')) === 1, 'Legacy generated event did not receive default.');
        $fund['data']['deadlines'][0]['done'] = true;
        $done = Mapper::desired($fund, 'funding.full', ['ics' => $updated, 'recordSnapshot' => $snapshot], fundingEvent($fund));
        check(count(Mapper::read($done)->VEVENT->select('VALARM')) === 0, 'Completed funding phase retained an app reminder.');
    },
    'a missing or altered alarm cannot acknowledge a timed-out Calendar write' => function (): void {
        $fund = fundingFixture(); $expected = fundingEvent($fund);
        $missing = fundingEvent($fund, 'funding.full', ['enabled' => false, 'daysBefore' => 7]);
        check(!Mapper::sameWrite($missing, $expected), 'Write was acknowledged despite missing alarm.');
        check(!Mapper::sameWrite(str_replace('-P7D', '-P14D', $expected), $expected), 'Changed alarm was acknowledged.');
        check(Mapper::sameWrite(Mapper::read($expected)->serialize(), $expected), 'Equivalent Sabre serialization was not recognized.');
    },
    'funding reminders do not mutate invitations or emit email actions' => function (): void {
        $fund = fundingFixture(); $ics = fundingEvent($fund, 'funding.full', ['enabled' => false, 'daysBefore' => 7]);
        $ics = str_replace('END:VEVENT', "ATTENDEE:mailto:human@example.invalid\r\nEND:VEVENT", $ics);
        rejects(fn() => Mapper::desired($fund, 'funding.full', ['ics' => $ics, 'recordSnapshot' => Mapper::snapshot($fund, 'funding.full')], fundingEvent($fund)), 409, 'calendar_invitation_readonly');
    },
];
$checks = [];
foreach ($tests as $name => $run) { $run(); $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; }
echo json_encode(['passed' => count($checks), 'failed' => 0, 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
