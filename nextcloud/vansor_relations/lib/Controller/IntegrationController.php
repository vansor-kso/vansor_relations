<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\CalendarIntegrationService;
use OCA\VansorRelations\Service\FileAccessService;
use OCA\VansorRelations\Service\IntegrationService;
use OCA\VansorRelations\Service\IntegrationStore;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Authenticated integration endpoints; all changes retain Nextcloud CSRF checks. */
final class IntegrationController extends Controller {
    public function __construct(string $appName, IRequest $request, private WorkspaceService $workspaces,
        private RecordService $records, private IntegrationService $integrations, private CalendarIntegrationService $calendar,
        private IntegrationStore $store, private FileAccessService $files, private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function status(): JSONResponse {
        return $this->respond(fn(): array => $this->integrations->status($this->workspaces->context()));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function calendars(): JSONResponse {
        return $this->respond(fn(): array => ['items' => $this->calendar->calendars($this->workspaces->context())]);
    }

    #[NoAdminRequired]
    public function settings(): JSONResponse {
        return $this->respond(fn(): array => $this->integrations->saveSettings($this->workspaces->context(), $this->body()));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function pending(): JSONResponse {
        return $this->respond(function (): array {
            $context = $this->workspaces->context();
            $records = $this->records->readable(true);
            return ['recordIds' => $this->calendar->pending($context, $records), ...$this->integrations->pendingDeck($context, $records)];
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function record(string $id): JSONResponse {
        return $this->respond(function () use ($id): array {
            $this->records->get($id);
            return $this->integrations->recordStatus($this->workspaces->context(), $id);
        });
    }

    #[NoAdminRequired]
    public function calendarPlan(string $id): JSONResponse {
        return $this->respond(function () use ($id): array {
            $context = $this->workspaces->context();
            $record = $this->records->readable(true)[$id] ?? null;
            if ($record === null && !in_array($id, $this->store->recordIds($context), true)) {
                throw new ApiException(404, 'record_unavailable', 'This record is unavailable or your access has changed.');
            }
            try {
                return $this->calendar->plan($context, $id, $record);
            } catch (ApiException $error) {
                $this->calendar->failed($context, $id, $error->getMessage());
                throw $error;
            }
        });
    }

    #[NoAdminRequired]
    public function calendarResult(string $id): JSONResponse {
        return $this->respond(fn(): array => ['calendar' => $this->calendar->acknowledge($this->workspaces->context(), $id, $this->body())]);
    }

    #[NoAdminRequired]
    public function deckPlan(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->integrations->deckPlan($this->workspaces->context(), $this->records->get($id), $this->body()));
    }

    #[NoAdminRequired]
    public function deckResult(string $id): JSONResponse {
        return $this->respond(function () use ($id): array {
            $this->records->get($id);
            return $this->integrations->deckResult($this->workspaces->context(), $id, $this->body());
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function browseFiles(): JSONResponse {
        return $this->respond(function (): array {
            $context = $this->workspaces->context();
            $id = $this->request->getParam('folderId');
            if ($id !== null && (!is_string($id) || !ctype_digit($id))) {
                throw new ApiException(422, 'invalid_folder_id', 'Choose an existing folder.');
            }
            return $this->files->browse($id === null ? null : IntegrationService::positiveId((int)$id), $context['userId']);
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function file(int $fileId): JSONResponse {
        return $this->respond(fn(): array => ['file' => $this->files->metadata($fileId, $this->workspaces->context()['userId'])]);
    }

    #[NoAdminRequired]
    public function upload(): JSONResponse {
        return $this->respond(function (): array {
            $context = $this->workspaces->context();
            AccessPolicy::requireEdit($context['role']);
            $id = $this->request->getParam('folderId');
            if ($id !== null && (!is_string($id) || !ctype_digit($id))) {
                throw new ApiException(422, 'invalid_folder_id', 'Choose an existing folder.');
            }
            return ['file' => $this->files->upload($this->request->getUploadedFile('file') ?? [], $id === null ? null : IntegrationService::positiveId((int)$id), $context['userId'])];
        }, 201);
    }

    private function body(): array {
        $body = $this->request->getParams();
        unset($body['_route'], $body['id']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 128 * 1024) {
            throw new ApiException(413, 'request_too_large', 'Integration settings and acknowledgements must be smaller than 128 KiB.');
        }
        return $body;
    }

    private function respond(callable $operation, int $status = 200): JSONResponse {
        try {
            $body = WireFormat::payload($operation());
        } catch (ApiException $error) {
            $body = $error->payload();
            $status = $error->status;
        } catch (\OCP\Files\NotPermittedException) {
            $body = (new ApiException(403, 'file_permission_denied', 'Nextcloud does not allow this file operation.'))->payload();
            $status = 403;
        } catch (\Throwable $error) {
            $this->logger->error('Relations integration request failed.', ['app' => Application::APP_ID, 'exception' => $error]);
            $body = (new ApiException(500, 'integration_error', 'The integration request failed. The Relations record remains saved; retry when the Nextcloud app is available.'))->payload();
            $status = 500;
        }
        return new JSONResponse($body, $status, ['Cache-Control' => 'no-store', 'X-Content-Type-Options' => 'nosniff']);
    }
}
