# VANSOR Workspace shared API · implementation contract

The Vue interface is shared between the native Nextcloud app and the optional standalone review service. The standalone service runs a Worker/D1 implementation; Nextcloud runs PHP with its own database and session permissions. Both implement the common record API below. A preview running the actual Nextcloud installation uses the native implementation. The integrations section is **native Nextcloud only** and is not simulated by the standalone review service. Contract version: **7**. Release version: **0.1.8**. Updated: 2026-12-09.

## Runtime configuration

Read `window.VANSOR_CONFIG = { apiBase: '/api/v1', mode: 'review'|'nextcloud', requestToken?: string, version: string }`. Review uses `/api/v1`. Nextcloud injects its generated URL. Send same-origin credentials and the `requesttoken` header when configured. Server returns JSON; errors are `{error:{code,message,details?}}` with an appropriate HTTP status. No secrets in configuration.

## Record

```
{ id: string, workspaceId: string, kind: Kind, name: string,
  roles: string[], status: string, priority: 'critical'|'high'|'normal'|'low',
  ownerId: string, ownerName: string,
  visibility: 'workspace'|'restricted', allowedUserIds: string[],
  tags: string[], data: object,
  revision: number, createdAt: ISODate, updatedAt: ISODate, deletedAt: ISODate|null }
```

Kinds: `organization`, `person`, `site`, `task`, `interaction`, `opportunity`, `project`, `agreement`, `document`, `relationship`, `view`, `feedback`, `funding`, `initiative`.

Common `data` fields: description, relatedIds (record ID array), customFields (object).

| Kind | Specific data fields |
|---|---|
| organization | industry, website, email, phone, legalName, registrationId, vatNumber, region, technologies (string array), sourceUrl, verifiedAt |
| person | firstName, lastName, jobTitle, organizationId, email, phone, preferredChannel, language, timezone, consentNotes |
| site | organizationId OR personId, address, city, country, region, latitude (number or null), longitude (number or null), locationType, precision ('exact','city','region','unknown'), verifiedAt |
| task | relatedId, optional dueAt, startAt, endAt, completedAt (null until done), assigneeId, assigneeIds (workspace member IDs), assigneeName, description. Dates are real ISO dates or timestamps with an explicit timezone; start must not follow end. |
| interaction | relatedIds, occurredAt, channel ('meeting','call','email','visit','note'), completed (boolean), summary, outcome, nextStep |
| opportunity | organizationId, stage ('lead','qualified','discovery','proposal','negotiation','won','lost'), amount (number >=0), currency (ISO), probability (0–100), expectedCloseAt, nextStep, lossReason |
| project | relatedIds, startAt, endAt, milestones (array of {id,name,dueAt,done}), description |
| agreement | organizationId, agreementType, startAt, endAt, noticeDays (integer), renewalAt, amount, currency, documentId, description |
| document | relatedIds, fileId (Nextcloud file ID or null), url (http/https or empty), documentType, expiresAt, description. Native file access must be checked before serving a file link. Review stores references only. |
| relationship | sourceId, targetId, relationshipType, startAt, endAt, influence ('high','medium','low'), description |
| view | filters (object), mapBounds, viewType ('map','directory','pipeline') |
| feedback | screen, severity ('idea','issue','blocker'), description, resolved (boolean) |
| funding | Company amount ranges/currency/basis, separate reference or project budgets, stage, scope/eligibility, map coordinates/provenance, repeated deadline phases with stable IDs, source details and related records. See [field contract](FUNDING_PRIORITIES.md#model-and-api). |
| initiative | Product/idea/theme/funding type, five optional integer ratings from 0–5, value amount/currency/basis, effort, planned range, decision date/notes/evidence and linked records. A derived score is calculated, not accepted as record data. |

Case-sensitive role values: Customer, Prospect, Partner, Supplier, Investor, Shareholder, Research, Funder, Advisor, Authority, Other. Multiple roles permitted. Editable custom roles are accepted. Default status 'active' for stakeholders, 'open' for tasks/opportunities/feedback. Archive uses status 'archived'. DELETE sets deletedAt; admin/manager can restore. Native IDs and review IDs use UUIDs, including sample IDs generated deterministically.

The API supports the typed business-detail fields defined in the canonical
[`shared/detail-schema.json`](../shared/detail-schema.json), mirrored into the
native app's `resources/detail-schema.json`. It includes organisation/person
`nextReviewAt`, project delivery details and the expanded commercial, contact,
location, document and agreement fields. The PHP and review validators enforce
the declared field types. Configured custom fields are validated against the
workspace's definitions, while unknown scalar CSV fields remain preserved.
Milestone IDs are generated on normalization when absent and preserved on edit;
duplicate milestone IDs are rejected.

### Document checklist preparation states

Every record kind supports `data.documentChecklist`. Requirements have stable IDs
and an explicit `workflowState`: `untouched` (white), `underway` (yellow), `done`
(green) or `blocked` (red). Old requirements without that field default to
`untouched`. Normal revision-checked record updates and CSV/JSON imports preserve
these states. They do not replace Files presence or current-version review;
imports still clear server-local file IDs and review proofs. Changing only
`workflowState` preserves existing review evidence. See the [complete document
contract](document-workspaces-api.md#checklist-and-human-review).

### Named dates and milestones

Optional `data.scheduledDates` are supported for these eight kinds:
`organization`, `person`, `opportunity`, `project`, `agreement`, `document`,
`funding` and `initiative`. Customers use their organisation/person record;
commercial proposals use an opportunity, normally with `stage:'proposal'`, and
proposal documents can carry their own dates. This list supplements existing
primary dates, project milestones and funding phases without replacing them.

```json
{
  "scheduledDates": [
    {
      "id": "discovery-call",
      "label": "Customer discovery call",
      "dueAt": "2027-01-15",
      "category": "meeting",
      "notes": "Internal preparation notes",
      "completed": false
    },
    {
      "id": "proposal-submission",
      "label": "Submit full proposal",
      "dueAt": "2027-02-01T17:00:00+01:00",
      "category": "proposal",
      "notes": "",
      "completed": false
    }
  ]
}
```

| Field | Contract |
| --- | --- |
| `scheduledDates` | An optional array with at most 100 entries. An empty array removes the named dates. `null`, an object, unsupported record kinds and unknown row fields are rejected. The complete record retains its existing 128 KiB detail limit. |
| `id` | A stable, unique identifier within the record: 1–64 ASCII letters, digits, underscores or hyphens. Normalization generates a UUID when absent. Clients must retain it when editing or reordering the row. Duplicate IDs are rejected. |
| `label` | Required nonempty UTF-8 text, at most 180 characters; surrounding whitespace is trimmed. |
| `dueAt` | Required real ISO calendar date (`YYYY-MM-DD`) or timestamp with an explicit `Z` or numeric timezone offset. A local timestamp without its timezone is rejected. Date-only values stay all-day; timed values retain their instant. |
| `category` | One of `meeting`, `proposal`, `follow-up`, `decision`, `delivery`, `review`, `other`; default `other`. |
| `notes` | Optional UTF-8 text of at most 4,000 characters, default empty. Notes remain record data and are not copied into generated Calendar events. |
| `completed` | Boolean, default `false`. A completed row is shown as completed without removing its date. |

All changes use the existing revision-checked record endpoints. The server
generates one native Calendar deadline identity, `scheduled:<id>`, per row.
Resource names and UIDs also include the workspace and record identity, so two
rows on the same day remain distinct. Retaining IDs keeps the same Calendar
resources through renames, date edits, reordered arrays and synchronization
retries. Removing a row schedules cleanup of only its corresponding managed
event; changing its ID is a removal plus creation, not an in-place rename.

When Calendar changes a generated event's start, reconciliation locates the
matching `scheduledDates` row by ID and updates that row's `dueAt`. Array order
is not used for matching, and the record's other dates and business fields are
preserved. Generated-event pulls do not replace the row's label, category,
notes or completion. If the source row has disappeared, an explicit pull returns
`409 calendar_date_missing`; simultaneous changes to the same date follow the
existing conflict workflow. Independent edits to different rows can merge.

Generated events use the row label with the record name, or a generic title for
restricted records. Row completion and closed/completed source records affect
the generated completion summary. Calendar creation still requires the current
user's enabled, writable Calendar selection; synchronization uses the existing
while-open lifecycle. These are separate named dates, not recurring series.
JSON graph export/import preserves the array. CSV directory export and scalar
column mapping do not introduce a repeated-date array format in this release.

The derived deadline view supplies category `scheduled`, `scheduledDateId`,
`dateCategory` and the original `dueAt`. Its display/filter date uses the local
day for timestamps and the written date for all-day values. The same entries
feed stakeholder deadline filtering and linked-work overviews.

### Stakeholder mindmap

The mindmap is another view of the existing permission-filtered address book.
Nodes use canonical `organization` and `person` records. Explicit edges use
`relationship` records and their `sourceId`, `targetId`, type, strength, influence,
dates and supporting information. A person's `organizationId` also supplies a
derived **Works at** edge; editing that association means editing the person.
An edge requires both accessible endpoints.

Creating or editing people, organisations and connections uses the same record
API and access rules as the directory and geographic map. Hover/focus summaries
and the detail panel read those records and their permitted linked work. There
is no second address-book database, copied contact record or mindmap-specific
mutation endpoint. Node positions, pan, zoom and visual arrangement are temporary
view state; dragging a node does not change a saved location or relationship.

## Endpoints

- Authenticated agent discovery does not select/create a workspace or return business records: `GET /agents/guide` downloads the short installed `AGENTS.md`; `GET /agents/capabilities` returns the capability contract and route-generated discovery paths; `GET /agents/skill` downloads the complete portable skill ZIP. These five agent routes are GET-only and require the current Nextcloud account; no public endpoint or mail-send operation is added.
- `GET /agents/resources` -> `{schemaVersion:1,skillName,contractVersion,appVersion,resourceBase,downloadUrl,bundle:{sha256,sizeBytes},files:[{path,sha256,sizeBytes,url}]}`. Paths/hashes describe the installed skill package. `GET /agents/resource?path=<exact-index-member>` downloads one named file, verifying its actual size and SHA-256 before returning it. Preserve returned URLs and URL-encode parameters; do not construct filesystem paths. Invalid/unlisted paths return `404 agent_resource_unavailable`; missing/inconsistent package content returns `503 agent_skill_unavailable`. The ZIP must also match its advertised hash and size. Downloads use attachment disposition, `private, no-store`, `nosniff` and `X-Content-SHA256`. Limits: 256 resources, 2 MiB per file, 16 MiB total/ZIP and 128 KiB manifest. The manifest itself is returned as the index, not an arbitrary resource. Downloading/installing this static skill grants no credentials, Files access or background execution.
- `GET /bootstrap` -> `{ user:{id,displayName,isAdmin}, workspace:{id,name}, workspaces:[{id,name,role}], members:[{userId,displayName,role}], membersComplete:boolean, settings:{roles,staleDays,defaultCurrency,customFields,...}, capabilities:{canEdit,canManage,canExport,canManageMembers,files,notifications}, mode, version, readiness:{...} }`. Creates a personal workspace for a first authenticated user. Review seeds a separate fictional demonstration workspace by default; native starts empty. All subsequent requests may carry `X-Vansor-Workspace` header, otherwise the user's first accessible workspace is selected. User may choose/create workspace via POST /workspaces `{name}`.
- Native `readiness` reports local runtime metadata. `releaseChannel` is `stable` for a version without a SemVer prerelease suffix and `prerelease` otherwise. `appStorePublished` and `signedRelease` are `null`: this endpoint does not check App Store publication or verify the installed package's signature. A native runtime, stable version or signature file alone does not establish either fact. Use the actual App Store release and Nextcloud integrity verification when those facts are needed.
- `GET /records?kind=&q=&role=&status=&priority=&ownerId=&offset=0&limit=200&includeDeleted=0` -> `{items:Record[], total:number, offset, limit}`. Default max page 200, maximum 1000. All rows filtered by workspace membership and record ACL before counts. UI loads all pages for the present implementation, with a visible limit if necessary.
- `POST /records` -> `{record}` (201). Server sets IDs, workspace, timestamps, revision=1. Mandatory kind/name; other fields default sensibly. Validate typed fields, links, URI protocols and lengths. Validate any reference target is readable and in this workspace. Server controls owner/allowedUserIds against members. Restricted rows readable by owner, allowed users and workspace managers/admins. Editors cannot grant themselves manager rights. Viewer cannot mutate.
- `PUT /records/{id}` body `{...record, revision}` -> `{record}`. Whole record replacement, immutable id/kind/workspace/timestamps. Missing revision => 428; stale revision => 409. Never silently overwrite.
- `DELETE /records/{id}` body `{revision}` -> `{ok:true}`. Soft-delete; reject if still referenced by a live record, including fields above. Child references should be archived/removed deliberately first. No cascading hard delete.
- `POST /records/{id}/restore` body `{revision}` -> `{record}`. Managers only. Reject incompatible/dangling references.
- `GET /audit?offset=0&limit=100` -> `{items:[{id,recordId,recordName,action,actorId,actorName,createdAt,changes}],total}`. Must not leak restricted record names/values. Changes are field names only, never secrets.
- `GET /export?format=json|csv` -> downloadable response (application/json or text/csv). JSON `{schemaVersion:1,exportedAt,workspace,records}`. Export only readable active records. CSV directory columns id,kind,name,roles,status,priority,ownerName,email,phone,website,country,city,latitude,longitude,tags,description; spreadsheet-formula neutralization.
- `POST /import/preview` body `{records:[...RecordLike]}` -> `{valid:boolean,rows:[{index,valid,errors:string[]}],counts:{valid,invalid}}`. Max 1000 rows and 2 MiB. No writes. Create-only import assigns fresh IDs, ownership and user grants; restricted rows remain restricted to the importing owner and managers. Unique incoming IDs map canonical links to new records in the same batch, including references to later rows. Other references must already exist and be readable in this workspace. JSON export/import transfers the readable business graph, not historical revisions, audit events, workspace users, settings or actual Nextcloud file bytes. Those require a full Nextcloud backup/restore.
- `POST /import/commit` same body plus `{confirmed:true}` -> `{created:number, ids:string[]}`. All rows validated before any write, transactional import. Invalid batch rejects whole batch. No overwrite.
- `GET /settings` -> `{settings}`; `PUT /settings` -> `{settings}` managers only. Updates settings, cannot configure arbitrary fetched URLs. Provider map/geocoding is disabled in this release; offline geography + manual coordinates work without third parties.
- `GET /members` -> `{members,membersComplete}` in native contract 6 (`{members}` in earlier/review versions). `POST /members` body `{userId,role}`; `DELETE /members/{userId}` manager/admin only, Nextcloud users only. Prevent removing/demoting last admin. Review owner-only workspace can report membership management unavailable and do not simulate invitation.
- `POST /sample-data` explicit action -> `{created}`. Only when workspace is empty, managers only. Fictional demonstration data from shared/sample-records.json; native never loads automatically.
- `GET /files/{fileId}` native only -> file metadata and link if Nextcloud file access allows it; 404 otherwise. Review returns 501 with a helpful message.

Native create/update/delete/restore responses may additionally include
`integrations:{status,mode?,message?}`. Optional integration-state failures do not
roll back a successfully committed record. Clients must use the saved record's
revision for later edits and display synchronization failures separately.

### Native workspace access (contract 6)

Native workspace discovery includes current access inherited from existing
Nextcloud groups and Teams. Grants are app-owned rows, not copied user membership
or Files shares. Applicable roles combine by taking the strongest role. Groups
and Teams can grant `viewer|editor|manager`; `admin` remains a direct person.
Missing/failed membership providers do not preserve access through that provider.

| Method and path | Request or result |
| --- | --- |
| `GET /access` | `{revision,role,canManageGrants,canGrantManager,providers,grants,members,membersComplete}` |
| `GET /access/search?kind=user\|group\|team&q=...` | Manager-only native collaborator search; `{items:[{kind,id,displayName}],hasMore}`. Empty queries return no items. |
| `POST /access/grants` | `{kind:'group'\|'team',principalId,role,revision}`; upsert one selected principal and return fresh access state. |
| `DELETE /access/grants/{id}` | `{revision}`; remove only that workspace grant and return fresh access state. |

`providers.groups` and `.teams` each contain `available:boolean` and a `message`.
Each editable grant is `{id,kind,principalId,displayName,role,available}`. The grant
list is empty for nonmanagers. Effective members add `directRole:string|null`,
`enabled:boolean` and `sources:[{kind,id,displayName,role}]` to their ordinary
`userId,displayName,role`. Nonmanagers see only their own access sources.

`revision` is the current workspace revision, so other shared settings or member
changes can invalidate an access draft. Missing/invalid revisions return
`428`/`422 access_revision_required`; stale snapshots return
`409 access_revision_conflict`. Unknown grant fields/types/roles return
`422 invalid_access_grant`. Invalid search queries return `422 invalid_search`;
unavailable selected principals return `422 principal_unavailable`;
unavailable Teams/membership checks return an explicit `503`. The ordinary
workspace and manager/administrator access errors still apply.

The picker uses public `OCP\Collaboration\Collaborators\ISearch::filteredSearch`
and its native visibility rules. Team access uses the documented public
`OCA\Circles\CirclesManager` in the current user's session; no super-session,
native Team mutation or remote roster fetch is added. Search results never serve
as authorization evidence: current membership is checked independently.

All direct members are retained in the display roster; inherited member discovery
is bounded and reports `membersComplete:false` when truncated or unavailable.
Fresh targeted membership checks validate new owners, allowed recipients and
assignees independently of that list. An unchanged historical owner can remain
after revocation without regaining workspace access.

Existing individual `/members` routes remain available. Only workspace admins can
manage manager/admin roles or targets with those effective roles. The last active
direct administrator is protected. Removing a direct grant preserves per-record
allow-list entries when another current membership still applies. When removing
the person's final access, ownership must first be reassigned, including deleted
records. Group/Team revocation remains possible without rewriting historical
ownership. All subsequent record access still requires current workspace access.

Files, Calendar, Deck, Mail and restricted-record rules remain independent. See
[workspace access](WORKSPACE_ACCESS.md) for the user workflow. The standalone
review runtime does not simulate native group or Team grants.

## Native Nextcloud integrations

These routes share the native API base, authenticated session, workspace header,
JSON error shape and `Cache-Control: no-store`. Mutations require Nextcloud's
CSRF token. Choices and acknowledgements belong to the **current user and current
workspace**. They never alter another user's integration settings. The complete
behavior and limits are documented in [INTEGRATIONS.md](INTEGRATIONS.md).

### Discovery and personal settings

| Method and path | Request or result |
| --- | --- |
| `GET /integrations/status` | `{files:{available},calendar:{available,appEnabled},deck:{available,apiBase},settings,mode:'while-open'}` |
| `GET /integrations/calendars` | `{items:[{key,uri,name,color,writable:true,shared}]}`; only currently writable calendars returned through public `OCP\Calendar\IManager`; `uri` is the native collection identity, distinct from the integration `key` |
| `PUT /integrations/settings` | Flat settings object containing any of `calendarEnabled:boolean`, `calendarKey:string`, `deckEnabled:boolean`, `deckBoardId:number|null`, `deckStackId:number|null`; returns discovery/status object |
| `GET /integrations/pending` | `{recordIds:string[],deckRecordIds:string[]}` for pending accessible records and managed-event cleanup |
| `GET /integrations/records/{id}` | `{calendar:{status,lastSynced,error,eventCount,pendingCount},deck:{status,lastSynced,error,cardId,boardId,stackId,url}}`; source record must remain readable |

Both integration switches default to false. Enabling Calendar requires an
explicitly selected calendar the current user can write. Deck IDs must be
positive safe integers and the Deck app must be enabled. Settings changes in the
browser are serialized with its active synchronization queue.

Contract 6 Settings has independent Calendar and Deck drafts and saves only the
deliberately changed fields. A stale destination in the other connector does not
prevent pausing a connector. Destination creation uses the current user's native
CalDAV and Deck APIs; it is an explicit action and does not change sharing. The
Calendar creation URI is retained for safe discovery after a lost response. Deck
creates are not retried automatically: refresh and inspect the native board/list
before confirming another attempt. List creation requires Deck's management
permission, separately from card-edit permission. See [Settings](SETTINGS.md).

### Files

| Method and path | Request or result |
| --- | --- |
| `GET /integrations/files?folderId=...` | Browse the current user's root or accessible folder. Returns `{folder:{id,name,canUpload},items:[{id,name,type,mimeType,size}],total}`; at most 1,000 entries per directory result |
| `GET /integrations/files/{fileId}` | `{file:{id,name,mimeType,size,url}}` after current-user Files permission checks; may be used before a document record exists |
| `POST /integrations/files/upload` | `multipart/form-data` containing `file` and optional numeric `folderId`; returns `{file}` with HTTP 201 |

Uploads require a Relations editor-or-higher role plus Nextcloud folder creation
permission. The default destination is the current user's `Relations` folder.
An existing filename is preserved by choosing a nonexisting filename. The app
limit is 25 MiB, additionally constrained by the server's PHP upload limit.
Upload or selection never creates a share. The older `GET /files/{fileId}` route
continues to require an accessible linked document record as well as file access.

### Shared section folder setup (contract 6)

`GET /document-workspaces/settings` reports the existing shared section choices,
their own settings `revision`, and each section's actual `destination`,
`destinationExists` and `recommendedFolderName`. Unavailable folders do not expose
private names or paths. Individual changes use the existing revision-checked
`PUT` route; no GET creates folders.

| Method and path | Request or result |
| --- | --- |
| `POST /document-workspaces/settings/preview` | `{revision,folderId}`; read-only plan for a selected parent folder, with `parent`, `sections`, `canPrepare`, `permissionsNote` and `checkedAt` |
| `POST /document-workspaces/settings/prepare` | `{revision,folderId}`; create/reuse missing section destinations and return fresh settings plus `setup:{prepared,kept,checkedAt}` |

Both require workspace manager permission and the configuring user's independent
Files access. Preview actions are `keep`, `create`, `reuse` or `blocked`. Prepare
rechecks the plan under the settings lock and uses fixed child names: Funding,
Stakeholders, Products and Ideas, and Work. Existing configured sections and
record-folder bindings are preserved. Successful newly configured roots use
verified child IDs and an empty subpath; no files are moved, deleted or shared.
A failure can leave empty created folders while preserving saved settings. Refresh
and preview again; the next attempt discovers and reuses those folders. See the
[complete Files contract](document-workspaces-api.md) for response fields and
errors.

### Calendar plans and acknowledgements

- `POST /integrations/records/{id}/calendar/plan` with `{}` returns
  `{status,operations:[{id,method:'PUT'|'DELETE',url,uid,ics,calendarKey,deadlineId,etag,previousIcs}]}`.
  The server generates and persists a plan before browser execution. A previously
  tracked source that has been deleted or is no longer readable may produce only
  cleanup operations for the current user's existing managed events.
- `POST /integrations/records/{id}/calendar/result` accepts
  `{operationId,status:'synced',etag}` or `{operationId,status:'error',error}` and
  returns `{calendar:...}`. PUT success requires a nonempty ETag. An operation
  missing from the current plan produces `409 sync_plan_changed`.

The browser uses the standard same-origin CalDAV endpoint, not private Calendar
classes. Creation uses `If-None-Match: *`; updates/deletions use `If-Match`.
Resource names and UIDs are deterministic from workspace, record and deadline
identity. A lost acknowledgement is recovered only when the remote managed event
fields match the expected event; manual content changes remain conflicts.

### Legacy Deck plans and connections

- `POST /integrations/records/{id}/deck/plan` accepts
  `{boardId,stackId,cardId:null|number}`. It returns a connection plan containing
  those IDs plus `status`, `marker`, `title`, `description` and `duedate`.
- `POST /integrations/records/{id}/deck/result` accepts
  `{status:'linked',cardId}` or `{status:'error',error}` and returns the combined
  record integration status.

The frontend calls Deck's documented `/index.php/apps/deck/api/v1.0` API directly
with the current session, CSRF token and `OCS-APIRequest: true`. It lists boards and
stacks, reads a selected existing card, or explicitly creates a card. Existing
cards are linked without replacing their content. A created card includes a
stable source marker so a retry can find the card after a lost response. Card
creation is serialized across same-origin tabs when the Web Locks API is
available. Deck does not provide a server-enforced unique source key, so this is
not a distributed exactly-once creation guarantee across separate devices.

### Frontend integration lifecycle

`web/lib/integrations.js` exposes `getIntegrationStatus`, `getCalendars`,
`getDeckBoards`, `getDeckStacks`, `saveIntegrationSettings`,
`getRecordIntegration`, `syncRecord`, `syncPending`, `stopIntegrationSync`,
`connectDeckRecord`, `pickNextcloudFile` and `uploadNextcloudFile`.

The app runs a serialized queue after load, record changes/imports, and visible
refresh, including the 60-second permission refresh. Workspace switch/unmount
aborts the old generation. Linked Deck and Calendar work is checked in both
directions while Relations is open and on its next opening. No server job is installed.

### Deck task exchange

| Method and path | Request or result |
| --- | --- |
| `GET /integrations/deck/links` | Accessible task IDs linked for the current user/workspace |
| `GET /integrations/records/{id}/deck/exchange` | Current record, binding, local mapped snapshot, `memberIds`, `memberIdsComplete` and source marker |
| `POST /integrations/records/{id}/deck/exchange/preview` | `{boardId,stackId,cardId,snapshot}`; freezes the record revision, observed card and connection version, returning a short-lived token |
| `POST /integrations/records/{id}/deck/exchange/commit` | `{token,action:'connect'|'pull'|'push'|'observe',snapshot,importFields?}`; validates the preview/revision and records the acknowledged baseline |
| `POST /integrations/deck/import` | `{boardId,stackId,cardId,snapshot,relatedId?,visibility?}`; imports or reuses an accessible task, defaulting to restricted visibility |

The mapped task fields are title, description, start, deadline, completion, tags
and assigned users. A stable source identity and existing bindings recognize
repeat imports. Assignment to workspace members can be mirrored locally; other
board users remain assigned remotely. Funding, products and stakeholders use
linked follow-up tasks rather than replacement of their business fields.
The browser uses Deck's authenticated API to observe and write the card before
acknowledging a snapshot. Immediate comparison and readback detect changes, but
Deck does not enforce atomic conditional writes across this exchange.

In contract 6, `memberIdsComplete` describes the overall displayed roster. It
does not permit dropping an assignee omitted from that roster. State and preview
resolve the actual local/baseline/observed remote assignee IDs separately against
fresh membership. Use the preview's `memberIds` for the selected outbound update;
pull/import applies the same targeted check. Uncertain membership returns a
visible `503` before mapping or native writes. Confirmed nonmembers remain
Deck-only assignees, and group assignments are preserved.

### Calendar event exchange

| Method and path | Request or result |
| --- | --- |
| `GET /integrations/calendar/links` | Accessible linked record IDs for this user/workspace |
| `GET /integrations/calendar/events?calendarKey=&from=&to=&timezone=` | Events in the selected writable calendar and bounded inclusive local date range; browser IANA timezone is validated, with UTC as the API default |
| `POST /integrations/calendar/import` | `{calendarKey,uri,ics,etag,relatedId?,visibility?}`; imports or reuses an accessible task with the original event identity |
| `GET /integrations/records/{id}/calendar/exchange` | Linked event identities, status and any connection conflict |
| `POST /integrations/records/{id}/calendar/reconcile` | `{direction:'auto'|'pull'|'push',events:[{url,ics,etag}|{url,missing:true}]}`; reconciles mapped fields against the acknowledged local/remote snapshots |
| `POST /integrations/records/{id}/calendar/disconnect` | `{revision}`; keeps record and Calendar resources, suppressing this record's automatic synchronization |
| `POST /integrations/records/{id}/calendar/reconnect` | `{revision}`; explicitly resumes the retained connection identities |

Existing resources retain UID, timezone, duration and alarms. Imported event
title, description, tags, dates and completion map to a linked task; generated
deadline events map changes back to the specific source date, named-date ID or
funding phase.
Recurring series are rejected instead of flattened. Invitation changes require
Calendar's own workflow. A local change and a remote change produce a conflict
until the user chooses a direction. The subsequent outbound plan still requires
the current CalDAV ETag. Disconnect does not delete the source event.

### Shared state and partial failures

Integration-state writes use a shared per-user/record lock and fresh reads.
Unchanged Deck/Calendar subtrees merge with the current stored state; a stale
write to the same subtree returns HTTP 409. This protects a connection created by
another request. Settings forms submit only deliberate field changes.
Record persistence is independent from optional remote synchronization: responses
report committed local changes even if the following outbound write fails, so
the UI refreshes the saved revision. A failed operation remains retryable.

### Mail query plans and private client results (contract 5)

| Method and path | Result |
| --- | --- |
| `GET /integrations/mail/status` | Authenticated Mail capability state with `execution:'client-public-ocs'`, `messagesIncluded:false`, `indexedOnly:false`, version, `openMailUrl`, `setupMailUrl` and `refreshSeconds:60`; supported Mail versions additionally return fixed `publicApi` endpoint templates. |
| `GET /integrations/records/{id}/mail?limit=25&direction=both&accountId=` | Record-ACL-checked query plan with `viewerId`, `workspaceId`, `recordId`, `recordRevision`, `effectiveRules`, `ruleCount`, query options and `checkedAt`. Executable plans have `status:'query-plan'`, `messagesIncluded:false`, `items:[]` and `nextCursor:null`. |

The server returns no mailbox contents. Empty plan `items` are not evidence of
no matching mail. An authorized client executes the advertised public Mail OCS
GETs using the same viewer's session or app password, preserves the Nextcloud
subdirectory, and applies exact recipient/domain matching. Mail independently
enforces account and folder access. Only the viewer's own accounts are included;
delegated accounts and shared, junk, trash, draft or non-selectable folders are
excluded when identified by the public response.

The supported version range is Mail **5.13.5 to below 6.0.0**. Status can be
`not-installed`, `unsupported-version`, `disabled` or `no-rules`; HTTP 200 alone
does not establish mailbox connectivity. Native errors preserve the standard
JSON error shape and private/no-store response headers. A server `cursor` from
the former indexed adapter is rejected with `mail_client_pagination_required`.

The reference browser consumer returns private messages and a client-only
continuation object, bound to viewer, workspace, record revision, rules, query
options and owned account identities. Each message contains
`id,accountId,mailboxId,subject,sentAt,snippet,hasAttachments,unread,direction,
matchedBy,url,from[],to[],cc[],recipientsTruncated`. The combined result also
reports `queryIncomplete`, `timestampLimitReached` and `recipientsTruncated`.
Messages, BCC addresses and continuation state are never stored in shared
records or browser local storage. BCC can establish a match but is not displayed.

Mail's public timestamp-only pagination cannot guarantee complete enumeration
when more than 100 candidates share one timestamp. The consumer repairs normal
ties and explicitly reports saturation or remaining search work. Its GETs may
cause Mail to refresh its own folders/previews; the integration does not send,
mark messages read, fetch full bodies/attachments or access Mail's database.
See [MAIL_TRACKING.md](MAIL_TRACKING.md) for the routes, matching behavior,
privacy boundary and verification scope.

Contract 6 adds `setupMailUrl`: a route-generated native Mail account-setup URL
for supported versions, otherwise null. Existing account reconnection remains
inside Mail's own account settings. Passwords and OAuth approvals stay in that
native/provider flow. Account discovery alone does not verify remote mailbox
login or message delivery.

### Installed app updates (contract 6 UI)

Nextcloud administrators can read the same-origin official App Store OCS API at
`/ocs/v2.php/apps/appstore/api/v1/apps?format=json`. The Settings client retains
only the installed `vansor_relations` entry and its offered version. This is a
read-only check against the server's cached catalogue; an error is not an
up-to-date result. Installation opens the app-specific native Apps screen and
uses Nextcloud's normal compatibility, integrity and password-confirmation flow.
Relations has no self-update endpoint, global update action or password store.
The standalone review runtime does not simulate this operation.

## Security and verification

Authenticated requests only. Nextcloud enforces CSRF on mutations; review enforces platform identity and same-origin mutation checks. Use parameterized SQL and safe text rendering. No external URL fetches. Browser requests do not create migrations. Persist schema migrations separately. Concurrent write guards and ACL must be tested. Cache-Control: no-store for API. All external links open with noopener noreferrer. Offline map uses bundled Natural Earth public domain geometry and bundled Leaflet.

Distinguish a standalone review-service build from a preview running actual Nextcloud when reporting verification. Clearly identify fictional sample data and never label an unsigned artifact as an App Store release.
