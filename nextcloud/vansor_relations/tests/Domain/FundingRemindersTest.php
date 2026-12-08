<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\FundingReminders;
use OCA\VansorRelations\Domain\DeadlineEvents;
use OCA\VansorRelations\Domain\RecordValidator;

return [
    'funding reminder settings have native defaults and strict bounded days' => function (): void {
        check((new RecordValidator())->settings([])['fundingReminders'] === ['enabled' => true, 'daysBefore' => 7], 'Default reminder policy changed.');
        check(FundingReminders::normalize(['enabled' => false, 'daysBefore' => 30]) === ['enabled' => false, 'daysBefore' => 30], 'Disabled policy lost its lead time.');
        foreach ([null, [], ['enabled' => 'true', 'daysBefore' => 7], ['enabled' => true, 'daysBefore' => 0], ['enabled' => true, 'daysBefore' => 366], ['enabled' => true, 'daysBefore' => 1.5], ['enabled' => true, 'daysBefore' => 7, 'channel' => 'email']] as $invalid) {
            rejects(fn() => FundingReminders::normalize($invalid), 422, 'validation_failed');
        }
    },
    'funding reminders apply per date and never to completed work or other kinds' => function (): void {
        $funding = record(['kind' => 'funding']);
        check(FundingReminders::days($funding, []) === 7, 'The default should remind seven days before.');
        check(FundingReminders::days($funding, [], ['enabled' => true, 'daysBefore' => 14]) === 14, 'Configured lead time ignored.');
        check(FundingReminders::days($funding, ['done' => true]) === null, 'Completed date has a reminder.');
        check(FundingReminders::days(array_replace($funding, ['status' => 'completed']), []) === null, 'Completed funding has a reminder.');
        check(FundingReminders::days($funding, [], ['enabled' => false, 'daysBefore' => 7]) === null, 'Disabled reminders persisted.');
        check(FundingReminders::days(record(['kind' => 'task']), []) === null, 'Non-funding alarm was added.');
    },
    'generated funding events are display-only and retain exact all-day or timed starts' => function (): void {
        $funding = record(['kind' => 'funding']);
        foreach ([['date' => '2027-01-15', 'label' => 'Proposal'], ['date' => '2027-01-15', 'label' => 'Proposal', 'instant' => '2027-01-15T11:00:00Z']] as $date) {
            $ics = DeadlineEvents::ics($funding, 'phase1', $date, 'https://example.invalid/record');
            check(substr_count($ics, 'BEGIN:VALARM') === 1 && str_contains($ics, 'TRIGGER;RELATED=START:-P7D'), 'Missing one managed alarm.');
            check(str_contains($ics, 'ACTION:DISPLAY') && !str_contains($ics, 'ACTION:EMAIL') && !str_contains($ics, 'ATTENDEE'), 'Alarm can send messages.');
            check(str_contains($ics, isset($date['instant']) ? 'DTSTART:20270115T110000Z' : 'DTSTART;VALUE=DATE:20270115'), 'The deadline precision changed.');
        }
    },
];
