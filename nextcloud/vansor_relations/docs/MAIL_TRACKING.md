# Related emails in VANSOR Workspace

Open a saved stakeholder, funding opportunity, product or other record and choose
**Emails**. Workspace checks the signed-in person's own Nextcloud Mail accounts.
It shows matching subjects, sender/recipients, dates, unread/attachment indicators
and available plain-text previews. Select **Read here** to read a matched
message as text. Open the conversation in Nextcloud Mail for the original
formatting and attachments.

## Choose what belongs to a record

Primary and secondary contact email addresses participate by default. In **Edit
email tracking**, add other exact addresses or exact domains. Each list accepts
up to 30 distinct values. You can turn off inclusion of the contact fields or
pause matching for a record.

`grants@example.org` matches that address. `example.org`, `@example.org` and
`*@example.org` are equivalent exact-domain rules. They match any address ending
in `@example.org`, but not `sub.example.org`, `lookalike-example.org` or
`example.org.another.test`. Add subdomains separately. Addresses/domains are
case-insensitive, trimmed and deduplicated. Display names, arbitrary wildcards
and URL patterns are rejected. International domains use ASCII/punycode.

Choose received and sent messages, received only or sent only, and optionally
one of your accounts. Received messages match a sender. Sent messages match a
To, CC or BCC recipient and must come from one of your own account/alias
addresses. BCC addresses participate in matching but are not displayed.
Messages from your own account/alias addresses are classified as sent; they do
not appear in **Received** just because the sender matches a saved rule.

Deleted, draft and junk-flagged messages are excluded. Folders that Mail labels
as junk, trash or drafts are excluded; archive folders remain eligible. Delegated
accounts, shared folders and non-selectable folders are not included.

## Supported public APIs

Workspace no longer reads Mail's database tables or calls Mail's private PHP
classes. It uses the public endpoints declared in Nextcloud Mail's
[OpenAPI specification](https://github.com/nextcloud/mail/blob/v5.13.5/openapi.json):

| Operation | Public GET endpoint, relative to the Nextcloud installation |
| --- | --- |
| Matched message on request | `/ocs/v2.php/apps/mail/message/{id}` |
| Own account IDs and aliases | `/ocs/v2.php/apps/mail/account/list` |
| Account folders and their roles | `/ocs/v2.php/apps/mail/ocs/mailboxes?accountId=…` |
| Filtered singleton envelopes | `/ocs/v2.php/apps/mail/ocs/mailboxes/{mailboxId}/messages?filter=…&limit=100&view=singleton` |

The adapter requires Mail **5.13.5 or later 5.x**. It is tested against
**Nextcloud 35.0.3 + Mail 5.13.5**. Mail 6 requires a compatibility review.
Workspace remains usable without Mail and explains missing or unsupported
connections. The standalone Sites review does not fabricate a Mail connection.

Mail performs candidate substring searches. Workspace then checks the complete
sender/recipient addresses against the exact saved rules before displaying a
message. This second check prevents a lookalike address/domain from being shown
as an exact match. Filter values are encoded twice: once for Mail's filter token
syntax and once for the GET query string, preserving literal `+` and `%`.

## Privacy and updates

Tracking rules are ordinary record fields governed by record permissions. The
Workspace server checks record access before returning a **query plan**. The
browser executes that plan with the viewer's existing session against Mail's own
public API. Mail independently checks account/folder access. No session or app
password is forwarded through the Workspace server.

Mailbox content and paging state remain in the open client, not the shared
record or local storage. Hiding or closing the panel discards its private
results. Every continuation rechecks record access and account ownership and is
bound to the viewer, workspace, record revision, rules and account identities.
Failures discard the visible private results. All client requests are same-origin
GETs with redirects rejected and caching disabled.

Selecting **Read here** rechecks record access, the current account, folder
and envelope. The client loads the selected body and extracts text without
rendering its HTML or fetching remote images. Open flagged messages and
messages longer than 1,000,000 characters in Nextcloud Mail. Mail handles
synchronization and its own server-side behaviour. Workspace does not send
mail, request IMAP or SMTP credentials or download attachments.

Logged email interactions are shared record data. These are shown separately
from private Mail results. Review the record permissions before adding a note.

An open, visible panel refreshes every minute. This does not install a server
monitor, autonomous agent, cron task or unattended mailbox polling service.

## Bounded searches and honest completeness

The client retrieves up to 25 matches at a time and displays five per page, ordered by date among the matches already
found. A round makes at most 24 folder/message requests, plus one own-account
check. **Continue search** checks further folders/recipient streams
and older messages. The panel clearly says when searches remain; additional
matches are deduplicated and inserted into date order. Large sets of accounts,
folders or matching rules may need several rounds.

Each displayed From, To and CC list is limited to 50 entries. Matching still
uses the full returned envelope. The panel warns when a displayed list has
been shortened and preserves that warning while earlier messages remain
visible. BCC addresses stay hidden even when they establish an exact match.

The public Mail cursor contains a timestamp, not a timestamp and message ID.
Workspace re-reads the final second inclusively to avoid skipping ordinary
same-time messages. If a query returns 100 candidates at exactly that second,
the API cannot enumerate the rest reliably. Workspace shows an explicit warning
and directs the user to Mail; it does not claim that result set is complete.

Mail's public folder list supplies `specialUse`/`specialRole`, but its public
account list does not expose manually assigned special-folder IDs. A custom
junk/trash/draft folder with no matching public role cannot be identified as
such by this adapter. Mail's deleted/draft/junk message flags still apply. Make
sure the mailbox's server-side special-use roles are correct and review the
original Mail folder when necessary. Workspace does not read private account
preferences to infer these settings.

## Agent/HTTP contract (contract 5)

`GET /integrations/mail/status` returns `execution: "client-public-ocs"` and the
fixed public endpoint templates when supported. It reports `public-api-ready`,
not that mailbox connectivity was tested.

`GET /integrations/records/{id}/mail?limit=25&direction=both` returns:

- `execution: "client-public-ocs"`, `status: "query-plan"`,
  `messagesIncluded: false` and empty `items` for an executable plan;
- `recordId`, `recordRevision`, `workspaceId`, `viewerId`, `effectiveRules`,
  `direction`, optional `accountId` and `publicApi` endpoint templates;
- a clear unavailable/disabled/no-rules state when matching should not run.

**An empty `items` in this server response does not mean no emails matched.**
The authenticated caller must execute the public Mail GETs. Use an authorized
Nextcloud session or app password over HTTPS for the same viewer, send
`OCS-APIRequest: true` and request JSON. Keep all URLs on that same Nextcloud
origin and preserve its subdirectory path. Exclude delegated/shared folders,
apply the exact matching/flag rules above, and retain pagination only within the
authorized client. `web/lib/integrations/mail-reader.js` and
`mail-matching.js` implement the reference consumer.

The old Workspace server timestamp/ID `cursor` is rejected with
`mail_client_pagination_required`; do not reinterpret it as a Mail timestamp.
Agents must never call a send route. Prepare requested reply text as a draft
file for a human instead.

## Verification

`web/tests/mail-public-api.test.mjs` verifies exact address/domain boundaries,
alias/BCC matching, ownership/folder exclusions, safe filter encoding, deduplication,
ordinary timestamp-tie recovery and saturated-timestamp warnings, record/viewer
continuation binding and cancellation, Vue-reactive continuation, strict
received/sent separation and recipient-preview truncation. The native test
`tests/native-integration/mail-index.php` now exercises the **actual public Mail
controllers** with explicitly fictional cached fixtures in one rolled-back
transaction. It checks account and mailbox isolation, envelope response shape,
Workspace query plans, record ACLs and read-only behavior. Test fixture setup may
use Mail's tables; the shipped app does not.

Live mailbox login, remote synchronization behavior and external mail-server
availability depend on the administrator's Mail configuration and require a
separate authorized live-account acceptance check.

## Official references

- [Mail 5.13.5 public OpenAPI specification](https://github.com/nextcloud/mail/blob/v5.13.5/openapi.json)
- [Mail public account controller](https://github.com/nextcloud/mail/blob/v5.13.5/lib/Controller/AccountApiController.php)
- [Mail public folder/message controller](https://github.com/nextcloud/mail/blob/v5.13.5/lib/Controller/MailboxesApiController.php)
- [Nextcloud Mail user guide](https://docs.nextcloud.com/server/stable/user_manual/en/groupware/mail.html)
- [Nextcloud Mail Provider interface](https://docs.nextcloud.com/server/stable/developer_manual/digging_deeper/groupware/mail_provider.html) — account services and sending; not the message-search interface used here.
