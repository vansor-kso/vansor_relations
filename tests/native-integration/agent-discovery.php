<?php
declare(strict_types=1);

/** Validate installed discovery responses and authentication attributes, without HTTP or business writes. */
define('OC_CONSOLE', 1);
require rtrim($argv[1], '/') . '/lib/base.php';
require dirname(__DIR__, 2) . '/nextcloud/vansor_relations/tests/bootstrap.php';

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Controller\AgentController;
use OCP\App\IAppManager;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\Server;

Server::get(IAppManager::class)->loadApp(Application::APP_ID);
$controller = new AgentController(Application::APP_ID, Server::get(IRequest::class), Server::get(IURLGenerator::class));
$root = dirname(__DIR__, 2); $checks = [];
$passed = static function (string $name) use (&$checks): void { $checks[] = ['name' => $name, 'passed' => true]; };

$download = $controller->guide();
check($download->getStatus() === 200 && $download->render() === file_get_contents($root . '/AGENTS.md'), 'Installed guide differs from source or is not downloadable.');
check(str_contains($download->getHeaders()['Content-Disposition'] ?? '', 'AGENTS.md'), 'Guide download has no stable filename.');
$passed('The installed guide downloads byte-identically to root AGENTS.md');

$response = $controller->capabilities(); $data = $response->getData();
check($response->getStatus() === 200 && $data['appVersion'] === Application::VERSION, 'Capabilities report the wrong installed app version.');
check(str_ends_with($data['apiBase'], '/apps/vansor_relations/api/v1'), 'The API base was not generated from this installation.');
foreach (['guide' => '/agents/guide', 'capabilities' => '/agents/capabilities', 'resources' => '/agents/resources',
    'resource' => '/agents/resource', 'skill' => '/agents/skill', 'bootstrap' => '/bootstrap', 'records' => '/records',
    'access' => '/access', 'accessSearch' => '/access/search', 'accessGrants' => '/access/grants',
    'documentSettings' => '/document-workspaces/settings', 'documentSetupPreview' => '/document-workspaces/settings/preview',
    'documentSetupPrepare' => '/document-workspaces/settings/prepare', 'mailStatus' => '/integrations/mail/status'] as $name => $suffix) {
    check($data['discovery'][$name] === $data['apiBase'] . $suffix, 'A discovery route is not tied to the native API base.');
}
check(array_intersect(['records', 'workspace', 'user', 'token'], array_keys($data)) === [], 'Discovery must not expose business or credential data.');
check($data['capabilities']['autonomousAgentRunner'] === false && $data['capabilities']['mcpServer'] === false
    && $data['funding']['humanSubmissionRequiredByWorkflow'] === true, 'Capability limits were overstated.');
check($data['contractVersion'] === 6 && $data['capabilities']['publicMailApiQueryPlans'] === true
    && $data['capabilities']['indexedMailReads'] === false
    && $data['mail']['execution'] === 'client-public-ocs' && $data['mail']['serverIncludesMessages'] === false,
    'Discovery retained an obsolete server-side Mail contract.');
$passed('Capabilities contain generated native routes and explicit automation limits');

foreach (['guide', 'capabilities', 'resources', 'resource', 'skill'] as $name) {
    $method = new ReflectionMethod(AgentController::class, $name);
    check(count($method->getAttributes(NoAdminRequired::class)) === 1 && count($method->getAttributes(NoCSRFRequired::class)) === 1
        && count($method->getAttributes(PublicPage::class)) === 0, 'Read-only discovery authentication attributes are wrong.');
}
$routes = require $root . '/nextcloud/vansor_relations/appinfo/routes.php';
$agentRoutes = array_values(array_filter($routes['routes'], static fn(array $route): bool => str_starts_with($route['name'], 'agent#')));
check(count($agentRoutes) === 5 && array_unique(array_column($agentRoutes, 'verb')) === ['GET'], 'Agent discovery must contain only its five GET routes.');
$passed('Discovery retains authenticated routes with no public or mutation endpoint');

check(file_get_contents($root . '/docs/agent-capabilities.json') === file_get_contents($root . '/nextcloud/vansor_relations/docs/agent-capabilities.json'), 'Capability copies differ.');
json_decode($response->render(), true, 64, JSON_THROW_ON_ERROR);
$passed('Packaged capability copies match and the native response renders as JSON');

$indexResponse = $controller->resources(); $index = $indexResponse->getData();
check($indexResponse->getStatus() === 200 && $index['appVersion'] === Application::VERSION && $index['contractVersion'] === 6, 'Skill index is unavailable or has the wrong version.');
check($index['downloadUrl'] === $data['discovery']['skill'] && $index['resourceBase'] === $data['discovery']['resource'], 'Skill index URLs are not native discovery paths.');
check(array_intersect(['records', 'workspace', 'user', 'token'], array_keys($index)) === [], 'Resource index exposes business or credential data.');
foreach ($index['files'] as $file) {
    $download = $controller->resource($file['path']);
    $expected = file_get_contents($root . '/nextcloud/vansor_relations/docs/agent-skill/' . $file['path']);
    check($download->getStatus() === 200 && $download->render() === $expected, 'Packaged resource differs from served bytes.');
    check($download->getHeaders()['X-Content-SHA256'] === $file['sha256'] && strlen($expected) === $file['sizeBytes'], 'Resource hash or length differs from index.');
    check(($download->getHeaders()['Cache-Control'] ?? '') === 'private, no-store' && ($download->getHeaders()['X-Content-Type-Options'] ?? '') === 'nosniff', 'Resource download headers are unsafe.');
    check(str_contains($download->getHeaders()['Content-Disposition'] ?? '', 'attachment'), 'Resource should download rather than execute inline.');
    $query = []; parse_str(parse_url($file['url'], PHP_URL_QUERY) ?? '', $query);
    check(str_starts_with($file['url'], $index['resourceBase'] . '?') && ($query['path'] ?? '') === $file['path'], 'Resource URL did not preserve the exact manifest member.');
}
$passed('Every indexed resource downloads its exact bounded bytes and advertised hash');

foreach (['../AGENTS.md', '/etc/passwd', 'references/../../config.php', 'SKILL.md%00', 'manifest.json', 'not-listed.txt'] as $path) {
    $response = $controller->resource($path);
    check($response->getStatus() === 404 && $response->getData()['error']['code'] === 'agent_resource_unavailable', 'Unsafe or unlisted path was not safely rejected.');
}
$passed('Invalid resource paths fail closed without arbitrary file access');

$bundle = $controller->skill();
check($bundle->getStatus() === 200 && $bundle->render() === file_get_contents($root . '/nextcloud/vansor_relations/docs/relations-workspace-skill.zip'), 'Skill archive differs from the packaged download.');
check($bundle->getHeaders()['X-Content-SHA256'] === hash('sha256', $bundle->render()), 'Skill archive hash is incorrect.');
check($index['bundle']['sha256'] === hash('sha256', $bundle->render()) && $index['bundle']['sizeBytes'] === strlen($bundle->render()), 'Skill archive does not match the advertised manifest.');
check(str_contains($bundle->getHeaders()['Content-Disposition'] ?? '', 'relations-workspace-skill.zip'), 'Skill archive has no stable filename.');
$passed('Complete skill ZIP is an authenticated bounded attachment with an actual content hash');

$zip = new ZipArchive();
check($zip->open($root . '/nextcloud/vansor_relations/docs/relations-workspace-skill.zip') === true, 'Skill download is not a readable ZIP archive.');
check($zip->numFiles === count($index['files']), 'Skill archive contains unlisted members.');
foreach ($index['files'] as $entry) {
    $contents = $zip->getFromName($index['skillName'] . '/' . $entry['path']);
    check(is_string($contents) && strlen($contents) === $entry['sizeBytes'] && hash('sha256', $contents) === $entry['sha256'], 'ZIP and individually served skill resources diverge.');
}
$zip->close();
$passed('Portable ZIP contains exactly the same resource files and hashes as the authenticated index');

echo json_encode(['suite' => 'native-agent-discovery', 'appVersion' => Application::VERSION,
    'scope' => 'Direct controller response and route/attribute checks in real Nextcloud; not HTTP authentication acceptance.',
    'passed' => count($checks), 'failed' => 0, 'checks' => $checks, 'businessWrites' => false], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
