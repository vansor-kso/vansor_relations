<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\FundingPartners;
use OCA\VansorRelations\Domain\RecordValidator;
use OCA\VansorRelations\Domain\References;

return [
    'partner needs and work plans preserve unknown values and stable cross-record identities' => static function (): void {
        $data = ['partnerNeeds' => [['id' => 'research', 'title' => 'Research partner', 'tags' => ['Research']]],
            'partnerAssignments' => [['id' => 'candidate', 'needId' => 'research', 'stakeholderId' => 'org', 'taskIds' => ['task'], 'workPlan' => "Draft methodology\nValidate assumptions"]]];
        $before = $data;
        $clean = FundingPartners::normalize($data);
        check($before === $data && FundingPartners::normalize($clean) === $clean, 'Partner normalization mutated the source or changed stable identities.');
        check($clean['partnerNeeds'][0]['minimumCount'] === 1 && $clean['partnerNeeds'][0]['required'], 'Requirement defaults are incorrect.');
        check($clean['partnerAssignments'][0]['status'] === 'suggested' && $clean['partnerAssignments'][0]['budgetAmount'] === null, 'Suggestion invented a commitment or amount.');
        $record = (new RecordValidator())->normalize(['kind' => 'funding', 'name' => 'Test consortium', 'data' => $data], 'w1', 'alice', members());
        $references = References::extract($record);
        check(count($references) === 2 && $references[0]['kind'] === ['organization', 'person'] && $references[1]['kind'] === 'task', 'Nested partner links escaped typed reference checks.');
        $remapped = References::remap($record, ['org' => 'new-org', 'task' => 'new-task', 'research' => 'should-not-change']);
        check($remapped['data']['partnerAssignments'][0]['stakeholderId'] === 'new-org' && $remapped['data']['partnerAssignments'][0]['taskIds'] === ['new-task'], 'Partner links were not remapped on transfer.');
        check($remapped['data']['partnerAssignments'][0]['needId'] === 'research' && $remapped['data']['partnerNeeds'][0]['id'] === 'research', 'Nested requirement identity was incorrectly treated as a record reference.');
    },
    'partner schema rejects invalid references inside arrays, duplicate pairs and unsupported automation metadata' => static function (): void {
        $needs = [['id' => 'research', 'title' => 'Research partner']];
        $candidate = ['id' => 'candidate', 'needId' => 'research', 'stakeholderId' => 'org'];
        foreach ([['needId' => 'missing'], ['stakeholderId' => ''], ['status' => 'emailed'], ['budgetAmount' => 100], ['budgetAmount' => -1, 'currency' => 'EUR'],
            ['effortDays' => INF], ['effortDays' => 100001], ['currency' => 'eur'], ['taskIds' => [null]], ['workPlan' => str_repeat('x', 8001)], ['sendEmail' => true]] as $invalid) {
            rejects(static fn() => FundingPartners::normalize(['partnerNeeds' => $needs, 'partnerAssignments' => [array_replace($candidate, $invalid)]]), 422, 'validation_failed');
        }
        foreach ([['minimumCount' => 0], ['minimumCount' => 1.5], ['required' => 'yes'], ['title' => ''], ['sourceUrl' => 'javascript:alert(1)'], ['sourceUrl' => 'https://secret:password@example.invalid'], ['tags' => ['']], ['tags' => array_fill(0, 31, 'tag')]] as $invalid) {
            rejects(static fn() => FundingPartners::normalize(['partnerNeeds' => [array_replace($needs[0], $invalid)]]), 422, 'validation_failed');
        }
        rejects(static fn() => FundingPartners::normalize(['partnerNeeds' => $needs, 'partnerAssignments' => [$candidate, array_replace($candidate, ['id' => 'another'])]]), 422, 'validation_failed');
        rejects(static fn() => FundingPartners::normalize(['partnerNeeds' => array_fill(0, 51, ['title' => 'Partner'])]), 422, 'validation_failed');
        $separate = FundingPartners::normalize(['partnerNeeds' => [$needs[0], ['id' => 'delivery', 'title' => 'Delivery partner']],
            'partnerAssignments' => [$candidate, array_replace($candidate, ['id' => 'delivery-candidate', 'needId' => 'delivery'])]]);
        check(count($separate['partnerAssignments']) === 2, 'The same stakeholder could not serve two distinct needs.');
    },
    'rich stakeholder capabilities remain typed optional fields on both people and organisations' => static function (): void {
        foreach (['organization', 'person'] as $kind) {
            $input = ['kind' => $kind, 'name' => 'Capability profile', 'data' => ['expertiseTags' => [' RF sensing ', 'Research'], 'sectors' => ['Maritime'], 'services' => 'Test and validation',
                'facilities' => 'Test site', 'operatingCountries' => ['Denmark'], 'fundingExperience' => 'Not yet verified', 'partnerRoles' => ['Research partner'], 'capacityNotes' => 'To be confirmed',
                'collaborationInterests' => 'Joint development', 'partnershipConstraints' => 'Check availability', 'capabilityEvidence' => 'Provided source document', 'capabilityVerifiedAt' => '2026-12-07', 'doNotContact' => true]];
            $result = (new RecordValidator())->normalize($input, 'w1', 'alice', members());
            check($result['data']['expertiseTags'] === ['RF sensing', 'Research'] && $result['data']['doNotContact'], 'Typed profile was not preserved.');
            foreach ([['bad' => 'object'], [''], [str_repeat('x', 101)], array_fill(0, 51, 'tag'), 'not-a-list'] as $invalid) {
                $input['data']['expertiseTags'] = $invalid;
                rejects(static fn() => (new RecordValidator())->normalize($input, 'w1', 'alice', members()), 422, 'validation_failed');
            }
        }
    },
];
