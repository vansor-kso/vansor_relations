<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Recognises the one connection mutation made by RecordService during a Calendar pull. */
final class CalendarStateGuard {
    public static function afterRecordSave(array $before, array $after): void {
        $dirty = array_replace($before, ['status' => 'pending']);
        if ($after !== $before && $after !== $dirty) {
            throw new ApiException(409, 'integration_state_changed', 'This Calendar connection changed in another request. Refresh and retry.');
        }
    }
}
