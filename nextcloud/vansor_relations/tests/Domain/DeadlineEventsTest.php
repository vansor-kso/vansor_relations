<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\DeadlineEvents;

return [
    'calendar dates use stable identities and exclude private notes and invitations' => static function (): void {
        $task = record(['kind' => 'task', 'name' => "Secret, meeting\nname", 'data' => ['dueAt' => '2026-12-10', 'notes' => 'DO NOT EXPORT']]);
        $event = DeadlineEvents::items($task)['dueAt'];
        $ics = DeadlineEvents::ics($task, 'dueAt', $event, 'https://example.invalid/apps/vansor_relations/#map/r1');
        check(str_contains($ics, 'DTSTART;VALUE=DATE:20261210') && str_contains($ics, 'DTEND;VALUE=DATE:20261211'), 'All-day deadline shifted.');
        check(!str_contains($ics, 'Secret') && !str_contains($ics, 'DO NOT EXPORT') && !str_contains($ics, 'ATTENDEE') && !str_contains($ics, 'ORGANIZER'), 'Calendar exposed private data or scheduling recipients.');
        $task['data']['dueAt'] = '2027-01-03';
        check(DeadlineEvents::uid($task, 'dueAt') === DeadlineEvents::uid(record(['kind' => 'task']), 'dueAt'), 'Changing a due date changed its stable UID.');
    },
    'agreement notice uses renewal or end date and milestone identities survive reordering' => static function (): void {
        $agreement = record(['kind' => 'agreement', 'data' => ['endAt' => '2027-03-01', 'noticeDays' => 30]]);
        check(DeadlineEvents::items($agreement)['noticeAt']['date'] === '2027-01-30', 'Notice did not fall back to agreement end.');
        $agreement['data']['renewalAt'] = '2027-04-01';
        check(DeadlineEvents::items($agreement)['noticeAt']['date'] === '2027-03-02', 'Renewal must take precedence.');
        $project = record(['kind' => 'project', 'visibility' => 'workspace', 'data' => ['milestones' => [
            ['id' => 'first', 'name' => 'Design accepted', 'dueAt' => '2026-12-10', 'done' => false],
            ['id' => 'second', 'name' => 'Launch', 'dueAt' => '2026-12-12', 'done' => true],
        ]]]);
        $before = DeadlineEvents::items($project);
        $project['data']['milestones'] = array_reverse($project['data']['milestones']);
        $after = DeadlineEvents::items($project);
        check($before['milestone.first'] === $after['milestone.first'], 'Reordering changed milestone identity.');
        check(str_contains($after['milestone.first']['label'], 'Design accepted'), 'Milestone title was lost.');
        $project['visibility'] = 'restricted';
        check(!str_contains(DeadlineEvents::items($project)['milestone.first']['label'], 'Design accepted'), 'Restricted milestone title leaked.');
    },
    'resolved opportunity and project deadlines carry completion and archived dates are removed' => static function (): void {
        foreach (['won', 'lost'] as $stage) {
            $opportunity = record(['kind' => 'opportunity', 'data' => ['stage' => $stage, 'expectedCloseAt' => '2026-12-10']]);
            $ics = DeadlineEvents::ics($opportunity, 'expectedCloseAt', DeadlineEvents::items($opportunity)['expectedCloseAt'], 'https://example.invalid/');
            check(str_contains($ics, 'SUMMARY:Completed:'), 'Closed opportunity remained active.');
        }
        $project = record(['kind' => 'project', 'data' => ['deliveryStatus' => 'completed', 'endAt' => '2026-12-10']]);
        check(str_contains(DeadlineEvents::ics($project, 'endAt', DeadlineEvents::items($project)['endAt'], 'https://example.invalid/'), 'SUMMARY:Completed:'), 'Completed delivery remained active.');
        $project['status'] = 'archived';
        check(DeadlineEvents::items($project) === [], 'Archived source retained deadlines.');
    },
];
