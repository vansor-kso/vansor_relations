<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validate planning bounds without converting missing ratings into zero. */
final class InitiativeFields {
    public static function validate(array $data): void {
        if (!empty($data['startAt']) && !empty($data['endAt']) && $data['startAt'] > $data['endAt']) {
            throw new ApiException(422, 'validation_failed', 'The end date must be on or after the start date.', ['field' => 'data.endAt']);
        }
        if (isset($data['valueAmount']) && empty($data['currency'])) {
            throw new ApiException(422, 'validation_failed', 'Choose the currency for the estimated value.', ['field' => 'data.currency']);
        }
        if (isset($data['developmentCost']) && empty($data['currency'])) {
            throw new ApiException(422, 'validation_failed', 'Choose the currency for the development estimate.', ['field' => 'data.currency']);
        }
        if (isset($data['tamAmount']) && empty($data['tamCurrency'])) {
            throw new ApiException(422, 'validation_failed', 'Choose the currency for the market-size estimate.', ['field' => 'data.tamCurrency']);
        }
        if (isset($data['trl'], $data['targetTrl']) && $data['targetTrl'] < $data['trl']) {
            throw new ApiException(422, 'validation_failed', 'Target TRL must be at least the current TRL.', ['field' => 'data.targetTrl']);
        }
    }
}
