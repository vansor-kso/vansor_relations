<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\CalendarExchangeService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Session-bound Calendar exchange; mutations retain CSRF and workspace permission checks. */
final class CalendarExchangeController extends Controller {
    public function __construct(string $appName, IRequest $request, private WorkspaceService $workspaces,
        private CalendarExchangeService $exchange, private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function links(): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->links($this->workspaces->context()));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function events(string $calendarKey = '', string $from = '', string $to = '', string $timezone = 'UTC'): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->events($this->workspaces->context(), $calendarKey, $from, $to, $timezone));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function record(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->exchange($this->workspaces->context(), $id));
    }

    #[NoAdminRequired]
    public function import(): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->import($this->workspaces->context(), $this->body()));
    }

    #[NoAdminRequired]
    public function reconcile(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->reconcile($this->workspaces->context(), $id, $this->body()));
    }

    #[NoAdminRequired]
    public function disconnect(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->connection($this->workspaces->context(), $id, $this->body(), false));
    }

    #[NoAdminRequired]
    public function reconnect(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->exchange->connection($this->workspaces->context(), $id, $this->body(), true));
    }

    private function body(): array {
        $body = $this->request->getParams(); unset($body['_route'], $body['id']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 2 * 1024 * 1024) {
            throw new ApiException(413, 'request_too_large', 'Synchronise fewer Calendar events at a time.');
        }
        return $body;
    }

    private function respond(callable $operation): JSONResponse {
        try { return new JSONResponse(WireFormat::payload($operation()), 200, ['Cache-Control' => 'no-store']); }
        catch (ApiException $error) { return new JSONResponse($error->payload(), $error->status, ['Cache-Control' => 'no-store']); }
        catch (\OCP\Lock\LockedException) {
            return new JSONResponse(['error' => ['code' => 'calendar_busy', 'message' => 'This event is being imported. Retry shortly.']], 409);
        } catch (\Throwable $error) {
            $this->logger->error('Relations Calendar exchange failed.', ['app' => 'vansor_relations', 'exception' => $error]);
            return new JSONResponse(['error' => ['code' => 'calendar_exchange_failed', 'message' => 'Calendar exchange failed. Your saved record is unchanged; reload the connection and retry.']], 500);
        }
    }
}
