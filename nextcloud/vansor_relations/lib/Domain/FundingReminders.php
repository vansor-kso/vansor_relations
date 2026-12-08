<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Owns one labelled DISPLAY alarm; it never creates email reminders or invitations. */
final class FundingReminders {
    public const DEFAULTS = ['enabled' => true, 'daysBefore' => 7];
    public const MARKER = 'X-VANSOR-FUNDING-REMINDER';
    private const DESCRIPTION = 'Funding deadline: review the linked Relations record.';

    /** A complete workspace setting is required when the manager changes the policy. */
    public static function normalize(mixed $value): array {
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), ['enabled', 'daysBefore']) !== []
            || !is_bool($value['enabled'] ?? null) || !is_int($value['daysBefore'] ?? null)
            || $value['daysBefore'] < 1 || $value['daysBefore'] > 365) {
            throw new ApiException(422, 'validation_failed', 'Use an enabled setting and a whole number from 1 to 365 days before the deadline.', ['field' => 'fundingReminders']);
        }
        return ['enabled' => $value['enabled'], 'daysBefore' => $value['daysBefore']];
    }

    public static function forWorkspace(array $context): array {
        return self::normalize($context['settings']['fundingReminders'] ?? self::DEFAULTS);
    }

    /** Completed or cancelled work stays visible in Calendar without an app-owned alarm. */
    public static function days(array $record, array $deadline, ?array $settings = null): ?int {
        $settings = self::normalize($settings ?? self::DEFAULTS);
        $done = ($deadline['done'] ?? false) || !empty($record['data']['completedAt'])
            || in_array($record['status'], ['completed', 'done', 'archived', 'cancelled'], true) || !empty($record['deletedAt']);
        return $record['kind'] === 'funding' && $settings['enabled'] && !$done ? $settings['daysBefore'] : null;
    }

    /** Lines used in newly created events; the trigger is relative to each exact DTSTART. */
    public static function lines(?int $days): array {
        return $days === null ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER;RELATED=START:-P' . $days . 'D',
            'DESCRIPTION:' . self::DESCRIPTION, self::MARKER . ':1', 'END:VALARM'];
    }

    /** Change only our marked alarm, preserving every unrelated alarm and property. */
    public static function apply(object $event, ?int $days): bool {
        $owned = array_values(array_filter($event->select('VALARM'), static fn(object $alarm): bool => (string)($alarm->{self::MARKER} ?? '') === '1'));
        if ($days === null && $owned === []) { return false; }
        if ($days !== null && count($owned) === 1) {
            $alarm = $owned[0];
            if ((string)$alarm->ACTION === 'DISPLAY' && (string)$alarm->TRIGGER === '-P' . $days . 'D'
                && (string)($alarm->TRIGGER['RELATED'] ?? 'START') === 'START' && (string)$alarm->DESCRIPTION === self::DESCRIPTION
                && count($alarm->children()) === 4) { return false; }
        }
        foreach ($owned as $alarm) { $event->remove($alarm); }
        if ($days !== null) {
            $alarm = $event->add('VALARM', ['ACTION' => 'DISPLAY', 'DESCRIPTION' => self::DESCRIPTION, self::MARKER => '1']);
            $alarm->add('TRIGGER', '-P' . $days . 'D', ['RELATED' => 'START']);
        }
        return true;
    }

    /** Recovery must verify alarms as well as record fields before acknowledging a write. */
    public static function alarmSignature(object $event): array {
        $signatures = [];
        foreach ($event->select('VALARM') as $alarm) {
            $properties = array_map(static fn(object $property): string => $property->serialize(), $alarm->children());
            sort($properties);
            $signatures[] = implode('', $properties);
        }
        sort($signatures);
        return $signatures;
    }
}
