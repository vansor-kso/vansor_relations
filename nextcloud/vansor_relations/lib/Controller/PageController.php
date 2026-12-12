<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\AppInfo\Application;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\Util;

/** Renders Workspace inside Nextcloud's authenticated user layout. */
final class PageController extends Controller {
    public function __construct(string $appName, IRequest $request, private IURLGenerator $urls) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function index(): TemplateResponse {
        Util::addScript(Application::APP_ID, 'vansor_relations-main');
        Util::addStyle(Application::APP_ID, 'vansor_relations-main');
        $bootstrapUrl = $this->urls->linkToRoute(Application::APP_ID . '.api.bootstrap');
        return new TemplateResponse(Application::APP_ID, 'main', [
            'config' => [
                'apiBase' => substr($bootstrapUrl, 0, -strlen('/bootstrap')),
                'mode' => 'nextcloud',
                'version' => Application::VERSION,
            ],
            'pageTitle' => 'VANSOR Workspace',
            'id-app-content' => '#app-content-vue',
            'id-app-navigation' => '#app-navigation-vue',
        ], TemplateResponse::RENDER_AS_USER);
    }
}
