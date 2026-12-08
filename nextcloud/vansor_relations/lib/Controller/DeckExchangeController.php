<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\DeckExchangeService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Same-session synchronization endpoints with normal workspace and CSRF enforcement. */
final class DeckExchangeController extends Controller {
    public function __construct(string $appName, IRequest $request, private WorkspaceService $workspaces,
        private DeckExchangeService $deck, private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function links(): JSONResponse {
        return $this->respond(fn(): array => $this->deck->links($this->workspaces->context()));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function state(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->deck->state($this->workspaces->context(), $id));
    }

    #[NoAdminRequired]
    public function preview(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->deck->preview($this->workspaces->context(), $id, $this->body()));
    }

    #[NoAdminRequired]
    public function commit(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->deck->commit($this->workspaces->context(), $id, $this->body()));
    }

    #[NoAdminRequired]
    public function import(): JSONResponse {
        return $this->respond(fn(): array => $this->deck->import($this->workspaces->context(), $this->body()));
    }

    private function body(): array {
        $body = $this->request->getParams();
        unset($body['_route'], $body['id']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 128 * 1024) {
            throw new ApiException(413, 'deck_request_too_large', 'Import one Deck card at a time, within 128 KiB.');
        }
        return $body;
    }

    private function respond(callable $operation): JSONResponse {
        try {
            return new JSONResponse(WireFormat::payload($operation()), 200, ['Cache-Control' => 'no-store']);
        } catch (ApiException $error) {
            return new JSONResponse($error->payload(), $error->status, ['Cache-Control' => 'no-store']);
        } catch (\Throwable $error) {
            $this->logger->error('Relations Deck exchange failed.', ['app' => 'vansor_relations', 'exception' => $error]);
            return new JSONResponse((new ApiException(500, 'deck_exchange_failed', 'The Deck connection could not be saved. Refresh and retry; existing records are retained.'))->payload(), 500);
        }
    }
}
