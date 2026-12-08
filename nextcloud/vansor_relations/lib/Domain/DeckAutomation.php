<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

/** Limit unattended card creation to an explicitly chosen, personal task scope. */
final class DeckAutomation {
    public static function eligible(array $context, array $settings, array $record, array $connection, array $records = []): bool {
        return AccessPolicy::edits($context['role'] ?? '')
            && ($settings['deckEnabled'] ?? false) === true
            && ($settings['deckAutoLink'] ?? false) === true
            && !empty($settings['deckBoardId']) && !empty($settings['deckStackId'])
            && ($record['kind'] ?? '') === 'task'
            && ($record['ownerId'] ?? '') === $context['userId']
            && ($record['visibility'] ?? '') === 'workspace'
            && empty($record['deletedAt'])
            && !in_array($record['status'] ?? '', ['completed', 'cancelled', 'archived'], true)
            && empty($record['data']['completedAt'])
            && empty($record['data']['customFields']['deckSource'])
            && empty($connection['cardId'])
            && (empty($connection['boardId']) || !empty($connection['automatic']))
            && self::publicReferences($record, $records);
    }

    /** A public-looking child may inherit restricted access through linked records. */
    private static function publicReferences(array $record, array $records): bool {
        $queue = [$record]; $seen = [];
        for ($index = 0; $index < count($queue); $index++) {
            $current = $queue[$index];
            if (isset($seen[$current['id']])) { continue; }
            $seen[$current['id']] = true;
            foreach (References::extract($current) as $reference) {
                $parent = $records[$reference['id']] ?? null;
                if ($parent === null || $parent['visibility'] !== 'workspace' || !empty($parent['deletedAt'])) { return false; }
                $queue[] = $parent;
            }
        }
        return true;
    }
}
