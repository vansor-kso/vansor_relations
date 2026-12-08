<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Service;

use OCA\VansorRelations\Domain\MailPage;
use OCA\VansorRelations\Domain\MailRules;
use OCA\VansorRelations\Exception\ApiException;
use OCP\App\IAppManager;
use OCP\IURLGenerator;
use OCP\IUserSession;

/** Permission-checked plans for Mail's public OCS API; never reads Mail's database. */
final class MailIntegrationService {
    public function __construct(private RecordService $records, private IAppManager $apps,
        private IUserSession $users, private IURLGenerator $urls) {
    }

    /** Advertise supported public endpoints without opening or impersonating a mailbox. */
    public function status(array $context): array {
        $this->requireViewer($context);
        if (!$this->apps->isEnabledForUser('mail', $this->users->getUser())) {
            return $this->state('not-installed', 'Enable Nextcloud Mail and connect your mailbox to see matching emails here.');
        }
        $version = $this->apps->getAppVersion('mail');
        $this->apps->loadApp('mail');
        $base = ['version' => $version, 'openMailUrl' => $this->urls->linkToRoute('mail.page.index')];
        if (version_compare($version, '5.13.5', '<') || version_compare($version, '6.0.0', '>=')) {
            return array_replace($this->state('unsupported-version',
                'Email matching requires the public Mail 5.13.5 or later 5.x OCS API. Open Mail to read your messages.'), $base);
        }
        $ocs = $this->urls->getWebroot() . '/ocs/v2.php/apps/mail';
        $thread = $this->urls->linkToRoute('mail.page.thread', ['mailboxId' => 999999991, 'id' => 999999992]);
        return array_replace($this->state('public-api-ready', null), $base, [
            'available' => true,
            'setupMailUrl' => $this->urls->linkToRoute('mail.page.setup'),
            'publicApi' => [
                'contract' => 1, 'method' => 'GET', 'credentials' => 'current-user-only',
                'accountsUrl' => $ocs . '/account/list',
                'mailboxesUrl' => $ocs . '/ocs/mailboxes',
                'messagesUrlTemplate' => $ocs . '/ocs/mailboxes/{mailboxId}/messages',
                'threadUrlTemplate' => str_replace(['999999991', '999999992'], ['{mailboxId}', '{messageId}'], $thread),
            ],
        ]);
    }

    /** Return an explicit query plan; clients execute it with their own Mail session. */
    public function messages(array $context, string $id, int $limit = 25, string $direction = 'both', ?int $accountId = null, string $cursor = ''): array {
        $this->requireViewer($context);
        $record = $this->records->get($id); // Check record ACL before exposing its rules or Mail capabilities.
        MailPage::options($limit, $direction, $accountId, $cursor);
        if ($cursor !== '') {
            throw new ApiException(422, 'mail_client_pagination_required',
                'This endpoint now returns a public OCS query plan. Continue message pagination in the authenticated Mail client.');
        }
        $rules = MailRules::effective($record['data']);
        $plan = ['execution' => 'client-public-ocs', 'messagesIncluded' => false,
            'viewerId' => $context['userId'], 'recordId' => $id, 'recordRevision' => $record['revision'], 'workspaceId' => $context['workspaceId'],
            'effectiveRules' => $rules, 'ruleCount' => count($rules['addresses']) + count($rules['domains']),
            'checkedAt' => gmdate('Y-m-d\TH:i:s\Z'), 'limit' => $limit, 'direction' => $direction,
            'accountId' => $accountId, 'items' => [], 'nextCursor' => null];
        if (($record['data']['mailTrackingEnabled'] ?? true) === false) {
            return array_replace($this->state('disabled', 'Email matching is paused for this record.'), $plan);
        }
        if ($plan['ruleCount'] === 0) {
            return array_replace($this->state('no-rules', 'Add a contact email address or an exact domain to find matching emails.'), $plan);
        }
        $status = $this->status($context);
        return array_replace($status, $plan, ['status' => $status['available'] ? 'query-plan' : $status['status']]);
    }

    private function requireViewer(array $context): void {
        $viewer = $this->users->getUser();
        if ($viewer === null || !$viewer->isEnabled() || $viewer->getUID() !== ($context['userId'] ?? null)) {
            throw new ApiException(401, 'authentication_required', 'Sign in to Nextcloud to read your matching emails.');
        }
    }

    private function state(string $status, ?string $reason): array {
        return ['available' => false, 'status' => $status, 'reason' => $reason, 'version' => null,
            'accounts' => [], 'openMailUrl' => null, 'setupMailUrl' => null, 'refreshSeconds' => 60,
            'execution' => 'client-public-ocs', 'messagesIncluded' => false, 'indexedOnly' => false];
    }
}
