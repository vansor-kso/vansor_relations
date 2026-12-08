<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validate untrusted pagination independently of Mail availability. */
final class MailPage {
    public static function options(int $limit, string $direction, ?int $accountId, string $cursor): array {
        if ($limit < 1 || $limit > 100 || !in_array($direction, ['both', 'received', 'sent'], true)
            || ($accountId !== null && $accountId < 1)) {
            throw new ApiException(422, 'mail_query_invalid', 'Choose 1–100 messages and a supported direction/account.');
        }
        $position = null;
        if ($cursor !== '') {
            if (preg_match('/^([0-9]{1,11}):([1-9][0-9]{0,17})$/D', $cursor, $parts) !== 1) {
                throw new ApiException(422, 'mail_cursor_invalid', 'Reload the first page of matching emails.');
            }
            $position = [(int)$parts[1], (int)$parts[2]];
        }
        return ['limit' => $limit, 'direction' => $direction, 'accountId' => $accountId, 'cursor' => $position];
    }
}
