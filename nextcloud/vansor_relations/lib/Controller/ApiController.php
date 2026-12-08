<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Controller;

use OCA\VansorRelations\AppInfo\Application;
use OCA\VansorRelations\Domain\AccessPolicy;
use OCA\VansorRelations\Domain\CsvWriter;
use OCA\VansorRelations\Domain\Ids;
use OCA\VansorRelations\Domain\WireFormat;
use OCA\VansorRelations\Exception\ApiException;
use OCA\VansorRelations\Service\RecordService;
use OCA\VansorRelations\Service\SampleDataService;
use OCA\VansorRelations\Service\WorkspaceService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\DataDownloadResponse;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\Response;
use OCP\IRequest;
use Psr\Log\LoggerInterface;

/** Authenticated JSON API. Mutations retain Nextcloud's default CSRF protection. */
final class ApiController extends Controller {
    public function __construct(
        string $appName,
        IRequest $request,
        private WorkspaceService $workspaces,
        private RecordService $records,
        private SampleDataService $samples,
        private LoggerInterface $logger,
    ) {
        parent::__construct($appName, $request);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function bootstrap(): JSONResponse {
        return $this->respond(function (): array {
            $context = $this->workspaces->context();
            return [
                'user' => $this->workspaces->user(), 'workspace' => $context['workspace'], 'workspaces' => $context['workspaces'],
                'members' => $context['members'], 'membersComplete' => $context['membersComplete'], 'settings' => $context['settings'],
                'capabilities' => ['canEdit' => AccessPolicy::edits($context['role']), 'canManage' => AccessPolicy::manages($context['role']), 'canExport' => true, 'canManageMembers' => AccessPolicy::manages($context['role']), 'files' => true, 'notifications' => false],
                'mode' => 'nextcloud', 'version' => Application::VERSION,
                'readiness' => [
                    'native' => true, 'nextcloudTarget' => '35',
                    // This endpoint reports local metadata; it does not verify signing or publication.
                    'appStorePublished' => null, 'signedRelease' => null,
                    'releaseChannel' => preg_match('/^\d+\.\d+\.\d+-/', Application::VERSION) === 1 ? 'prerelease' : 'stable',
                    'externalGeocoding' => false, 'scheduledNotifications' => false,
                ],
            ];
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function listRecords(): JSONResponse {
        return $this->respond(fn(): array => $this->records->list($this->request->getParams()));
    }

    #[NoAdminRequired]
    public function createRecord(): JSONResponse {
        return $this->respond(fn(): array => $this->records->create($this->body()), 201);
    }

    #[NoAdminRequired]
    public function updateRecord(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->records->update($id, $this->body()));
    }

    #[NoAdminRequired]
    public function deleteRecord(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->records->delete($id, $this->body()['revision'] ?? null));
    }

    #[NoAdminRequired]
    public function restoreRecord(string $id): JSONResponse {
        return $this->respond(fn(): array => $this->records->restore($id, $this->body()['revision'] ?? null));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function audit(): JSONResponse {
        return $this->respond(fn(): array => $this->records->audit((int)$this->request->getParam('offset', 0), (int)$this->request->getParam('limit', 100)));
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function exportRecords(): Response {
        try {
            $format = $this->request->getParam('format', 'json');
            $context = $this->workspaces->context();
            $records = array_values($this->records->readable());
            if ($format === 'csv') {
                $response = new DataDownloadResponse(CsvWriter::render($records), 'vansor-relations.csv', 'text/csv; charset=utf-8');
            } elseif ($format === 'json') {
                $response = new DataDownloadResponse(json_encode(WireFormat::payload(['schemaVersion' => 1, 'exportedAt' => Ids::now(), 'workspace' => $context['workspace'], 'records' => $records]), JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'vansor-relations.json', 'application/json');
            } else {
                throw new ApiException(422, 'invalid_format', 'Choose JSON or CSV export.');
            }
            $response->addHeader('Cache-Control', 'no-store');
            $response->addHeader('X-Content-Type-Options', 'nosniff');
            return $response;
        } catch (ApiException $error) {
            return $this->error($error);
        } catch (\Throwable $error) {
            return $this->unexpected($error);
        }
    }

    #[NoAdminRequired]
    public function previewImport(): JSONResponse {
        return $this->respond(function (): array {
            $rows = $this->body()['records'] ?? null;
            if (!is_array($rows)) {
                throw new ApiException(422, 'invalid_import', 'Supply a records array.');
            }
            return $this->records->previewImport($rows);
        });
    }

    #[NoAdminRequired]
    public function commitImport(): JSONResponse {
        return $this->respond(function (): array {
            $body = $this->body();
            if (!isset($body['records']) || !is_array($body['records'])) {
                throw new ApiException(422, 'invalid_import', 'Supply a records array.');
            }
            return $this->records->commitImport($body['records'], ($body['confirmed'] ?? null) === true);
        }, 201);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function getSettings(): JSONResponse {
        return $this->respond(fn(): array => ['settings' => $this->workspaces->context()['settings']]);
    }

    #[NoAdminRequired]
    public function putSettings(): JSONResponse {
        return $this->respond(function (): array {
            $body = $this->body();
            $settings = $body['settings'] ?? $body;
            if (!is_array($settings)) {
                throw new ApiException(422, 'invalid_settings', 'Supply settings as an object.');
            }
            return $this->workspaces->saveSettings($settings);
        });
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function members(): JSONResponse {
        return $this->respond(fn(): array => ['members' => $this->workspaces->context()['members'], 'membersComplete' => $this->workspaces->context()['membersComplete']]);
    }

    #[NoAdminRequired]
    public function putMember(): JSONResponse {
        return $this->respond(function (): array {
            $body = $this->body();
            return $this->workspaces->changeMember($this->stringParam($body, 'userId'), $this->stringParam($body, 'role'));
        });
    }

    #[NoAdminRequired]
    public function deleteMember(string $userId): JSONResponse {
        return $this->respond(fn(): array => $this->workspaces->changeMember($userId, null));
    }

    #[NoAdminRequired]
    public function createWorkspace(): JSONResponse {
        return $this->respond(fn(): array => $this->workspaces->create($this->stringParam($this->body(), 'name')), 201);
    }

    #[NoAdminRequired]
    public function sampleData(): JSONResponse {
        return $this->respond(fn(): array => $this->samples->load(), 201);
    }

    #[NoAdminRequired]
    #[NoCSRFRequired]
    public function file(int $fileId): JSONResponse {
        return $this->respond(fn(): array => $this->records->file($fileId));
    }

    /** Enforce a bounded body before domain validation; route parameters are ignored. */
    private function body(): array {
        $length = (int)$this->request->getHeader('Content-Length');
        if ($length > 2 * 1024 * 1024) {
            throw new ApiException(413, 'request_too_large', 'Requests cannot exceed 2 MiB.');
        }
        $body = $this->request->getParams();
        unset($body['_route']);
        if (strlen(json_encode($body, JSON_THROW_ON_ERROR)) > 2 * 1024 * 1024) {
            throw new ApiException(413, 'request_too_large', 'Requests cannot exceed 2 MiB.');
        }
        return $body;
    }

    private function stringParam(array $body, string $key): string {
        if (!isset($body[$key]) || !is_string($body[$key])) {
            throw new ApiException(422, 'invalid_parameter', $key . ' must be text.');
        }
        return $body[$key];
    }

    private function respond(callable $operation, int $status = 200): JSONResponse {
        try {
            $response = new JSONResponse(WireFormat::payload($operation()), $status);
            $response->addHeader('Cache-Control', 'no-store');
            $response->addHeader('X-Content-Type-Options', 'nosniff');
            return $response;
        } catch (ApiException $error) {
            return $this->error($error);
        } catch (\Throwable $error) {
            return $this->unexpected($error);
        }
    }

    private function error(ApiException $error): JSONResponse {
        return new JSONResponse($error->payload(), $error->status, ['Cache-Control' => 'no-store', 'X-Content-Type-Options' => 'nosniff']);
    }

    private function unexpected(\Throwable $error): JSONResponse {
        $this->logger->error('Relations request failed.', ['app' => Application::APP_ID, 'exception' => $error]);
        return $this->error(new ApiException(500, 'server_error', 'The request could not be completed. Ask your Nextcloud administrator to review the server log.'));
    }
}
