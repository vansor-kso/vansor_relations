<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validates the small set of task fields shared with a Deck card. */
final class DeckSnapshot {
    public const FIELDS = ['title', 'description', 'startdate', 'duedate', 'done', 'tags', 'assignees'];

    public static function normalize(mixed $value): array {
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), self::FIELDS)) {
            throw new ApiException(422, 'invalid_deck_snapshot', 'Deck task fields are invalid. Reload the selected card.');
        }
        $result = [];
        foreach (['title' => 255, 'description' => 30000] as $key => $limit) {
            if (!is_string($value[$key] ?? null) || mb_strlen($value[$key]) > $limit || ($key === 'title' && trim($value[$key]) === '')) {
                throw new ApiException(422, 'invalid_deck_snapshot', 'The Deck title or description exceeds the supported task limits.');
            }
            $result[$key] = $value[$key];
        }
        foreach (['startdate', 'duedate'] as $key) {
            $result[$key] = self::date($value[$key] ?? null);
        }
        if (!is_bool($value['done'] ?? null)) {
            throw new ApiException(422, 'invalid_deck_snapshot', 'Deck completion must be true or false.');
        }
        $result['done'] = $value['done'];
        $result['tags'] = self::strings($value['tags'] ?? [], 80, 100);
        $result['assignees'] = self::strings($value['assignees'] ?? [], 250, 64);
        return $result;
    }

    public static function task(array $record): array {
        $data = $record['data'];
        return ['title' => $record['name'], 'description' => $data['description'] ?? '',
            'startdate' => self::date($data['startAt'] ?? null), 'duedate' => self::date($data['dueAt'] ?? null),
            'done' => $record['status'] === 'completed' || !empty($data['completedAt']),
            'tags' => self::strings($record['tags'], 80, 100),
            'assignees' => self::strings(array_values(array_filter([$data['assigneeId'] ?? '', ...($data['assigneeIds'] ?? [])])), 250, 64)];
    }

    /** Update only task fields; ownership, access and record relationships stay local. */
    public static function apply(array $record, array $remote, array $members): array {
        $ids = array_column($members, 'userId');
        $assigned = array_values(array_intersect($remote['assignees'], $ids));
        $record['name'] = $remote['title'];
        $record['tags'] = $remote['tags'];
        $record['status'] = $remote['done'] ? 'completed' : 'open';
        $record['data'] = array_replace($record['data'], ['description' => $remote['description'],
            'startAt' => self::applyDate($record['data']['startAt'] ?? null, $remote['startdate']),
            'dueAt' => self::applyDate($record['data']['dueAt'] ?? null, $remote['duedate']),
            'completedAt' => $remote['done'] ? ($record['data']['completedAt'] ?? Ids::now()) : null,
            'assigneeIds' => $assigned, 'assigneeId' => $assigned[0] ?? '', 'assigneeName' => '']);
        return $record;
    }

    /** Equal instants retain local all-day precision and explicit timezone spelling. */
    private static function applyDate(?string $local, ?string $remote): ?string {
        return self::date($local) === self::date($remote) ? $local : $remote;
    }

    private static function date(mixed $value): ?string {
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2}))?$/', $value) !== 1) {
            throw new ApiException(422, 'invalid_deck_date', 'Deck dates must use an ISO date or an explicit timezone.');
        }
        try {
            $date = new \DateTimeImmutable($value, new \DateTimeZone('UTC'));
        } catch (\Exception) {
            throw new ApiException(422, 'invalid_deck_date', 'The Deck date is invalid.');
        }
        return $date->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
    }

    private static function strings(mixed $values, int $count, int $length): array {
        if (!is_array($values) || !array_is_list($values) || count($values) > $count) {
            throw new ApiException(422, 'invalid_deck_list', 'The Deck labels or assignees exceed the supported task limits.');
        }
        foreach ($values as $value) {
            if (!is_string($value) || trim($value) === '' || mb_strlen($value) > $length || preg_match('/[\x00-\x1f\x7f]/', $value)) {
                throw new ApiException(422, 'invalid_deck_list', 'Deck labels and user identifiers must be valid text.');
            }
        }
        $values = array_values(array_unique(array_map('trim', $values)));
        sort($values, SORT_STRING);
        return $values;
    }
}
