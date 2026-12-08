<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\RecordValidator;

return [
    'owner names and immutable identity are authoritative' => static function (): void {
        $validator = new RecordValidator();
        $input = ['kind' => 'organization', 'name' => ' Example ', 'ownerId' => 'alice', 'ownerName' => 'Impersonation', 'id' => 'chosen', 'revision' => 99, 'workspaceId' => 'foreign'];
        $result = $validator->normalize($input, 'w1', 'alice', members());
        check($result['name'] === 'Example' && $result['ownerName'] === 'Alice', 'Names were not normalized.');
        check($result['id'] !== 'chosen' && $result['revision'] === 1 && $result['workspaceId'] === 'w1', 'Client controlled identity.');
        rejects(static fn() => $validator->normalize(array_replace($input, ['ownerId' => 'outsider']), 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'reject invalid and one-sided coordinates' => static function (): void {
        $v = new RecordValidator();
        $input = ['kind' => 'site', 'name' => 'Office', 'data' => ['organizationId' => 'org', 'latitude' => 56, 'longitude' => 12]];
        check($v->normalize($input, 'w1', 'alice', members())['data']['latitude'] === 56, 'Valid point rejected.');
        foreach ([['latitude' => 91, 'longitude' => 12], ['latitude' => 56, 'longitude' => null], ['latitude' => '56', 'longitude' => 12], ['latitude' => 56, 'longitude' => INF]] as $coordinates) {
            $bad = array_replace($input, ['data' => array_merge($input['data'], $coordinates)]);
            rejects(static fn() => $v->normalize($bad, 'w1', 'alice', members()), 422, 'validation_failed');
        }
        $input['data']['latitude'] = null;
        $input['data']['longitude'] = null;
        check($v->normalize($input, 'w1', 'alice', members())['data']['precision'] === 'unknown', 'Unknown location was discarded.');
    },
    'dangerous links and wrong scalar types are rejected' => static function (): void {
        $v = new RecordValidator();
        foreach (['javascript:alert(1)', 'data:text/html,test', 'https://user:pass@example.org/'] as $url) {
            rejects(static fn() => $v->normalize(['kind' => 'organization', 'name' => 'x', 'data' => ['website' => $url]], 'w1', 'alice', members()), 422, 'validation_failed');
        }
        rejects(static fn() => $v->normalize(['kind' => 'organization', 'name' => 'x', 'data' => ['phone' => ['arbitrary']]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'task completion and internal notes use distinct semantics' => static function (): void {
        $v = new RecordValidator();
        $done = $v->normalize(['kind' => 'task', 'name' => 'Follow up', 'status' => 'done'], 'w1', 'alice', members());
        check($done['data']['completedAt'] !== null, 'Completed task lacks a completion timestamp.');
        $note = $v->normalize(['kind' => 'interaction', 'name' => 'Internal note'], 'w1', 'alice', members());
        check($note['data']['channel'] === 'note' && $note['data']['completed'] === false, 'Internal note masquerades as contact.');
    },
    'invalid dates and probability cannot enter records' => static function (): void {
        $v = new RecordValidator();
        rejects(static fn() => $v->normalize(['kind' => 'opportunity', 'name' => 'x', 'data' => ['probability' => 101]], 'w1', 'alice', members()), 422, 'validation_failed');
        rejects(static fn() => $v->normalize(['kind' => 'task', 'name' => 'x', 'data' => ['dueAt' => '2026-02-31']], 'w1', 'alice', members()), 422, 'validation_failed');
        rejects(static fn() => $v->normalize(['kind' => 'agreement', 'name' => 'x', 'data' => ['startAt' => '2026-12-20', 'endAt' => '2026-12-01']], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'all bundled sample records pass typed validation' => static function (): void {
        $v = new RecordValidator();
        $rows = json_decode(file_get_contents(dirname(__DIR__, 2) . '/resources/sample-records.json'), true, 512, JSON_THROW_ON_ERROR);
        foreach ($rows['records'] ?? $rows as $row) {
            $row['ownerId'] = 'alice';
            $row['allowedUserIds'] = [];
            unset($row['data']['assigneeId'], $row['data']['assigneeName']);
            $result = $v->normalize($row, 'w1', 'alice', members());
            check($result['name'] !== '', 'Sample record has no name.');
        }
    },
    'unconfigured providers and invalid field definitions are rejected' => static function (): void {
        $v = new RecordValidator();
        rejects(static fn() => $v->settings(['geocoderUrl' => 'http://127.0.0.1/']), 422, 'validation_failed');
        rejects(static fn() => $v->settings(['customFields' => [['key' => 'a', 'label' => 'A', 'type' => 'text'], ['key' => 'a', 'label' => 'B', 'type' => 'text']]]), 422, 'validation_failed');
    },
    'shared saved views preserve object bounds and unwrapped longitudes' => static function (): void {
        $v = new RecordValidator();
        $bounds = ['south' => -70, 'west' => -250, 'north' => 80, 'east' => 250];
        $r = $v->normalize(['kind' => 'view', 'name' => 'World', 'data' => ['viewType' => 'map', 'mapBounds' => $bounds, 'filters' => ['role' => 'Customer']]], 'w1', 'alice', members());
        check($r['data']['mapBounds'] === $bounds, 'Shared frontend map bounds were changed or rejected.');
        $r = $v->normalize(['kind' => 'view', 'name' => 'Legacy', 'data' => ['mapBounds' => [-20, 40, 35, 75]]], 'w1', 'alice', members());
        check($r['data']['mapBounds']['north'] === 75 && $r['data']['mapBounds']['west'] === -20, 'Legacy bounds were not converted.');
        rejects(static fn() => $v->normalize(['kind' => 'view', 'name' => 'Bad', 'data' => ['mapBounds' => ['south' => 80, 'west' => 0, 'north' => 40, 'east' => 20]]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
    'custom URL and email field definitions match the shared editor' => static function (): void {
        $v = new RecordValidator();
        $settings = $v->settings(['customFields' => [['key' => 'reference_url', 'label' => 'Reference', 'type' => 'url'], ['key' => 'billing_email', 'label' => 'Billing email', 'type' => 'email']]]);
        check(count($settings['customFields']) === 2, 'Editor field types were rejected by native settings.');
    },
];
