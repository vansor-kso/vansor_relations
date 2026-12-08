<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\PriorityWeights;
use OCA\VansorRelations\Domain\ProductPriorityRubric;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\WireFormat;

return [
    'product rubrics keep stable builtins and allow bounded explicit custom criteria' => static function (): void {
        $rubric = ProductPriorityRubric::fromLegacyWeights(PriorityWeights::DEFAULTS);
        check(array_column($rubric['criteria'], 'weight') === [25, 15, 20, 30, 10], 'Factory percentages changed.');
        foreach ($rubric['criteria'] as &$criterion) { $criterion['weight'] = 0; }
        unset($criterion);
        $custom = ['key' => 'custom_reuse', 'label' => 'Reuse', 'question' => 'Can we reuse our technology?', 'weight' => 100, 'enabled' => true, 'options' => ['None', 'Very low', 'Low', 'Moderate', 'High', 'Complete']];
        $rubric['criteria'][] = $custom;
        check(ProductPriorityRubric::normalize($rubric) === $rubric, 'Valid custom rubric lost information.');
        for ($index = 0; $index < 6; $index++) { $rubric['criteria'][] = array_replace($custom, ['key' => 'custom_' . $index, 'enabled' => false]); }
        check(count(ProductPriorityRubric::normalize($rubric)['criteria']) === 12, 'Supported criterion bound changed.');
        $rubric['criteria'][] = array_replace($custom, ['key' => 'custom_extra', 'enabled' => false]);
        rejects(static fn() => ProductPriorityRubric::normalize($rubric), 422, 'validation_failed');
    },
    'product rubric definitions reject invalid totals options identities and executable extensions' => static function (): void {
        $valid = ProductPriorityRubric::fromLegacyWeights(PriorityWeights::DEFAULTS);
        foreach ([['weight' => 24], ['weight' => 25.5], ['enabled' => 'false'], ['label' => ' '], ['question' => str_repeat('x', 241)],
            ['options' => ['Only one']], ['key' => '__proto__'], ['key' => 'easeScore'], ['key' => 'custom_replaces_builtin'], ['formula' => 'execute()']] as $change) {
            $invalid = $valid; $invalid['criteria'][0] = array_replace($invalid['criteria'][0], $change);
            rejects(static fn() => ProductPriorityRubric::normalize($invalid), 422, 'validation_failed');
        }
        check(ProductPriorityRubric::normalize(null) === null, 'Legacy fallback was not retained.');
    },
    'funding weight edits freeze legacy product scores while explicit product settings remain independent' => static function (): void {
        $validator = new RecordValidator();
        $legacy = ['valueScore' => 50, 'easeScore' => 10, 'demandScore' => 10, 'fitScore' => 20, 'confidenceScore' => 10];
        $next = ['valueScore' => 0, 'easeScore' => 0, 'demandScore' => 100, 'fitScore' => 0, 'confidenceScore' => 0];
        $settings = $validator->settings(['priorityWeights' => $next], ['priorityWeights' => $legacy]);
        check($settings['priorityWeights'] === $next, 'Funding weights were not saved.');
        check(array_column($settings['productPriorityRubric']['criteria'], 'weight', 'key') === $legacy, 'Product scores silently changed with funding.');
        $changed = $validator->settings(['productPriorityRubric' => ProductPriorityRubric::fromLegacyWeights(PriorityWeights::DEFAULTS)], $settings);
        check($changed['priorityWeights'] === $next, 'Product customization changed funding.');
        $fundingAgain = $validator->settings(['priorityWeights' => $legacy], $changed);
        check($fundingAgain['productPriorityRubric'] === $changed['productPriorityRubric'], 'Explicit product configuration was overwritten.');
        check($validator->settings([])['productPriorityRubric'] === null, 'New defaults should not rewrite existing product inputs.');
    },
    'custom product answers preserve unknown zero and retired values through native normalization and wire format' => static function (): void {
        $validator = new RecordValidator();
        $data = ['initiativeType' => 'product', 'valueScore' => 3, 'priorityRatings' => ['custom_reuse' => 0, 'custom_unknown' => null, 'custom_retired' => 5]];
        $record = $validator->normalize(['kind' => 'initiative', 'name' => 'Example', 'data' => $data], 'w1', 'alice', members());
        check($record['data']['priorityRatings'] === $data['priorityRatings'], 'Custom answers were lost.');
        check($record['data']['valueScore'] === 3, 'Builtin answers changed.');
        $record['data']['priorityRatings'] = [];
        check(str_contains(json_encode(WireFormat::payload($record)), '"priorityRatings":{}'), 'Empty custom answers lost object shape.');
    },
    'custom answer input rejects malformed ratings unsafe keys and unsupported record kinds' => static function (): void {
        $validator = new RecordValidator();
        foreach ([null, ['custom_bad' => '3'], ['custom_bad' => 6], ['custom_bad' => -1], ['custom_bad' => 2.5], ['custom_bad' => true], ['valueScore' => 2], ['__proto__' => 5], array_fill_keys(array_map(static fn(int $index): string => 'custom_' . $index, range(1, 33)), 1)] as $ratings) {
            rejects(static fn() => $validator->normalize(['kind' => 'initiative', 'name' => 'Invalid', 'data' => ['priorityRatings' => $ratings]], 'w1', 'alice', members()), 422, 'validation_failed');
        }
        rejects(static fn() => $validator->normalize(['kind' => 'organization', 'name' => 'Wrong section', 'data' => ['priorityRatings' => ['custom_reuse' => 3]]], 'w1', 'alice', members()), 422, 'validation_failed');
    },
];
