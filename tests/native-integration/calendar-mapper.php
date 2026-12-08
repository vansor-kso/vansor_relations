<?php
declare(strict_types=1);

/** Run with the installed Nextcloud root to use its exact Sabre iCalendar dependency. */
require rtrim($argv[1], '/') . '/3rdparty/autoload.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\Domain\CalendarEventMapper as Mapper;
use OCA\VansorRelations\Domain\CalendarStateGuard;
use OCA\VansorRelations\Domain\DeadlineEvents;

function fixture(string $extra = ''): string {
    return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//EN\r\nBEGIN:VEVENT\r\nUID:stable-event@example.invalid\r\nDTSTART;TZID=Europe/Copenhagen:20270115T100000\r\nDTEND;TZID=Europe/Copenhagen:20270115T113000\r\nSUMMARY:Partner meeting\r\nDESCRIPTION:Bring proposal\r\nCATEGORIES:Research,Partner\r\n" . $extra . "END:VEVENT\r\nEND:VCALENDAR\r\n";
}

$checks = [];
$tests = [
    'timezone and event duration survive import' => function (): void {
        $fields = Mapper::fields(fixture());
        check($fields['start'] === '2027-01-15T10:00:00+01:00' && $fields['end'] === '2027-01-15T11:30:00+01:00', 'Timed import lost its offset or duration.');
        check($fields['timezone'] === 'Europe/Copenhagen' && !$fields['allDay'], 'Timezone or event mode changed.');
        check($fields['tags'] === ['Partner', 'Research'], 'Categories were not mapped.');
    },
    'an imported task keeps its identity and unrelated record fields' => function (): void {
        $task = record(['kind' => 'task', 'data' => ['relatedId' => 'stakeholder-1', 'assigneeId' => 'alice', 'description' => 'old']]);
        $updated = Mapper::apply($task, 'dueAt', fixture(), true);
        check($updated['id'] === $task['id'] && $updated['data']['relatedId'] === 'stakeholder-1' && $updated['data']['assigneeId'] === 'alice', 'Import replaced unrelated fields.');
        check($updated['name'] === 'Partner meeting' && $updated['data']['dueAt'] === '2027-01-15T10:00:00+01:00', 'Calendar title/date were not pulled.');
    },
    'push retains UID timezone and alarm without duplicates' => function (): void {
        $ics = fixture("BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nDESCRIPTION:Reminder\r\nEND:VALARM\r\n");
        $task = Mapper::apply(record(['kind' => 'task']), 'dueAt', $ics, true);
        $known = ['ics' => $ics, 'imported' => true, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt', true)];
        $task['name'] = 'Updated meeting'; $task['data']['dueAt'] = '2027-06-15T08:00:00Z'; $task['data']['endAt'] = '2027-06-15T09:30:00Z';
        $changed = Mapper::desired($task, 'dueAt', $known, $ics);
        $fields = Mapper::fields($changed);
        check($fields['uid'] === 'stable-event@example.invalid' && $fields['start'] === '2027-06-15T10:00:00+02:00', 'UID or summertime timezone changed.');
        check(str_contains($changed, 'BEGIN:VALARM') && substr_count($changed, 'BEGIN:VEVENT') === 1, 'Alarm lost or event duplicated.');
    },
    'unchanged imported event is byte-preserved' => function (): void {
        $task = Mapper::apply(record(['kind' => 'task']), 'dueAt', fixture(), true);
        check(Mapper::desired($task, 'dueAt', ['ics' => fixture(), 'imported' => true, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt', true)], fixture()) === fixture(), 'Unchanged ICS was rewritten.');
    },
    'recurring series cannot be flattened' => function (): void {
        rejects(fn() => Mapper::fields(fixture("RRULE:FREQ=WEEKLY\r\n")), 422, 'calendar_series_unsupported');
    },
    'invitation edits do not send attendee updates' => function (): void {
        $ics = fixture("ATTENDEE:mailto:example@example.invalid\r\nORGANIZER:mailto:owner@example.invalid\r\n");
        $task = Mapper::apply(record(['kind' => 'task']), 'dueAt', $ics, true);
        $known = ['ics' => $ics, 'imported' => true, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt', true)];
        $task['name'] = 'Changed locally';
        rejects(fn() => Mapper::desired($task, 'dueAt', $known, $ics), 409, 'calendar_invitation_readonly');
    },
    'funding calendar moves retain the correct phase and local cutoff zone' => function (): void {
        $fund = record(['kind' => 'funding', 'data' => ['deadlines' => [['id' => 'p1', 'name' => 'Full proposal', 'dueAt' => '2027-01-15', 'time' => '12:00', 'timezone' => 'Europe/Stockholm', 'dateStatus' => 'confirmed']]]]);
        $ics = str_replace(['DTSTART;TZID=Europe/Copenhagen:20270115T100000', 'DTEND;TZID=Europe/Copenhagen:20270115T113000'], ['DTSTART:20270120T173000Z', 'DTEND:20270120T183000Z'], fixture());
        $updated = Mapper::apply($fund, 'funding.p1', $ics);
        $phase = $updated['data']['deadlines'][0];
        check($phase['id'] === 'p1' && $phase['dueAt'] === '2027-01-20' && $phase['time'] === '18:30' && $phase['timezone'] === 'Europe/Stockholm', 'Wrong funding phase or cutoff conversion.');
    },
    'new timed deadlines remain timed across UTC midnight' => function (): void {
        $task = record(['kind' => 'task', 'data' => ['dueAt' => '2027-01-01T00:30:00+01:00', 'endAt' => '2027-01-01T01:30:00+01:00']]);
        $deadline = DeadlineEvents::items($task)['dueAt'];
        $ics = DeadlineEvents::ics($task, 'dueAt', $deadline, 'https://example.invalid/record');
        check(str_contains($ics, 'DTSTART:20261231T233000Z') && str_contains($ics, 'DTEND:20270101T003000Z') && !str_contains($ics, 'VALUE=DATE'), 'Timed task became an all-day reminder.');
    },
    'restricting a connected deadline removes the former public title' => function (): void {
        $task = record(['kind' => 'task', 'visibility' => 'workspace', 'name' => 'Sensitive partner', 'data' => ['dueAt' => '2027-01-15']]);
        $ics = DeadlineEvents::ics($task, 'dueAt', DeadlineEvents::items($task)['dueAt'], 'https://example.invalid/record');
        $known = ['ics' => $ics, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt')];
        $task['visibility'] = 'restricted';
        $changed = Mapper::desired($task, 'dueAt', $known, DeadlineEvents::ics($task, 'dueAt', DeadlineEvents::items($task)['dueAt'], 'https://example.invalid/record'));
        check(!str_contains($changed, 'Sensitive partner') && str_contains($changed, 'Private Relations deadline'), 'Former public summary remained visible.');
    },
    'completion and reopening update generated summaries and imported task status' => function (): void {
        $task = record(['kind' => 'task', 'visibility' => 'workspace', 'status' => 'open', 'data' => ['dueAt' => '2027-01-15']]);
        $ics = DeadlineEvents::ics($task, 'dueAt', DeadlineEvents::items($task)['dueAt'], 'https://example.invalid/record');
        $known = ['ics' => $ics, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt')];
        $task['status'] = 'completed';
        $done = Mapper::desired($task, 'dueAt', $known, DeadlineEvents::ics($task, 'dueAt', DeadlineEvents::items($task)['dueAt'], 'https://example.invalid/record'));
        check(str_contains($done, 'SUMMARY:Completed:'), 'Completion was missing from the generated event.');
        $known = ['ics' => $done, 'recordSnapshot' => Mapper::snapshot($task, 'dueAt')]; $task['status'] = 'open';
        $reopened = Mapper::desired($task, 'dueAt', $known, $ics);
        check(!str_contains($reopened, 'SUMMARY:Completed:'), 'Reopened event remained marked completed.');
        $task['status'] = 'completed'; $task['data']['completedAt'] = '2027-01-01T10:00:00Z';
        $pulled = Mapper::apply($task, 'dueAt', fixture(), true);
        check($pulled['status'] === 'open' && $pulled['data']['completedAt'] === null, 'Remote reopening did not reopen the imported task.');
    },
    'record-save rebasing cannot erase a concurrent disconnect or newer acknowledgement' => function (): void {
        $before = ['status' => 'synced', 'events' => ['a' => ['etag' => 'old']], 'pending' => []];
        CalendarStateGuard::afterRecordSave($before, $before);
        CalendarStateGuard::afterRecordSave($before, array_replace($before, ['status' => 'pending']));
        rejects(fn() => CalendarStateGuard::afterRecordSave($before, array_replace($before, ['suppressed' => true, 'events' => []])), 409, 'integration_state_changed');
        rejects(fn() => CalendarStateGuard::afterRecordSave($before, array_replace($before, ['events' => ['a' => ['etag' => 'new']]])), 409, 'integration_state_changed');
        rejects(fn() => CalendarStateGuard::afterRecordSave($before, array_replace($before, ['pending' => ['new-operation']])), 409, 'integration_state_changed');
    },
];
foreach ($tests as $name => $run) { $run(); $checks[] = ['name' => $name, 'passed' => true]; echo "PASS $name\n"; }
echo json_encode(['passed' => count($checks), 'failed' => 0, 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
