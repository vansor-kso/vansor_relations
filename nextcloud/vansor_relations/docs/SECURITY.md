# Security model and review boundaries

## Native trust boundaries

Nextcloud authenticates users and performs CSRF checks. Application queries operate within an explicitly selected workspace membership. Record visibility is enforced on the server before records, totals, audit entries or exports are returned. Workspaces have administrators, managers, editors and viewers. Restricted records require ownership, an explicit allow-list entry or a manager/administrator role.

Contract 6 adds workspace grants for existing Nextcloud groups and Teams. Grants
are stored in the app's own table; current Nextcloud membership determines their
effect on each request. Multiple applicable grants are additive and the highest
role wins. A group or Team can receive viewer, editor or manager access, while
administrator access remains assigned directly to an individual. Only workspace
administrators can grant or manage manager roles. The last direct administrator
cannot be removed. Principal search uses Nextcloud's public collaborator search
and its enumeration restrictions; Teams membership uses its documented public
manager in the current user's session. Missing providers do not preserve cached
access through that provider.

An incomplete member listing is explicitly marked and is not an authorization
decision. New owner, recipient and assignee choices are checked against fresh
effective membership. A revoked former owner can remain in historical records,
but that identity alone cannot restore access to a workspace. Individual grants
and record restrictions are still enforced; removing one grant does not remove a
different valid grant. Group/Team management and companion-app sharing remain in
Nextcloud's native apps.

Concurrent updates and deletions require the current record revision. An outdated revision returns a conflict rather than overwriting another person's changes. Referenced records cannot be deleted while active records still depend on them. Imports validate the complete batch before writes and run transactionally.

File references resolve through the current Nextcloud user's Files tree. Reading a stakeholder record does not grant access to its referenced file. Native files and record permissions are separate checks. External document links permit HTTP(S) only; this version does not fetch arbitrary remote URLs server-side.

## Optional integrations

Integration settings and result state use public Nextcloud user preferences,
scoped by user and Relations workspace. Workspace managers do not inherit access
to another user's personal integration preferences through Relations. Calendar
and Deck remain optional; their permissions are enforced independently.

**Files.** The native file picker resolves selected file IDs through the current
user's file tree. Uploads require a Relations editing role and a writable
Nextcloud folder. Uploaded temporary files must be genuine PHP uploads; filenames
cannot contain paths/control characters. The app accepts at most 25 MiB and never
overwrites a same-name file. Files retain their existing sharing policy. Linking
a file does not create a share or public download URL.

Document workspaces use the current user's accessible section root and stable
file/folder IDs. Read operations and saving settings never create a record's
folders. First valid upload/copy or an explicit information snapshot creates
them; existing files are not overwritten on naming collisions. A checklist
review is tied to current file identity/version, and an external file change
invalidates the prior review. Record rights do not grant rights to the Files
tree; inaccessible and incomplete listings cannot certify readiness.

Guided section setup is a separate, explicit manager action. Its preview performs
no writes. Preparation verifies the revision, current manager rights, fixed child
names and Files access under the settings lock, then saves verified child-folder
IDs together. Existing configurations and record bindings are preserved. A
partial filesystem failure can leave empty folders for the next preview to reuse;
it does not partially replace the saved section choices or change sharing.

**Calendar.** The server lists and revalidates writable calendars through public
`OCP\Calendar\IManager`. The browser restricts operations to this server's CalDAV
calendar namespace and uses conditional ETag writes. Generated deadline events
use stable identities, minimal titles and a source link. Restricted records use
generic titles, including after a visibility change. Generated events add no
attendees or invitations. Eligible funding deadlines can carry DISPLAY reminders,
seven days in advance by default, configurable from 1–365 days or off. Reminder
updates preserve unrelated user alarms; delivery depends on the Calendar client.
Explicitly imported events retain their original
UID, timezone, duration and alarms; their mapped title, description, categories,
dates and completion can be updated. Invitation changes require Calendar's own
workflow, and recurring series are rejected instead of flattened. Simultaneous
source and Calendar edits require a directional decision. Disconnect keeps both
the event and source record and suppresses further automatic writes.

**Deck.** The browser uses Deck's supported authenticated REST API. It does not
call Deck's private PHP classes or allow arbitrary destination URLs. The user
explicitly chooses a board/list and existing or new card. Full task connections
share the displayed title, description, dates, completion, labels and selected
users; the connection form explains that board members can see these fields.
Record visibility and ownership stay local, and linking never grants access to
source files. Business records create linked follow-up tasks. Deck checks its own
board/card permissions. Stable source identities and same-origin Web Locks reduce
duplicate creation on retries. Snapshot checks and readback detect intervening
changes, but Deck's REST API does not provide atomic conditional writes or a
transaction spanning Deck and Relations.

The opt-in automatic Deck setting is personal to the current user/workspace.
It covers open tasks owned by that user with workspace visibility, excluding
restricted/unavailable linked records and tasks already connected or imported.
An explicit destination is required. Automatic linking does not mirror a board,
change sharing or run when the Relations client is closed. Failures remain
visible instead of being acknowledged as successful exports.

**Mail.** The server authorizes access to the selected record and returns a
read-only matching plan. The authenticated client uses the documented, same-origin
Mail OCS API to list its own accounts/mailboxes and retrieve matching message
metadata/previews; Relations does not query Mail database tables or private PHP
classes. Exact addresses/domains do not expand to lookalike domains or implicit
subdomains. A shared business record does not share a user's mailbox. The API may
ask Mail to synchronize or hydrate message previews using Mail's own credentials.
Unsupported responses and inaccessible accounts produce visible errors or partial
results, not a claim that the mailbox is empty or complete. Relations does not
fetch attachments, send mail, change read flags or copy matched messages into
shared business records. Results stay in the current client and are cleared on
record/workspace changes; external runners must preserve this same boundary.

The selected Calendar or Deck board's existing sharing applies to exported
deadline/card data. `CLASS:PRIVATE` is event metadata, not a substitute for
Nextcloud access controls. Past copies cannot be recalled after all workspace or
target access is revoked. Source changes are synchronized while Relations is
open; an inaccessible/deleted record can clean up its previously tracked Calendar
events while the current user still has workspace and calendar access. Calendar
cleanup uses conditional writes and stops when permissions or remote content have
changed.

The browser queue is serialized and aborts on workspace changes. Server-side
integration state uses a shared record lock, fresh reads and subtree comparison;
stale same-app state is rejected while changes to the other app are preserved.
Settings forms submit deliberate field changes rather than an old full snapshot.
A record commit
is independent from optional integration success. Failed operations remain
visible and retryable; integration credentials are never stored in the app.
Synchronization does not run as an administrator or impersonate another user.

## Workspace branding and scoring settings

Workspace managers can save company appearance and product scoring settings;
these do not change global Nextcloud branding or account permissions. Settings
updates merge deliberate top-level fields, so a change to roles or currency does
not replay a stale copy of another manager's rubric or logo.

Branding accepts a company name and a bounded SVG/PNG image. SVG is limited to a
passive shape/path/text/gradient subset: scripts, event attributes, external
references, style blocks/attributes, embedded images, entities and foreign
content are rejected. The SVG is displayed as an image, not inserted as active
HTML. Decoded images are limited to 256 KiB; PNG dimensions are limited to
4096 × 4096. The bundled neutral mark is a fictional example; supply your own logo to customize the workspace.

Product rubrics retain five built-in identities and allow up to seven custom
criteria. Active integer weights must total 100 and rating labels/keys are
validated. Funding weights remain a separate configuration. Derived priority
scores do not bypass record visibility, replace underlying evidence or grant an
agent permission to alter the team's scoring policy.

## Review-host boundary

The optional standalone Sites review service is a distinct application environment. It uses platform identity and a separate review database, with a different backend implementation of the same record API. A preview running the actual Nextcloud installation instead uses native PHP, Nextcloud sessions and the native database. Demonstration organisations and people are fictional. Passing standalone review-service tests does not establish that the PHP backend, a user's Nextcloud configuration or third-party optional apps behave identically.

## Deliberate current limits

- Record-level restrictions are available; fine-grained per-field disclosure is not claimed complete.
- A previously downloaded export or file cannot be recalled after permission revocation.
- Automatic email delivery, public guest portals, external geocoding, arbitrary provider URL fetching and Contacts synchronization are not enabled. Mail owns its mailbox synchronization. Deck and Calendar synchronize supported mapped fields while Relations is open; no unattended integration worker is installed.
- App records reside in the Nextcloud database. Nextcloud's file encryption feature should not be represented as encryption of this app's database fields; see its [encryption documentation](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/encryption_configuration.html).
- An application CSV/JSON export omits the surrounding server's users, configuration, file contents and backup state. Use the documented Nextcloud backup procedure for recovery.

## Reporting and release keys

Follow the [public security reporting policy](https://github.com/vansor-kso/vansor_relations/blob/main/SECURITY.md). Use a private vulnerability report when available. If GitHub does not offer that action, request a private reporting channel without disclosing exploit details. Never attach credentials, private messages or customer data to a public issue.

App signing keys belong only in the maintainer's protected release environment. Ordinary builds and unsigned packaging do not need a key. The controlled signing workflow reads protected release secrets, verifies the certificate and signatures, and rejects key material in the staged release tree. Frontend assets and archives must never contain a private key, Nextcloud account credential or server configuration file.
