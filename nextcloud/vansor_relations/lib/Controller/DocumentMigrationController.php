<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\DocumentMigrationService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;

/** Native migration actions retain Nextcloud authentication, CSRF and per-workspace manager checks. */
final class DocumentMigrationController extends Controller {
    public function __construct(string $appName, IRequest $request, private DocumentMigrationService $migrations) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function status(): JSONResponse { return $this->respond(fn(): array => $this->migrations->status()); }

    #[NoAdminRequired]
    public function preview(): JSONResponse { return $this->respond(fn(): array => $this->migrations->preview($this->body())); }

    #[NoAdminRequired]
    public function run(): JSONResponse { return $this->respond(fn(): array => $this->migrations->run($this->body())); }

    #[NoAdminRequired]
    public function stop(): JSONResponse { return $this->respond(fn(): array => $this->migrations->stop($this->body())); }

    private function body(): array {
        $body = $this->request->getParams(); unset($body['_route']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 4096) { throw new ApiException(413, 'request_too_large', 'This migration request is too large.'); }
        return $body;
    }

    private function respond(callable $operation): JSONResponse {
        $headers = ['Cache-Control' => 'private, no-store', 'Pragma' => 'no-cache', 'Vary' => 'Cookie, Authorization, X-Vansor-Workspace'];
        try { return new JSONResponse(WireFormat::payload($operation()), 200, $headers); }
        catch (ApiException $error) { return new JSONResponse($error->payload(), $error->status, $headers); }
        catch (\Throwable) { return new JSONResponse(['error' => ['code' => 'document_migration_unavailable',
            'message' => 'The migration could not be completed. Refresh its status and inspect Nextcloud Files before retrying.']], 503, $headers); }
    }
}
