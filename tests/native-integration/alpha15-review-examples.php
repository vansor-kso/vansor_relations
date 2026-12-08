<?php
declare(strict_types=1);

/** Seed repeatable fictional partner examples only in an explicitly selected disposable review workspace. */
define('OC_CONSOLE', 1);
$server = realpath($argv[1] ?? '');
$reviewServer = realpath(getenv('VANSOR_DISPOSABLE_REVIEW_ROOT') ?: '/nonexistent');
$manifest = $argv[2] ?? '';
$workspaceId = $argv[3] ?? '';
$userId = $argv[4] ?? '';
if (!$server || !$reviewServer || $server !== $reviewServer
    || !is_file(dirname($server) . '/server-download.json') || $manifest === ''
    || $workspaceId === '' || $userId === '') {
    fwrite(STDERR, "Use SERVER PRIVATE_MANIFEST WORKSPACE_ID USER_ID with VANSOR_DISPOSABLE_REVIEW_ROOT set to the same disposable runtime.\n");
    exit(1);
}
$_SERVER['HTTP_X_VANSOR_WORKSPACE'] = $workspaceId;
require $server . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\App\IAppManager;
use OCP\IUserManager;
use OCP\IUserSession;
use OCP\Server;

set_exception_handler(static function (Throwable $error): never { fwrite(STDERR, $error->getMessage() . "\n"); exit(1); });
$user = Server::get(IUserManager::class)->get($userId);
check($user !== null, 'The fixed review account is unavailable.');
Server::get(IUserSession::class)->setUser($user);
Server::get(IAppManager::class)->loadApp('vansor_relations');
$context = Server::get(WorkspaceService::class)->context();
check($context['workspaceId'] === $workspaceId, 'Refuse writes in a different workspace.');
if (is_file($manifest)) {
    $before = json_decode(file_get_contents($manifest), true, 32, JSON_THROW_ON_ERROR);
    check(($before['server'] ?? '') === $server && ($before['workspaceId'] ?? '') === $workspaceId, 'Fixture manifest is for another runtime.');
}
$service = Server::get(RecordService::class);
$marker = 'PARTNER DEMO ALPHA15';
$note = 'Fictional review example only. Names, capabilities, commitments, dates and budgets demonstrate the interface; no real funding eligibility or partner agreement is asserted. No email has been sent.';
$created = 0; $reused = 0;

/** Reuse only marker-owned examples, preserving any later human edits. */
function example(RecordService $service, string $kind, string $name, array $data, array $tags = []): array {
    global $marker, $created, $reused;
    $matches = array_values(array_filter($service->readable(), static fn(array $record): bool => $record['name'] === $name));
    check(count($matches) <= 1, 'Duplicate demo names; do not guess which one to reuse.');
    if ($matches !== []) {
        $record = $matches[0];
        check($record['kind'] === $kind && (in_array($marker, $record['tags'], true) || ($kind === 'funding' && str_starts_with($record['data']['description'] ?? '', 'Fictional review example only.'))), 'Existing name is not this fixture.');
        $reused++;
        return $record;
    }
    $created++;
    return $service->create(['kind' => $kind, 'name' => $name, 'tags' => $kind === 'funding' ? $tags : [...$tags, 'REVIEW EXAMPLE', $marker],
        'status' => 'active', 'priority' => 'normal', 'visibility' => 'workspace', 'data' => $data])['record'];
}
$research = example($service, 'organization', '[Partner demo] Example Research Lab', [
    'organizationType' => 'University', 'description' => $note, 'email' => 'research@demo-lab.example.invalid',
    'expertiseTags' => ['Testing', 'Sensors', 'Validation'], 'sectors' => ['Applied research', 'Safety'],
    'services' => 'Proposed technical validation and analysis of example equipment.',
    'facilities' => 'Fictional laboratory and environmental test bench; access still needs human verification.',
    'operatingCountries' => ['Denmark', 'Sweden'], 'fundingExperience' => 'Demonstration profile only; no actual grant history supplied.',
    'partnerRoles' => ['Research partner', 'Validation lead'], 'capacityNotes' => 'An indicative 20 person-days in Q1 2027; unverified.',
    'collaborationInterests' => 'Small collaborative field trials and shared measurement methods.',
    'partnershipConstraints' => 'Human must verify legal applicant type, staff capacity and data-sharing terms.',
    'capabilityEvidence' => 'Synthetic example data created for this review. Replace with cited verified material before real use.',
    'capabilityVerifiedAt' => '2026-12-07',
], ['Testing', 'Research']);
$operator = example($service, 'organization', '[Partner demo] Example Trial Operator', [
    'organizationType' => 'Company', 'description' => $note, 'email' => 'trials@demo-operator.example.invalid',
    'sectors' => ['Field operations'], 'expertiseTags' => ['Field trials'],
    'services' => 'Potential field operations, pilot-site access and collection of observations.',
    'facilities' => 'Fictional test site and equipment; availability is unverified.',
    'operatingCountries' => ['Denmark'], 'partnerRoles' => ['Pilot operator', 'End user'],
    'capacityNotes' => 'Weather windows and crew availability need discussion with the human owner.',
    'collaborationInterests' => 'Testing practical measurement and reporting tools.',
    'partnershipConstraints' => 'Do not promise access, permits or insurance until verified.',
    'capabilityEvidence' => 'Synthetic capability profile for testing a match beyond top-level tags.',
], ['Operations']);
$restrictedContact = example($service, 'person', '[Partner demo] Alex Researcher', [
    'organizationId' => $research['id'], 'jobTitle' => 'Research liaison', 'email' => 'alex@demo-lab.example.invalid',
    'description' => $note, 'doNotContact' => true, 'expertiseTags' => ['Testing'],
    'services' => 'Fictional contact used to verify that contact restrictions remain visible.',
    'partnershipConstraints' => 'Do not contact. The human must resolve the contact restriction before outreach.',
], ['Testing']);
$needResearch = ['id' => 'research-validation', 'title' => 'Research and validation partner',
    'description' => 'Fictional role for comparing example measurements and validating the demonstration method.',
    'tags' => ['Research', 'Sensors'], 'organizationTypes' => ['University', 'Research institute'], 'countries' => ['Denmark', 'Sweden'],
    'minimumCount' => 1, 'required' => true, 'sourceUrl' => 'https://example.invalid/fictional-call'];
$needOperator = ['id' => 'field-operator', 'title' => 'Example field-trial operator',
    'description' => 'Fictional requirement for a demonstration site, practical operators and a trial report.',
    'tags' => ['Field trials'], 'minimumCount' => 1, 'required' => true];
$funding = example($service, 'funding', '[Partner demo] Example collaboration fund', [
    'description' => $note, 'stage' => 'preparing', 'eligibilityStatus' => 'needs-check',
    'amountMax' => 120000, 'currency' => 'EUR', 'city' => 'Copenhagen', 'country' => 'Denmark',
    'latitude' => 55.6761, 'longitude' => 12.5683, 'precision' => 'city', 'locationBasis' => 'representative',
    'partnerRequirements' => 'Demonstration call: research expertise and a practical trial operator. Official programme criteria still need verification.',
    'partnerNeeds' => [$needResearch, $needOperator],
    'partnerAssignments' => [
        ['id' => 'research-candidate', 'needId' => 'research-validation', 'stakeholderId' => $research['id'],
            'status' => 'shortlisted', 'role' => 'Validation lead', 'matchReason' => 'Shared research/testing tags and a proposed measurement-validation capability.',
            'evidence' => $note, 'workPlan' => 'Draft validation protocol; agree baseline measurements; review the field-trial data with the operator.',
            'deliverables' => 'Test protocol, comparison dataset and short validation report.', 'budgetAmount' => 18000, 'currency' => 'EUR', 'effortDays' => 20,
            'notes' => 'Estimate only. A human must confirm capacity, funding eligibility and commitment.'],
        ['id' => 'operator-candidate', 'needId' => 'field-operator', 'stakeholderId' => $operator['id'],
            'status' => 'confirmed', 'role' => 'Pilot operator', 'matchReason' => 'Capability-profile example: field operations and pilot-site access; no shared top-level funding tag.',
            'evidence' => 'Fictional confirmed status solely to demonstrate the coverage counter. No real agreement exists.',
            'workPlan' => 'Prepare site constraints; support field measurements; review usability and safety observations.',
            'deliverables' => 'Site plan, field log and pilot feedback report.', 'budgetAmount' => 12000, 'currency' => 'EUR', 'effortDays' => 12],
    ],
    'deadlines' => [['id' => 'full-proposal', 'name' => 'Fictional proposal cutoff', 'dueAt' => '2027-02-26', 'dateStatus' => 'confirmed', 'done' => false]],
    'applications' => [['id' => 'demo-round-2027', 'name' => 'Fictional collaboration proposal', 'status' => 'draft', 'currency' => 'EUR', 'requestedAmount' => 85000,
        'scheduledDates' => [['id' => 'partner-review', 'label' => 'Human review of partner commitments', 'dueAt' => '2027-02-19', 'category' => 'review', 'completed' => false, 'notes' => $note]]]],
], ['Testing']);
$task = example($service, 'task', '[Partner demo] Review research partner contribution', [
    'relatedId' => $funding['id'], 'relatedIds' => [$research['id']], 'description' => $note . "\nPrepare a draft role/work-package description. A human handles outreach; do not send email.",
    'startAt' => '2027-01-11', 'dueAt' => '2027-02-12', 'assigneeId' => $userId,
], ['Testing']);
$fresh = $service->fresh($funding['id']);
$assignment = array_search('research-candidate', array_column($fresh['data']['partnerAssignments'], 'id'), true);
check($assignment !== false, 'Example assignment was removed; inspect human changes instead of recreating it.');
if (!in_array($task['id'], $fresh['data']['partnerAssignments'][$assignment]['taskIds'], true)) {
    $fresh['data']['partnerAssignments'][$assignment]['taskIds'][] = $task['id'];
    $funding = $service->update($fresh['id'], $fresh)['record'];
}
$readback = $service->fresh($funding['id']);
check(count($readback['data']['partnerNeeds']) >= 2, 'Partner requirements were not retained.');
check(count($readback['data']['partnerAssignments']) >= 2, 'Partner assignments were not retained.');
check($service->fresh($research['id'])['data']['operatingCountries'] === ['Denmark', 'Sweden'], 'Rich profile list was not retained.');
check(in_array($task['id'], $readback['data']['partnerAssignments'][$assignment]['taskIds'], true), 'Canonical partner task link is missing.');
$result = ['server' => $server, 'workspaceId' => $workspaceId, 'userId' => $userId, 'version' => '0.1.0-alpha.15',
    'fixturePolicy' => $note, 'fundingId' => $funding['id'], 'researchId' => $research['id'], 'operatorId' => $operator['id'],
    'doNotContactId' => $restrictedContact['id'], 'taskId' => $task['id'], 'created' => $created, 'reused' => $reused];
check(file_put_contents($manifest, json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n") !== false, 'Cannot save private fixture manifest.');
chmod($manifest, 0600);
echo json_encode(['status' => 'ready', 'created' => $created, 'reused' => $reused, 'readbackChecks' => 4, 'fictional' => true, 'emailsSent' => 0], JSON_PRETTY_PRINT) . "\n";
