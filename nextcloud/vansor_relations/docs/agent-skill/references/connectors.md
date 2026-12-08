# Calendar, Deck, Mail and Files connectors

Use the authenticated native API base and explicit workspace established in [connection-api.md](connection-api.md). All Relations paths below are relative to that base. A record save or plan is not a successful remote write. Never acknowledge an operation that was not performed and read back.

## Contents

- [Boundaries and discovery](#boundaries-and-discovery)
- [Guided connection setup](#guided-connection-setup)
- [Calendar read-reconcile-plan-execute-acknowledge](#calendar-read-reconcile-plan-execute-acknowledge)
- [Dates, imports and reminders](#dates-imports-and-reminders)
- [Deck task exchange](#deck-task-exchange)
- [Deck automatic and legacy connections](#deck-automatic-and-legacy-connections)
- [Private Mail through public APIs](#private-mail-through-public-apis)
- [Files access](#files-access)
- [Recovery and evidence](#recovery-and-evidence)

## Boundaries and discovery

Connector choices and acknowledgements belong to the authenticated user and current workspace. Record visibility and each companion app's permissions remain independent. Changing a destination neither grants permission nor migrates historical connections. Restricting a Relations record does not revoke a separate shared board/folder/calendar.

**Email is a human-only action. No agent sends email autonomously through any tool.** Do not send/reply/forward, schedule delivery, create email alarms, trigger invitations or use another script/browser to bypass this boundary. Prepare clearly labelled drafts in files/tasks. Matching a message or having an address never authorizes contact. Relations has no mail-send endpoint; its guide cannot revoke capabilities separately granted to the runner.

| Route | Request / result |
| --- | --- |
| `GET /integrations/status` | `{files:{available},calendar:{available,appEnabled},deck:{available,apiBase},settings,mode:'while-open'}`. |
| `GET /integrations/calendars` | `{items:[{key,uri,name,color,writable:true,shared}]}`: current user's writable calendars only. |
| `PUT /integrations/settings` | Partial flat object: `calendarEnabled:boolean`, `calendarKey:string`, `deckEnabled:boolean`, `deckBoardId:number|null`, `deckStackId:number|null`, `deckAutoLink:boolean`; returns status. |
| `GET /integrations/pending` | `{recordIds:[],deckRecordIds:[],automaticDeckRecordIds:[]}` for accessible pending work and managed-event cleanup. |
| `GET /integrations/records/{id}` | `{calendar:{status,lastSynced,error,eventCount,pendingCount},deck:{status,lastSynced,error,cardId,boardId,stackId,url}}`; readable source required. |

Calendar/Deck switches and `deckAutoLink` default false. Calendar needs an explicitly chosen writable `calendarKey`; Deck IDs must be positive safe integers and the app enabled. Submit deliberate settings changes only. Browser settings changes serialize with the active sync queue.

The shipped coordinator runs a serialized queue while Relations is open/visible, after record changes/imports and on refresh, including the 60-second permission refresh. It aborts the old generation on workspace switch/unmount. Linked records are rechecked on next opening. No Relations server job performs unattended Deck/Calendar sync. A headless client must implement this protocol, or honestly leave synchronization pending for the normal client.

## Guided connection setup

Contract 6 Settings gives Calendar, Deck and Mail separate connection cards, read-only access checks, clear drafts and explicit saves. Each save sends only deliberate connector fields. A stale destination in another connector does not prevent pausing the selected connector. **Sync connected work now** is a separate action that can perform pending native writes; a connection check itself is not a synchronization success.

Calendar creation uses authenticated same-origin CalDAV `MKCALENDAR` in the current user's own collection, for `VEVENT` only, with a retained random creation URI. Writable Calendar discovery now includes that `uri` as well as `key`; use the actual returned integration key when saving. On an uncertain response, rediscover the same URI before retrying; do not create a new calendar identity. Creation adds no attendees, invitations or sharing, and the selected destination must still be explicitly saved.

Deck creation uses its public API to create a board owned by the current user, or one list on a chosen manageable board. Card-edit and board-manage permissions are separate. Verify the actual returned board/list ID and ownership/permissions before saving the connection. Deck creates lack an idempotency key: after a lost response, refresh and inspect the native destination before the human confirms another create. Do not automatically retry it or add board members.

Supported Mail status also supplies `setupMailUrl`, a route-generated link to Mail's account setup; otherwise it is null. Existing account reconnection remains inside Mail's account menu. Passwords and OAuth approvals stay in that native/provider flow. Read the current user's accounts after returning. An account list confirms the account API, not successful remote mailbox login or mail delivery. Matching messages still requires the separate record-checked public OCS protocol below.

## Calendar read-reconcile-plan-execute-acknowledge

Let `C=/integrations/records/{id}/calendar`. Authenticate CalDAV separately using the same authorized Nextcloud identity; preserve returned same-origin event URLs and current versions.

1. `GET C/exchange` returns `{events:[{url,deadlineId,calendarKey,imported,name}],status,creationEnabled,hasDeadline,suppressed,reconnectAvailable,error,lastSynced}`.
2. Read **every** linked event URL using CalDAV GET. Retain its complete `ics` and real `etag`. For a genuinely missing event use `{url,missing:true}`; do not turn permission/network errors into “missing.”
3. `POST C/reconcile` with `{direction:'auto',events:[{url,ics,etag}|{url,missing:true}]}`. All linked events must be represented. Stop on conflict/error/disconnected/paused state. Compare competing changes and explicitly choose `direction:'pull'` or `'push'` when needed; never silently overwrite both sides.
4. `POST C/plan` with `{}` returns `{status,operations:[{id,method:'PUT'|'DELETE',url,uid,ics,calendarKey,deadlineId,etag,previousIcs}]}`. The server persists the plan before execution.
5. Execute each actual CalDAV operation: create with `If-None-Match: *`; update/delete with `If-Match` using the planned observed ETag. Send the supplied ICS for PUT. On HTTP 412, compare/reconcile instead of retrying unconditionally.
6. `POST C/result` with `{operationId,status:'synced',etag}` only after success, or `{operationId,status:'error',error}` after failure. Successful PUT requires a nonempty actual ETag; read it back when necessary. Successful DELETE uses `etag:null`. Re-read connection state and any changed record revision.

An obsolete operation yields `409 sync_plan_changed`. A previously tracked deleted/inaccessible source can produce only cleanup of the current user's managed events. Stable resource names and UIDs include workspace, record and deadline identity. Recover a lost acknowledgement only after the actual remote managed fields **and alarms** match the expected event; do not mistake a human edit for successful retry recovery.

Imported events preserve UID, duration, timezone and existing alarms. Pulls can update the mapped source fields; an outbound plan still requires the current CalDAV version. Missing resources or changed UIDs are conflicts to review. A disconnected record must not be silently reconnected.

## Dates, imports and reminders

### Named dates and source precision

Supported record kinds: `organization`, `person`, `opportunity`, `project`, `agreement`, `document`, `funding`, `initiative`. Use `data.scheduledDates`, at most 100 rows:

```json
{"id":"proposal-submission","label":"Submit proposal","dueAt":"2027-02-01T17:00:00+01:00","category":"proposal","notes":"Internal preparation notes","completed":false}
```

| Field | Rule |
| --- | --- |
| `id` | Stable, unique within the record; 1–64 ASCII letters/digits/underscores/hyphens. Server normalization can generate an ID if absent; preserve the returned ID. |
| `label` | Required nonempty UTF-8 text, at most 180 characters. |
| `dueAt` | Real `YYYY-MM-DD` for all-day or a timestamp with `Z`/numeric offset; no timezone-free timestamp. |
| `category` | `meeting`, `proposal`, `follow-up`, `decision`, `delivery`, `review`, `other`; default `other`. |
| `notes` | At most 4,000 characters; not copied into generated Calendar events. |
| `completed` | Boolean, default false; completion does not remove the date. |

An empty array removes the named dates; `null`, unsupported kinds and unknown row fields are rejected. Each row generates `scheduled:<id>`. Preserve IDs through renaming/reordering; replacing an ID removes/creates identities. Removing a row schedules only that row's managed-event cleanup. Calendar pulls update the matching row's `dueAt`, not its label/category/notes/completion; a removed source row can return `409 calendar_date_missing`. Independently edited rows can merge; competing edits to one date need resolution.

Do not invent precision for a month or provisional date. Only funding programme phases with `dateStatus:'confirmed'` generate events. Funding applications, named dates and supported programme phases keep separate identities. Named dates have no independent assignee field; use linked task records for assigned work. A submission or award does not complete later reporting/payment obligations.

### Event exchange routes

| Route | Request / response |
| --- | --- |
| `GET /integrations/calendar/links` | `{recordIds:[]}` for accessible linked records. |
| `GET /integrations/calendar/events?calendarKey=&from=&to=&timezone=` | Inclusive local-day range, valid IANA timezone; default UTC. Returns `{items:[{uri,uid,calendarKey,url,name,start,allDay,recurring}],truncated}`. At most 200 results and a range up to five years; narrow the range when truncated. |
| `POST /integrations/calendar/import` | `{calendarKey,uri,ics,etag,relatedId?,visibility?}`; read the actual event/version first. Returns `{record,created}` and reuses a known accessible identity. Default new-task visibility is restricted. |
| `POST C/disconnect` | `{revision}` from the current record; keeps record and Calendar resources, suppresses automatic sync. |
| `POST C/reconnect` | `{revision}`; explicitly restores retained connection identities. |

Existing-event imports create/reuse a linked task; title, description, tags, dates and completion map to that task. Generated event pulls affect their particular source date, phase or named-date ID. Recurring series are rejected instead of flattened. Keep invitation edits in Calendar's human workflow. Disabling creation is not equivalent to disconnecting an imported event. Do not create a duplicate manual event for an already managed obligation.

### Funding reminders

Shared workspace `fundingReminders` is separate from personal connector settings. Default `{enabled:true,daysBefore:7}`; manager/admin may send that complete value within partial `PUT /settings`, with integer `daysBefore` 1–365. It does not enable a disconnected member's Calendar.

One owned alarm is attached to each supported open funding deadline event: `ACTION:DISPLAY`, `TRIGGER;RELATED=START:-P<n>D`, marker `X-VANSOR-FUNDING-REMINDER:1`. Policy changes queue reconciliation while retaining event identity. Disabling reminders, completing the date, or completing/cancelling/archiving/deleting the source removes only that marked alarm. Unrelated alarms remain and may still fire. Never convert reminders to `ACTION:EMAIL` or create invitations. Calendar's configured client/server handles delivery after synchronization; past alarms do not promise retrospective delivery and Relations has no reminder daemon.

## Deck task exchange

Map only canonical `task` records. For funding, products or stakeholders create/link follow-up tasks instead of replacing their business fields. Native Deck base is `GET /integrations/status → deck.apiBase`, normally `/index.php/apps/deck/api/v1.0`. Preserve any Nextcloud subdirectory. Browser requests use the session, current `requesttoken`, `OCS-APIRequest:true` and JSON content type; Deck enforces board/card rights independently.

Let `D=/integrations/records/{id}/deck/exchange`:

| Step | Exact contract |
| --- | --- |
| Discover links | `GET /integrations/deck/links` → `{recordIds:[]}`; disabled Deck can return none. |
| Read local state | `GET D` → `{record,connection,local,memberIds,memberIdsComplete,sourceUrl,marker}`. Use current `record.revision`, mapped `local`, and the acknowledged `connection.baseline`. |
| Read real card | Locate its current list on the selected board and GET the complete card using Deck's API. Do not rely on abbreviated stack listings. |
| Freeze observation | `POST D/preview` with `{boardId,stackId,cardId,snapshot}` → `{token,...state}`. Captures record revision, observed snapshot and exchange version; token expires after 600 seconds. |
| Execute outbound work | If pushing, compare the card again immediately before mutation; write only supported mapped fields; read the complete saved card and verify the resulting snapshot. |
| Acknowledge direction | `POST D/commit` with `{token,action:'connect'|'pull'|'push'|'observe',snapshot,importFields?}` → `{status:'synced',changed,record,connection}`. |
| Import chosen card | `POST /integrations/deck/import` with `{boardId,stackId,cardId,snapshot,relatedId?,visibility?}`; imports/reuses a task. New tasks default restricted; known import returns `status:'existing'`. |

`pull` performs the Relations task write: **do not separately PUT the task before committing that preview**. Use `connect` with `importFields:true` only when intentionally adopting card fields. `push` acknowledges the actual outbound result; it is not itself a Deck write. `observe` records a fresh baseline/list location without inventing mutations. Expired/replaced tokens or changed exchange versions produce `409 deck_plan_changed`; a stale record revision also rejects commit.

Contract 6 adds `memberIdsComplete`, which describes the overall display roster, not the completeness of a selected-assignee decision. State and preview directly check the actual local, baseline and observed remote assignees against current membership, independent of roster truncation. Use the preview response’s `memberIds` for an outbound update; pull/import performs the same targeted check. Unknown membership yields a visible 503 and must stop mapping/native writes. An omitted display-list member must never be silently removed from a task. Confirmed nonmembers remain native Deck-only assignees.

Snapshot fields are exactly `{title,description,startdate,duedate,done,tags,assignees}`. Normalize `done` to a boolean, dates to timezone-qualified instants, and tags/individual-user IDs as order-independent sets. Remove only the final managed Relations source-link/marker footer from `description`. Preserve ordinary Markdown, unrelated links, existing all-day precision when the instant is unchanged, nonmember Deck assignees and group assignments. Local assignees must be workspace members; outbound assignees must also belong to the board. Do not add people to a board merely to force synchronization.

The managed footer consists of the returned `sourceUrl` and `marker`; preserve it on outbound writes. Stable source identity is `deck:<boardId>:<cardId>` in `data.customFields.deckSource`, maintained by the exchange. Same-board list moves retain identity; cross-board moves, missing cards or multiple marker matches require explicit review. Newly created unlinked cards elsewhere in Deck require explicit import; this is not whole-board mirroring.

### Native Deck operations used by the coordinator

These paths are relative to the discovered **Deck** base, not Relations. Let `B=/boards/{boardId}` and `K=B/stacks/{stackId}/cards/{cardId}`.

| Operation | Request |
| --- | --- |
| Browse | `GET /boards`, `GET B`, `GET B/stacks`, `GET K`. |
| Create card | `POST B/stacks/{stackId}/cards` with `{title,type:'plain',order:999,description,duedate,startdate?}`. |
| Update card | `PUT K` with `{title,description,type,owner,order,startdate,duedate,done}`; preserve original type/owner/order. `done` is a timestamp or null in native Deck, not the snapshot boolean. |
| Create missing label | `POST B/labels` with `{title,color:'0082c9'}`; reuse matching board label titles. |
| Add/remove label | `PUT K/assignLabel` or `PUT K/removeLabel` with `{labelId}`. |
| Add/remove individual user | `PUT K/assignUser` or `PUT K/unassignUser` with `{userId,type:0}`; preserve nonmember/group assignments. |

Read before label preparation, compare again before writing, and read after all operations. A partial label/user/card update is a partial failure, not success. Deck has no atomic conditional write across this sequence. Do not force over concurrent changes.

## Deck automatic and legacy connections

Opt-in `deckAutoLink` links existing/new eligible open tasks to the selected personal default board/list. Eligible tasks are owned by the current editable member, workspace-visible, not completed/cancelled/archived/deleted, with no existing card/source or separate manual pending destination. Every linked ancestor must also be available and workspace-visible. Restricted/inherited-restricted tasks require explicit connection. Disabling auto-link stops pending automatic attempts but does not disconnect existing cards.

For `automaticDeckRecordIds`, call `POST /integrations/records/{id}/deck/plan` with `{automatic:true}`. The returned plan includes the destination, `recordRevision` and attempt-specific `requestId`. Recheck that record revision and use the exchange's canonical local snapshot/marker/source URL for actual card creation, followed by preview/commit. The automatic plan is not a complete task export or proof of synchronization.

On automatic failure, `POST /integrations/records/{id}/deck/result` with `{status:'error',error,automatic:true,requestId}` using that attempt's ID. This prevents a late failed attempt from overwriting a newer connection. Never acknowledge an unperformed card write.

Legacy manual connection routes remain: `POST /integrations/records/{id}/deck/plan` with `{boardId,stackId,cardId:null|number}` returns those IDs plus `status,marker,title,description,duedate` and plan metadata; `/deck/result` accepts `{status:'linked',cardId}` or `{status:'error',error}`. The client must execute the real Deck operation first. Existing cards link without content replacement. Use task exchange for full task-field synchronization.

Before retrying ambiguous creation, search **all stacks of the selected board** for the stable marker, then hydrate the matching card. More than one match needs review. Browser Web Locks serialize same-origin tabs when available; they are not a distributed exactly-once guarantee across devices.

## Private Mail through public APIs

Store deliberate matching rules in `data.mailTrackingEnabled`, `mailIncludeContactAddresses`, `mailAddresses[]`, `mailDomains[]`. Both booleans default true when absent; valid `email`/`secondaryEmail` join address rules unless opted out. Each explicit list supports at most 30 distinct values. Use complete addresses without display names/wildcards and exact normalized domains. A domain does not implicitly include subdomains or prove that a conversation relates to the funding call.

| Route | Contract |
| --- | --- |
| `GET /integrations/mail/status` | Capability state with `{available,status,reason,version,accounts:[],openMailUrl,setupMailUrl,refreshSeconds:60,indexedOnly:false,execution:'client-public-ocs',messagesIncluded:false}`. Supported versions include `publicApi` endpoint templates and `status:'public-api-ready'`. |
| `GET /integrations/records/{id}/mail?direction=both&limit=25` | Record-ACL-checked query plan with `{viewerId,workspaceId,recordId,recordRevision,effectiveRules,ruleCount,checkedAt,limit,direction,accountId,items:[],nextCursor:null}` plus capability state. An executable plan has `status:'query-plan'`, `messagesIncluded:false` and `publicApi`. |

**These Relations endpoints return a plan, not messages. Empty `items` do not mean no emails matched.** `available:true` indicates supported capabilities; it is not evidence that a remote mailbox connection was checked. Read `status` on HTTP 200: `disabled`, `no-rules`, `not-installed` and `unsupported-version` are not executable. Do not issue Mail requests for paused or empty-rule plans. Mail **5.13.5 to below 6.0.0** is the supported range; other versions require review. The standalone review app reports that native Nextcloud is required.

Optional queries: `direction=both|received|sent`; integer `limit` 1–100, default 25; positive integer `accountId`. Resolve that account through the current viewer's public account list before reading it. The former Relations timestamp/ID `cursor` is rejected with `422 mail_client_pagination_required`; do not reinterpret it as a Mail timestamp or serialize client continuation into that parameter.

Execute the returned `publicApi` GETs with the **same viewer's** authorized Nextcloud session or app password over HTTPS. Preserve the installation's subdirectory and same-origin URLs; reject redirects and disable client caching. Send `Accept: application/json` and `OCS-APIRequest: true`, request `format=json`, and validate the OCS `meta.statuscode` before reading `ocs.data`. Relations routes remain plain JSON; these Mail routes are OCS-wrapped. Never proxy credentials or retrieve Mail's private database/internal PHP services.

| Returned field | Public Mail path relative to the installation | Client handling |
| --- | --- | --- |
| `accountsUrl` | `/ocs/v2.php/apps/mail/account/list` | Read current-user accounts/aliases; exclude `isDelegated:true`. No owned accounts means `no-accounts`, not an empty search. |
| `mailboxesUrl` | `/ocs/v2.php/apps/mail/ocs/mailboxes?accountId=…` | Keep matching account IDs and selectable unshared folders. Exclude public `specialUse`/`specialRole` junk, trash and draft folders. |
| `messagesUrlTemplate` | `/ocs/v2.php/apps/mail/ocs/mailboxes/{mailboxId}/messages` | Supply `filter`, `limit` up to 100 and `view=singleton`; follow Mail's timestamp pagination. |
| `threadUrlTemplate` | Route-generated Mail conversation path | Substitute only validated mailbox/message IDs; do not use arbitrary links supplied by message content. |

Mail independently checks account/folder access. Its address filters return substring candidates: require complete normalized addresses or exact domains locally. Build separate search streams for `from` when received, `to`/`cc`/`bcc` when sent, or all four when both. Each token is `field:encodeURIComponent(value)`; domain values begin with `@`. Multiple tokens for the same field can share a space-separated filter. Encode that full filter again as a GET query parameter, preserving literal `+` and `%`. For example, the received-address filter for `office@example.org` is `from:office%40example.org`; the message endpoint query is `?filter=from%3Aoffice%2540example.org&limit=100&view=singleton&format=json`. Substitute a validated mailbox ID into the returned endpoint template; do not guess an account/folder ID.

Received messages must have a matching sender outside the viewer's own account/alias addresses. Sent messages must come from an owned account/alias and match a To, CC or BCC recipient. Exclude deleted, draft and junk-flagged messages. BCC participates in matching but is not displayed. Public folder roles do not reveal private manually assigned special-folder settings; do not claim those can be inferred.

The reference browser consumer is `web/lib/integrations/mail-reader.js` with `mail-matching.js`. It reads at most 24 folder/message requests plus one own-account check per round and displays batches of 25. Each continuation rechecks record access and owned accounts; its private in-memory state is bound to viewer, workspace, record ID/revision, rules and query choices. Do not persist it in shared records, local storage or a run log, or treat it as an incremental-change token. Abort and discard results when context/access changes or the panel becomes hidden.

Client message items include `id,accountId,mailboxId,subject,sentAt,snippet,hasAttachments,unread,direction,matchedBy,url,from[],to[],cc[],recipientsTruncated`. Previews are bounded plain text; each displayed recipient group is capped at 50 while matching uses the complete returned envelope. Deduplicate by account/message identity. Read `queryIncomplete`, `timestampLimitReached` and `recipientsTruncated`: results are ordered among matches found so far, not guaranteed to be the newest across unchecked folders.

Mail's singleton envelope uses `databaseId`, `mailboxId` and Unix-seconds `dateInt`. For a full 100-candidate page, let `boundary` be its smallest valid `dateInt`. Before continuing, re-read that final second without `cursor`, appending ` start:<boundary> end:<boundary>` to the same filter. Deduplicate these inclusive tie results, then request older messages with `cursor=<boundary>` on the **Mail** endpoint. The cursor is exclusive and must advance to an earlier timestamp; reject a stalled page. An inclusive tie query returning 100 candidates may leave further same-time messages unenumerated. Preserve that warning and use Mail itself for full review; never claim an incomplete search proves no reply exists. A page shorter than 100 finishes only that folder/filter stream, not the other streams.

Relations does not send, mark messages read, fetch full bodies/attachments or use Mail's internal tables. Its public GETs may cause **Mail** to synchronize folders or hydrate its own previews; `indexedOnly:false` is deliberate. A successful cached-fixture test is not a live IMAP connectivity check. Use separately authorized Mail access for complete evidence.

Rules are shared record metadata; matching messages remain private to the authenticated account. Do not copy private mail into a broadly shared record/folder without authorization. Refresh the first page with an overlap for new messages, retaining your own deduplication/checkpoint state. Relations provides no Mail webhook, agent-run queue or mailbox-to-award/payment automation. Verify decisions against source content and leave award confirmation, payment recording and outreach under the required human process.

## Files access

| Route | Contract |
| --- | --- |
| `GET /integrations/files?folderId=...` | Current-user root or accessible folder → `{folder:{id,name,canUpload},items:[{id,name,type,mimeType,size}],total}`; at most 1,000 entries. |
| `GET /integrations/files/{fileId}` | `{file:{id,name,mimeType,size,url}}` after current-user Files checks, even before a document record exists. |
| `POST /integrations/files/upload` | Multipart `file` and optional numeric `folderId` → `{file}` with HTTP 201. Editor-or-higher plus folder creation rights; default is current user's `Relations` folder. |
| `GET /files/{fileId}` | Older route; requires an accessible linked document record as well as native file access. Standalone review returns 501. |

Generic upload limit is 25 MiB, also bounded by PHP/server limits. Existing filenames are preserved by allocating another name. Selection/upload never creates sharing. For record-specific structured folders, checklist linkage and version review, use `/document-workspaces/records/{id}/...` rather than the generic destination; discover those exact operations in the live manifest. Verify the actual returned file ID/name and current manifest after writing. A metadata link or created directory is not proof of present, reviewed content.

## Recovery and evidence

Integration-state writes use per-user/record locking and fresh state; unchanged connector subtrees merge, stale writes to a changed subtree return 409. This is not a distributed transaction across Relations, Files, Deck, Calendar or an external portal. General creates/uploads/copies are not exactly-once. A lost response requires inspection, not blind repetition.

Report local record revision, actual native IDs/ETags, last successful check, pending/error/conflict state and next action separately. Keep synchronized source fields current so Work, Gantt, Map date filters and overviews derive correct information. Do not change chart state as a substitute for source records.

Implementation evidence: `docs/API_CONTRACT.md`, `docs/INTEGRATIONS.md`, `docs/CONNECTED_WORK.md`, `docs/MAIL_TRACKING.md`; native `IntegrationController`, `CalendarExchangeController`, `DeckExchangeController`, `MailController` and their services; `Domain/ScheduledDates.php`, `FundingReminders.php`, `DeckSnapshot.php`, `MailRules.php`, `MailPage.php`; `web/lib/integrations/deck.js`, `deck-sync.js`, `calendar.js` and `transport.js`. Verify installed versions before changing the protocol.
