<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\RecordValidator;

return [
    'product maturity and market evidence survive native normalization with unknown ratings' => static function (): void {
        $validator = new RecordValidator();
        $data = ['initiativeType' => 'product', 'trl' => 4, 'targetTrl' => 7,
            'trlEvidence' => 'Example laboratory evidence', 'productLine' => 'Example hardware',
            'topic' => 'Navigation', 'technologies' => 'RF; timing', 'offeringType' => 'hardware',
            'valueAmount' => 0, 'currency' => 'EUR', 'revenueProbability' => 0, 'revenueHorizon' => '2027',
            'tamAmount' => 1200000, 'tamCurrency' => 'EUR', 'tamBasis' => 'Illustrative annual market',
            'developmentCost' => 0, 'customerEvidence' => 'No commitment yet', 'strategicFitNotes' => 'To assess',
            'marketEvidenceUrl' => 'https://example.invalid/evidence'];
        $saved = $validator->normalize(['kind' => 'initiative', 'name' => 'Fictional product', 'data' => $data], 'w1', 'alice', members());
        foreach ($data as $key => $value) check($saved['data'][$key] === $value, 'Product field changed: ' . $key);
        check(!isset($saved['data']['valueScore']), 'An unknown rating was invented.');
        $unknown = $validator->normalize(['kind' => 'initiative', 'name' => 'Unassessed', 'data' => ['trl' => null]], 'w1', 'alice', members());
        check(array_key_exists('trl', $unknown['data']) && $unknown['data']['trl'] === null, 'Unknown TRL did not survive.');
    },
    'native products reject invalid maturity missing currencies and unsafe market references' => static function (): void {
        $validator = new RecordValidator();
        foreach ([['trl' => 0], ['trl' => 10], ['trl' => 2.5], ['trl' => '4'], ['trl' => 6, 'targetTrl' => 4],
            ['revenueProbability' => -1], ['revenueProbability' => 101], ['developmentCost' => 1], ['tamAmount' => 0],
            ['tamAmount' => -1, 'tamCurrency' => 'EUR'], ['offeringType' => 'invented'],
            ['marketEvidenceUrl' => 'javascript:alert(1)']] as $data) {
            rejects(static fn() => $validator->normalize(['kind' => 'initiative', 'name' => 'Invalid', 'data' => $data], 'w1', 'alice', members()), 422, 'validation_failed');
        }
    },
    'native markers accept fixed IDs and reject markup and wrong record kinds' => static function (): void {
        $validator = new RecordValidator();
        foreach (['organization', 'person', 'site'] as $kind) {
            $data = ['mapIcon' => 'satellite', 'mapColor' => 'white'];
            if ($kind === 'site') $data['organizationId'] = 'example';
            $record = ['kind' => $kind, 'name' => 'Fictional marker', 'data' => $data];
            $saved = $validator->normalize($record, 'w1', 'alice', members());
            check($saved['data']['mapIcon'] === 'satellite' && $saved['data']['mapColor'] === 'white', 'Marker choice was lost.');
            foreach ([['mapIcon' => '<svg onload=evil()>'], ['mapColor' => 'url(javascript:evil)']] as $change) {
                $record['data'] = array_merge($data, $change);
                rejects(static fn() => $validator->normalize($record, 'w1', 'alice', members()), 422, 'validation_failed');
            }
        }
        rejects(static fn() => $validator->normalize(['kind' => 'initiative', 'name' => 'Wrong kind', 'data' => ['mapIcon' => 'satellite']], 'w1', 'alice', members()), 422, 'validation_failed');
    },
];
