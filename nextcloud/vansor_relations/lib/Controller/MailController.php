<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\MailIntegrationService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Authenticated Mail reads only; headers prevent private mailbox results being cached. */
final class MailController extends Controller {
    public function __construct(string $appName, IRequest $request, private WorkspaceService $workspaces,
        private MailIntegrationService $mail, private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function status(): JSONResponse {
        return $this->respond(fn(): array => $this->mail->status($this->workspaces->context()));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function messages(string $id, int $limit = 25, string $direction = 'both', ?int $accountId = null, string $cursor = ''): JSONResponse {
        return $this->respond(fn(): array => $this->mail->messages($this->workspaces->context(), $id, $limit, $direction, $accountId, $cursor));
    }

    private function respond(callable $operation): JSONResponse {
        $headers = ['Cache-Control' => 'private, no-store', 'Pragma' => 'no-cache', 'Vary' => 'Cookie, Authorization, X-Vansor-Workspace'];
        try { return new JSONResponse(WireFormat::payload($operation()), 200, $headers); }
        catch (ApiException $error) { return new JSONResponse($error->payload(), $error->status, $headers); }
        catch (\Throwable $error) {
            $this->logger->warning('Relations Mail request failed.', ['app' => 'vansor_relations', 'exceptionType' => get_class($error)]);
            return new JSONResponse(['error' => ['code' => 'mail_unavailable', 'message' => 'Your matching emails could not be read. Retry or open Nextcloud Mail.']], 503, $headers);
        }
    }
}
