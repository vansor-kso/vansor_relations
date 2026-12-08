<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\CustomFieldRules;
use OCA\VansorRelations\Domain\RecordValidator;

return [
    'expanded business schema accepts all declared typed details' => static function (): void {
        $schema = json_decode(file_get_contents(dirname(__DIR__, 2) . '/resources/detail-schema.json'), true, 64, JSON_THROW_ON_ERROR);
        $validator = new RecordValidator();
        foreach ($schema as $kind => $fields) {
            $data = match ($kind) {
                'site' => ['organizationId' => 'example'],
                'relationship' => ['sourceId' => 'a', 'targetId' => 'b'],
                default => [],
            };
            foreach ($fields as $key => $rule) {
                $data[$key] = $rule['options'][0] ?? match ($rule['type']) {
                    'integer', 'number' => $rule['min'], 'boolean' => true,
                    'currency' => 'DKK', 'email' => 'test@example.invalid',
                    'email-list' => ['test@example.invalid'], 'domain-list' => ['example.invalid'], 'text-list' => ['Capability'],
                    'url' => 'https://example.invalid/evidence', 'date' => '2026-12-07', 'month' => '2026-12', default => 'Context',
                };
            }
            if ($kind === 'funding') { $data['deadlineStatus'] = 'confirmed'; }
            $result = $validator->normalize(['kind' => $kind, 'name' => 'Typed details', 'data' => $data], 'w1', 'alice', members());
            foreach ($fields as $key => $_rule) {
                check($result['data'][$key] === $data[$key], 'Expanded field lost or coerced: ' . $kind . '.' . $key);
            }
        }
    },
    'expanded details reject coercion unsafe links and impossible review dates' => static function (): void {
        $validator = new RecordValidator();
        foreach ([['organization', 'employeeCount', '20'], ['organization', 'employeeCount', -1],
            ['organization', 'relationshipHealth', 'fabricated'], ['person', 'doNotContact', 'false'],
            ['person', 'linkedInUrl', 'https://user:pass@example.invalid'], ['person', 'secondaryEmail', 'bad'],
            ['person', 'nextReviewAt', '2026-02-31'], ['relationship', 'ownershipPercent', 101]] as [$kind, $key, $value]) {
            rejects(static fn() => $validator->normalize(['kind' => $kind, 'name' => 'Invalid', 'data' => [$key => $value]], 'w1', 'alice', members()), 422, 'validation_failed');
        }
        rejects(static fn() => $validator->normalize(['kind' => 'task', 'name' => 'Wrong kind', 'data' => ['employeeCount' => 12]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'milestone identifiers survive edits and reordering and reject duplicates' => static function (): void {
        $validator = new RecordValidator();
        $project = $validator->normalize(['kind' => 'project', 'name' => 'Project', 'data' => ['milestones' => [
            ['name' => 'First', 'dueAt' => '2026-12-12', 'done' => false],
            ['name' => 'Second', 'dueAt' => '2026-12-14', 'done' => false],
        ]]], 'w1', 'alice', members());
        $ids = array_column($project['data']['milestones'], 'id');
        check(count(array_unique($ids)) === 2, 'Milestones lack unique identifiers.');
        $edited = $project;
        $edited['data']['milestones'] = array_reverse($edited['data']['milestones']);
        $saved = $validator->normalize($edited, 'w1', 'alice', members(), $project);
        check(array_column($saved['data']['milestones'], 'id') === array_reverse($ids), 'Reordering changed the milestone identifiers.');
        $edited['data']['milestones'][1]['id'] = $edited['data']['milestones'][0]['id'];
        rejects(static fn() => $validator->normalize($edited, 'w1', 'alice', members(), $project), 422, 'validation_failed');
    },
    'custom detail definitions enforce types and required values without losing unknown columns' => static function (): void {
        $settings = ['customFields' => [
            ['key' => 'budget', 'label' => 'Budget', 'type' => 'number', 'required' => true, 'kinds' => ['organization']],
            ['key' => 'review', 'label' => 'Review', 'type' => 'date'],
        ]];
        $record = ['kind' => 'organization', 'data' => ['customFields' => ['budget' => 0, 'review' => '2026-12-07', 'source_column' => 'Retained']]];
        CustomFieldRules::assertValues($record, $settings);
        $record['data']['customFields']['budget'] = '100';
        rejects(static fn() => CustomFieldRules::assertValues($record, $settings), 422, 'validation_failed');
        unset($record['data']['customFields']['budget']);
        rejects(static fn() => CustomFieldRules::assertValues($record, $settings), 422, 'validation_failed');
        $record['kind'] = 'person';
        CustomFieldRules::assertValues($record, $settings);
    },
];
