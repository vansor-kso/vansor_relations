<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Domain\AgentSkillPackage;
use OCA\VansorRelations\Exception\ApiException;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use OCP\IURLGenerator;

/** Authenticated, read-only discovery for model-neutral agent operating contracts. */
final class AgentController extends Controller {
    public function __construct(string $appName, IRequest $request, private IURLGenerator $urls) {
        parent::__construct($appName, $request);
    }

    /** Download the installed guide without exposing workspace records or credentials. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function guide(): DataDownloadResponse {
        $text = file_get_contents(dirname(__DIR__, 2) . '/docs/AGENTS.md');
        if ($text === false) { throw new \RuntimeException('The installed agent guide is unavailable.'); }
        $response = new DataDownloadResponse($text, 'AGENTS.md', 'text/markdown; charset=utf-8');
        $response->addHeader('Cache-Control', 'private, no-store');
        $response->addHeader('X-Content-Type-Options', 'nosniff');
        return $response;
    }

    /** Return explicit capability limits with paths generated for this installation. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function capabilities(): JSONResponse {
        $data = json_decode(file_get_contents(dirname(__DIR__, 2) . '/docs/agent-capabilities.json'), true, 64, JSON_THROW_ON_ERROR);
        $data['appVersion'] = Application::VERSION;
        $data['apiBase'] = dirname($this->urls->linkToRoute('vansor_relations.api.bootstrap'));
        $data['discovery'] = [
            'guide' => $this->urls->linkToRoute('vansor_relations.agent.guide'),
            'capabilities' => $this->urls->linkToRoute('vansor_relations.agent.capabilities'),
            'resources' => $this->urls->linkToRoute('vansor_relations.agent.resources'),
            'resource' => $this->urls->linkToRoute('vansor_relations.agent.resource'),
            'skill' => $this->urls->linkToRoute('vansor_relations.agent.skill'),
            'bootstrap' => $this->urls->linkToRoute('vansor_relations.api.bootstrap'),
            'records' => $this->urls->linkToRoute('vansor_relations.api.listRecords'),
            'access' => $this->urls->linkToRoute('vansor_relations.access.show'),
            'accessSearch' => $this->urls->linkToRoute('vansor_relations.access.search'),
            'accessGrants' => $this->urls->linkToRoute('vansor_relations.access.saveGrant'),
            'documentSettings' => $this->urls->linkToRoute('vansor_relations.documentWorkspace.settings'),
            'documentSetupPreview' => $this->urls->linkToRoute('vansor_relations.documentWorkspace.previewSetup'),
            'documentSetupPrepare' => $this->urls->linkToRoute('vansor_relations.documentWorkspace.prepareSetup'),
            'documentMigrationStatus' => $this->urls->linkToRoute('vansor_relations.documentMigration.status'),
            'documentMigrationPreview' => $this->urls->linkToRoute('vansor_relations.documentMigration.preview'),
            'documentMigrationRun' => $this->urls->linkToRoute('vansor_relations.documentMigration.run'),
            'documentMigrationStop' => $this->urls->linkToRoute('vansor_relations.documentMigration.stop'),
            'mailStatus' => $this->urls->linkToRoute('vansor_relations.mail.status'),
        ];
        return new JSONResponse($data, 200, ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']);
    }

    /** List packaged resources with exact authenticated URLs and content hashes. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function resources(): JSONResponse {
        try {
            $data = $this->package()->manifest();
            $data['appVersion'] = Application::VERSION;
            $data['resourceBase'] = $this->urls->linkToRoute('vansor_relations.agent.resource');
            $data['downloadUrl'] = $this->urls->linkToRoute('vansor_relations.agent.skill');
            foreach ($data['files'] as &$file) {
                $file['url'] = $this->urls->linkToRoute('vansor_relations.agent.resource', ['path' => $file['path']]);
            }
            unset($file);
            return new JSONResponse($data, 200, $this->headers());
        } catch (ApiException $error) { return $this->failure($error); }
    }

    /** Serve only a named manifest member, as a download rather than executable web content. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function resource(string $path = ''): DataDownloadResponse | JSONResponse {
        try {
            $file = $this->package()->resource($path);
            return $this->download($file['contents'], basename($file['path']), $file['mimeType'], $file['sha256']);
        } catch (ApiException $error) { return $this->failure($error); }
    }

    /** Download the portable skill for a separately authorised agent installation. */
    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function skill(): DataDownloadResponse | JSONResponse {
        try {
            $file = $this->package()->archive();
            return $this->download($file['contents'], $file['fileName'], 'application/zip', $file['sha256']);
        } catch (ApiException $error) { return $this->failure($error); }
    }

    private function package(): AgentSkillPackage {
        return new AgentSkillPackage(dirname(__DIR__, 2) . '/docs/agent-skill');
    }

    private function headers(): array {
        return ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff', 'Vary' => 'Cookie, Authorization'];
    }

    private function download(string $contents, string $name, string $mime, string $hash): DataDownloadResponse {
        $response = new DataDownloadResponse($contents, $name, $mime);
        foreach ($this->headers() as $key => $value) { $response->addHeader($key, $value); }
        $response->addHeader('X-Content-SHA256', $hash);
        return $response;
    }

    private function failure(ApiException $error): JSONResponse {
        return new JSONResponse($error->payload(), $error->status, $this->headers());
    }
}
