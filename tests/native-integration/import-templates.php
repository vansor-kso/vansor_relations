<?php
declare(strict_types=1);

/** Validate frontend-planned template batches with the native PHP record domain. */
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\References;

if ($argc < 2) {
    fwrite(STDERR, "Usage: php import-templates.php planned-batches.json\n");
    exit(2);
}
$batches = json_decode(file_get_contents($argv[1]), true, 64, JSON_THROW_ON_ERROR);
$validator = new RecordValidator();
$checks = [];
$count = 0;
$preserved = ['applications' => 0, 'applicationDates' => 0, 'payments' => 0, 'mailLists' => 0, 'mailFlags' => 0, 'documentChecklists' => 0, 'partnerNeeds' => 0, 'partnerAssignments' => 0, 'capabilityProfiles' => 0];

/** Compare complete nested facts while ignoring associative JSON property order. */
function canonicalTemplateValue(mixed $value): mixed {
    if (!is_array($value)) { return $value; }
    foreach ($value as $key => $child) { $value[$key] = canonicalTemplateValue($child); }
    if (!array_is_list($value)) { ksort($value); }
    return $value;
}

foreach ($batches as $batch) {
    $ids = array_column($batch['records'], 'id');
    foreach ($batch['records'] as $input) {
        $record = $validator->normalize($input, 'template-test', 'alice', members(), null, $input['id']);
        foreach (References::extract($record) as $reference) {
            check(in_array($reference['id'], $ids, true), 'Unresolved template reference in ' . $batch['name']);
        }
        foreach (['trl', 'targetTrl', 'tamAmount', 'revenueProbability', 'mapIcon', 'mapColor', 'technologies'] as $field) {
            if (array_key_exists($field, $input['data'])) check($record['data'][$field] === $input['data'][$field], 'Changed template field ' . $field);
        }
        if (isset($input['data']['scheduledDates'])) check(count($record['data']['scheduledDates']) === count($input['data']['scheduledDates']), 'Lost named date');
        foreach (['applications', 'mailAddresses', 'mailDomains', 'mailTrackingEnabled', 'mailIncludeContactAddresses', 'documentChecklist', 'partnerNeeds', 'partnerAssignments', 'expertiseTags', 'operatingCountries', 'partnerRoles', 'capabilityEvidence'] as $field) {
            if (!array_key_exists($field, $input['data'])) { continue; }
            check(canonicalTemplateValue($record['data'][$field]) === canonicalTemplateValue($input['data'][$field]), 'Changed canonical template field ' . $field . ' in ' . $batch['name']);
            if (in_array($field, ['mailAddresses', 'mailDomains'], true)) { $preserved['mailLists']++; }
            if (in_array($field, ['mailTrackingEnabled', 'mailIncludeContactAddresses'], true)) { $preserved['mailFlags']++; }
            if ($field === 'documentChecklist') { $preserved['documentChecklists']++; }
            if (in_array($field, ['partnerNeeds', 'partnerAssignments'], true)) { $preserved[$field] += count($input['data'][$field]); }
            if ($field === 'expertiseTags') { $preserved['capabilityProfiles']++; }
        }
        foreach ($input['data']['applications'] ?? [] as $application) {
            check(!empty($application['id']), 'Planned application needs a supplied stable ID.');
            $preserved['applications']++;
            foreach (['scheduledDates' => 'applicationDates', 'payments' => 'payments'] as $field => $counter) {
                foreach ($application[$field] ?? [] as $entry) {
                    check(!empty($entry['id']), 'Planned nested ' . $field . ' entry needs a supplied stable ID.');
                    $preserved[$counter]++;
                }
            }
        }
        $count++;
    }
    $checks[] = ['name' => $batch['name'], 'records' => count($batch['records']), 'passed' => true];
}
echo json_encode(['suite' => 'native-import-template-domain', 'batches' => count($batches), 'records' => $count, 'failed' => 0, 'preserved' => $preserved, 'checks' => $checks], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
