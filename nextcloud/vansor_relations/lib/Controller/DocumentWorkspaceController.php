<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\DocumentWorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\Files\NotFoundException;
use OCP\Files\NotPermittedException;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Authenticated reads are side-effect free; writes retain Nextcloud's CSRF and session protections. */
final class DocumentWorkspaceController extends Controller {
    public function __construct(string $appName, IRequest $request, private DocumentWorkspaceService $documents,
        private LoggerInterface $logger) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function settings(): JSONResponse { return $this->respond(fn(): array => $this->documents->settings()); }

    #[NoAdminRequired]
    public function saveSettings(): JSONResponse { return $this->respond(fn(): array => $this->documents->saveSettings($this->body())); }

    #[NoAdminRequired]
    public function previewSetup(): JSONResponse { return $this->respond(fn(): array => $this->documents->previewSetup($this->body())); }

    #[NoAdminRequired]
    public function prepareSetup(): JSONResponse { return $this->respond(fn(): array => $this->documents->prepareSetup($this->body())); }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function record(string $id): JSONResponse { return $this->respond(fn(): array => $this->documents->record($id)); }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function summary(string $ids = ''): JSONResponse { return $this->respond(fn(): array => $this->documents->summary($ids)); }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function manifest(string $id): JSONResponse { return $this->respond(fn(): array => $this->documents->manifest($id)); }

    #[NoAdminRequired]
    public function upload(string $id): JSONResponse {
        return $this->respond(function () use ($id): array {
            $input = ['category' => $this->request->getParam('category'), 'checklistItemId' => $this->request->getParam('checklistItemId')];
            $revision = $this->request->getParam('revision');
            $input['revision'] = is_string($revision) && ctype_digit($revision) ? (int)$revision : $revision;
            return $this->documents->upload($id, $input, $this->request->getUploadedFile('file') ?? []);
        });
    }

    #[NoAdminRequired]
    public function copy(string $id): JSONResponse { return $this->respond(fn(): array => $this->documents->copy($id, $this->body())); }

    #[NoAdminRequired]
    public function brief(string $id): JSONResponse { return $this->respond(fn(): array => $this->documents->brief($id, $this->body())); }

    #[NoAdminRequired]
    public function review(string $id): JSONResponse { return $this->respond(fn(): array => $this->documents->review($id, $this->body())); }

    private function body(): array {
        $body = $this->request->getParams(); unset($body['_route'], $body['id']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 131072) { throw new ApiException(413, 'request_too_large', 'This document request is too large.'); }
        return $body;
    }

    private function respond(callable $operation): JSONResponse {
        $headers = ['Cache-Control' => 'private, no-store', 'Pragma' => 'no-cache', 'Vary' => 'Cookie, Authorization, X-Vansor-Workspace'];
        try { return new JSONResponse(WireFormat::payload($operation()), 200, $headers); }
        catch (ApiException $error) { return new JSONResponse($error->payload(), $error->status, $headers); }
        catch (NotFoundException | NotPermittedException) {
            return new JSONResponse(['error' => ['code' => 'document_folder_unavailable', 'message' => 'Nextcloud could not access this document folder. Check its Files permissions.']], 403, $headers);
        } catch (\Throwable $error) {
            $this->logger->warning('Relations document workspace request failed.', ['app' => 'vansor_relations', 'exceptionType' => get_class($error)]);
            return new JSONResponse(['error' => ['code' => 'document_workspace_unavailable', 'message' => 'The document workspace could not be updated. Refresh and check Nextcloud Files before retrying.']], 503, $headers);
        }
    }
}
