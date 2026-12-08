<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

use OCA\VansorRelations\Exception\ApiException;

/** Validate product-only scoring definitions and stable custom 0–5 answers. */
final class ProductPriorityRubric {
    private const BUILT_INS = ['valueScore', 'easeScore', 'demandScore', 'fitScore', 'confidenceScore'];
    private const CUSTOM_KEY = '/^custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55}$/D';

    /** Preserve old product percentages when funding weights are changed independently. */
    public static function fromLegacyWeights(array $weights): array {
        $definitions = [
            ['Value to us', 'How valuable would this be for us?', ['No useful value', 'Small', 'Limited', 'Useful', 'High', 'Transformative']],
            ['Ease of delivery', 'How easy is it for us to do?', ['Not feasible', 'Very difficult', 'Difficult', 'Manageable', 'Easy', 'Ready to execute']],
            ['Customer evidence', 'Do we have a customer lined up?', ['No demand identified', 'Assumed demand', 'Interested contacts', 'Active customer discussions', 'Customer commitment', 'Signed / paying customer']],
            ['Strategic fit', 'Is this directly in our pathway?', ['Outside our direction', 'Weak fit', 'Some connection', 'Supports our direction', 'Strong fit', 'Core to our pathway']],
            ['Evidence strength', 'How sure are we about these answers?', ['Guesswork', 'Early assumptions', 'Some supporting evidence', 'Several checks', 'Strong evidence', 'Verified with relevant people']],
        ];
        $criteria = [];
        foreach (self::BUILT_INS as $index => $key) {
            $criteria[] = ['key' => $key, 'label' => $definitions[$index][0], 'question' => $definitions[$index][1],
                'weight' => $weights[$key], 'enabled' => true, 'options' => $definitions[$index][2]];
        }
        return self::normalize(['version' => 1, 'criteria' => $criteria]);
    }

    /** Null preserves the existing workspace weights until a product rubric is saved. */
    public static function normalize(mixed $value): ?array {
        if ($value === null) { return null; }
        if (!is_array($value) || array_is_list($value) || array_diff(array_keys($value), ['version', 'criteria']) !== []
            || ($value['version'] ?? null) !== 1 || !is_array($value['criteria'] ?? null) || !array_is_list($value['criteria'])
            || count($value['criteria']) < 5 || count($value['criteria']) > 12) {
            self::fail('Use scoring version 1 with all five built-in criteria and at most seven custom criteria.');
        }
        $seen = []; $criteria = []; $total = 0;
        foreach ($value['criteria'] as $index => $item) {
            $field = 'productPriorityRubric.criteria.' . $index;
            if (!is_array($item) || array_is_list($item) || array_diff(array_keys($item), ['key', 'label', 'question', 'weight', 'enabled', 'options']) !== []) {
                self::fail('Use supported scoring fields.', $field);
            }
            $key = $item['key'] ?? null;
            if (!is_string($key) || (!in_array($key, self::BUILT_INS, true) && preg_match(self::CUSTOM_KEY, $key) !== 1) || isset($seen[$key])) {
                self::fail('Every criterion needs a unique stable built-in or custom_ identifier.', $field . '.key');
            }
            $seen[$key] = true;
            $label = self::text($item['label'] ?? null, 80, $field . '.label');
            $question = self::text($item['question'] ?? null, 240, $field . '.question');
            if (!is_bool($item['enabled'] ?? null)) { self::fail('Criterion enabled must be true or false.', $field . '.enabled'); }
            $weight = $item['weight'] ?? null;
            if (!is_int($weight) || $weight < 0 || $weight > 100) { self::fail('Weights must be whole percentages between 0 and 100.', $field . '.weight'); }
            if (!is_array($item['options'] ?? null) || !array_is_list($item['options']) || count($item['options']) !== 6) {
                self::fail('Provide six rating labels, for 0 through 5.', $field . '.options');
            }
            $options = array_map(static fn(mixed $option): string => self::text($option, 80, $field . '.options'), $item['options']);
            if ($item['enabled']) { $total += $weight; }
            $criteria[] = ['key' => $key, 'label' => $label, 'question' => $question, 'weight' => $weight, 'enabled' => $item['enabled'], 'options' => $options];
        }
        if (array_diff(self::BUILT_INS, array_keys($seen)) !== []) { self::fail('Keep the five built-in criteria; disable a criterion instead of removing its identity.'); }
        if ($total !== 100) { self::fail('Enabled weights must total 100%. Adjust weights before saving.'); }
        return ['version' => 1, 'criteria' => $criteria];
    }

    /** Retain answers to retired criteria; rubric edits never erase historical input. */
    public static function ratings(mixed $value): array {
        if (!is_array($value) || ($value !== [] && array_is_list($value)) || count($value) > 32) {
            self::fail('Custom priority answers must be an object with at most 32 entries.', 'data.priorityRatings');
        }
        foreach ($value as $key => $rating) {
            if (!is_string($key) || preg_match(self::CUSTOM_KEY, $key) !== 1 || !($rating === null || (is_int($rating) && $rating >= 0 && $rating <= 5))) {
                self::fail('Use stable custom_ keys with a whole 0–5 answer or null for unknown.', 'data.priorityRatings');
            }
        }
        return $value;
    }

    private static function text(mixed $value, int $maximum, string $field): string {
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || trim($value) === '' || mb_strlen($value) > $maximum || str_contains($value, "\0")) {
            self::fail('Enter text of at most ' . $maximum . ' characters.', $field);
        }
        return trim($value);
    }

    private static function fail(string $message, string $field = 'productPriorityRubric'): never {
        throw new ApiException(422, 'validation_failed', $message, ['field' => $field]);
    }
}
