<?php
declare(strict_types=1);

/** Seed repeatable fictional portfolio examples in an explicitly selected disposable browser-review workspace. */
define('OC_CONSOLE', 1);
$serverArgument = $argv[1] ?? '';
$manifest = $argv[2] ?? '';
$server = realpath($serverArgument);
$reviewServer = realpath(getenv('VANSOR_DISPOSABLE_REVIEW_ROOT') ?: '/nonexistent');
$workspaceId = $argv[3] ?? '';
$userId = $argv[4] ?? '';
if ($server === false || $reviewServer === false || $server !== $reviewServer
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

set_exception_handler(static function (Throwable $error): never {
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
});
$user = Server::get(IUserManager::class)->get($userId);
check($user !== null, 'The fixed disposable review user is unavailable.');
Server::get(IUserSession::class)->setUser($user);
Server::get(IAppManager::class)->loadApp('vansor_relations');
$context = Server::get(WorkspaceService::class)->context();
check($context['workspaceId'] === $workspaceId, 'Refuse to add fixtures to a different workspace.');
if (is_file($manifest)) {
    $previous = json_decode(file_get_contents($manifest), true, 32, JSON_THROW_ON_ERROR);
    check(($previous['server'] ?? null) === $server && ($previous['workspaceId'] ?? null) === $workspaceId
        && ($previous['userId'] ?? null) === $userId, 'The fixture manifest belongs to a different runtime or workspace.');
}
$records = Server::get(RecordService::class);
$marker = 'PORTFOLIO DEMO ALPHA13';
$note = 'Fictional portfolio review example. These ratings, dates and amounts demonstrate the interface; they are not actual product commitments, customer evidence or financial forecasts.';

/** Keep all five rating fields explicit except where the example deliberately leaves an answer unknown. */
function demoRatings(array $values): array {
    return array_combine(['valueScore', 'easeScore', 'demandScore', 'fitScore', 'confidenceScore'], $values);
}

$examples = [
    ['Example monitoring device', 'product', 6, 'planned', 'Hardware', '2027-01-26', [5, 4, 4, 5, 4], 200000, 'Prepare a fictional pilot scope and review its evidence.'],
    ['Example control module', 'product', 4, 'in-progress', 'Hardware', '2027-03-15', [4, 4, 3, 5, 4], 125000, 'Review the demonstration requirements and technical risks.'],
    ['Example management console', 'product', 5, 'evaluating', 'Hardware', '2027-02-18', [4, 3, 4, 4, 3], null, 'Validate the fictional customer assumptions before selecting a pilot.'],
    ['Example scheduling tool', 'product', 3, 'planned', 'Software', '2027-05-21', [3, 3, 3, 4, 3], 80000, 'Compare the demonstration scope with the available team capacity.'],
    ['Example report service', 'idea', 2, 'idea', 'Software', '2027-02-05', [3, 3, 2, 4, 2], null, 'Explore the problem and record the evidence for the idea.'],
    ['Example measurement device', 'idea', 1, 'idea', 'Hardware', '2027-04-09', [3, null, null, 3, null], null, 'Interview a potential user before completing the assessment.'],
    ['Unassessed example product', 'product', 2, 'evaluating', 'Hardware', '2027-03-04', [5, 3, 3, 4, null], null, 'Collect evidence for the unknown assessment answer.'],
    ['Blocked example prototype', 'product', 3, 'evaluating', 'Hardware', '2027-04-23', [5, 0, 4, 5, 3], null, 'Resolve the recorded feasibility blocker before planning delivery.'],
];
$created = 0;
$reused = 0;
$result = [];
foreach ($examples as [$name, $type, $trl, $stage, $line, $due, $values, $amount, $next]) {
    $name = '[Portfolio demo] ' . $name;
    $matches = array_values(array_filter($records->readable(), static fn(array $record): bool => $record['name'] === $name));
    check(count($matches) <= 1, 'Duplicate demo names exist; refusing to guess which record to use.');
    if ($matches !== []) {
        $record = $matches[0];
        check($record['kind'] === 'initiative' && in_array($marker, $record['tags'], true), 'A matching name does not belong to this fixture.');
        $reused++;
    } else {
        $ratings = array_filter(demoRatings($values), static fn(mixed $value): bool => $value !== null);
        $data = [
            'initiativeType' => $type, 'stage' => $stage, 'description' => $note,
            'trl' => $trl, 'targetTrl' => min(9, $trl + 2), 'trlEvidence' => 'Fictional demonstration maturity; not validated technical evidence.',
            'productLine' => $line, 'topic' => 'Fictional portfolio review',
            'startAt' => '2027-01-11', 'dueAt' => $due, 'decisionNotes' => $next,
            'customerEvidence' => 'Fictional assessment ratings only; no real customer commitment is recorded.',
            'strategicFitNotes' => 'Example rubric answer for reviewing the portfolio interface.',
            'scheduledDates' => [[
                'id' => 'demo-review', 'label' => 'Fictional product review', 'category' => 'review',
                'dueAt' => $due, 'completed' => false, 'notes' => $note,
            ]],
            ...$ratings,
        ];
        if ($amount !== null) {
            $data += ['valueAmount' => $amount, 'currency' => 'EUR', 'valueBasis' => 'Fictional revenue scenario; not a forecast', 'revenueHorizon' => '2027'];
        }
        $record = $records->create([
            'kind' => 'initiative', 'name' => $name, 'tags' => ['REVIEW EXAMPLE', $marker],
            'status' => 'active', 'priority' => 'normal', 'visibility' => 'workspace', 'data' => $data,
        ])['record'];
        $created++;
    }
    $result[] = ['id' => $record['id'], 'name' => $record['name'], 'type' => $record['data']['initiativeType']];
}
$state = ['version' => '0.1.0-alpha.13', 'fixturePolicy' => $note, 'server' => $server,
    'userId' => $userId, 'workspaceId' => $workspaceId, 'records' => $result, 'created' => $created, 'reused' => $reused];
check(file_put_contents($manifest, json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n") !== false, 'Could not save the private fixture manifest.');
chmod($manifest, 0600);
echo json_encode(['status' => 'ready', 'created' => $created, 'reused' => $reused, 'records' => count($result),
    'products' => 6, 'ideas' => 2, 'fictional' => true], JSON_PRETTY_PRINT) . "\n";
