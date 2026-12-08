<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Keep principal administration inside the authenticated workspace and native CSRF boundary. */
final class AccessController extends Controller {
    public function __construct(string $appName, IRequest $request, private WorkspaceService $workspaces, private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function show(): JSONResponse { return $this->respond(fn(): array => $this->workspaces->access()); }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function search(string $kind = 'user', string $q = ''): JSONResponse {
        return $this->respond(fn(): array => $this->workspaces->searchPrincipals($kind, $q));
    }

    #[NoAdminRequired]
    public function saveGrant(): JSONResponse { return $this->respond(fn(): array => $this->workspaces->saveGrant($this->body())); }

    #[NoAdminRequired]
    public function deleteGrant(string $id): JSONResponse { return $this->respond(fn(): array => $this->workspaces->deleteGrant($id, $this->body())); }

    private function body(): array {
        $input = $this->request->getParams(); unset($input['_route'], $input['id']);
        if (strlen(json_encode($input, JSON_THROW_ON_ERROR)) > 16384) throw new ApiException(413, 'request_too_large', 'This access request is too large.');
        return $input;
    }

    private function respond(callable $operation): JSONResponse {
        $headers = ['Cache-Control' => 'private, no-store', 'Pragma' => 'no-cache', 'Vary' => 'Cookie, Authorization, X-Vansor-Workspace'];
        try { return new JSONResponse(WireFormat::payload($operation()), 200, $headers); }
        catch (ApiException $error) { return new JSONResponse($error->payload(), $error->status, $headers); }
        catch (\Throwable $error) {
            $this->logger->warning('Relations workspace access request failed.', ['app' => 'vansor_relations', 'exceptionType' => get_class($error)]);
            return new JSONResponse(['error' => ['code' => 'access_unavailable', 'message' => 'Workspace access could not be confirmed. Refresh and check Nextcloud group or Team availability before retrying.']], 503, $headers);
        }
    }
}
