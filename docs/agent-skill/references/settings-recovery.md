# Workspace settings, document roots and recovery

Read this when changing an authorized workspace policy, preparing a backup/recovery handoff or diagnosing capacity and permission failures. Use the actual authenticated base and workspace from [connection-api.md](connection-api.md). Companion settings and remote synchronization are separate; see [connectors.md](connectors.md).

## Contents

- [Choose the correct settings surface](#choose-the-correct-settings-surface)
- [Workspace policy](#workspace-policy)
- [Product and funding scoring](#product-and-funding-scoring)
- [Document roots and permissions](#document-roots-and-permissions)
- [Company appearance](#company-appearance)
- [App updates and secure sign-in](#app-updates-and-secure-sign-in)
- [Membership and workspace boundaries](#membership-and-workspace-boundaries)
- [Limits](#limits)
- [Backups and recovery](#backups-and-recovery)
- [Truthful handoff](#truthful-handoff)

## Choose the correct settings surface

| Surface | Read / write | Scope and guard |
| --- | --- | --- |
| Business policy | `GET /settings` → `{settings}`; `PUT /settings` with deliberate partial settings → `{settings}` | Shared workspace; `canManage`, manager/admin. Structured values supplied in the partial request must be complete. |
| Section document roots | `GET /document-workspaces/settings`; `PUT` same path with `{revision,section,folderId,subpath}` | Shared workspace; `canConfigure`; separate document-settings revision. |
| Calendar/Deck choices | `GET /integrations/status`; `PUT /integrations/settings` | Current user and workspace; does not change others' destinations. |
| Record content/access | `PUT /records/{id}` with complete editable record and current record `revision` | Editor-or-higher for accessible content; access changes also require owner/manager/admin. |

Do not confuse a document-settings revision with a record revision. Workspace policy accepts a partial body directly or wrapped as `{settings:{...}}`; use the direct partial form consistently. It has no client-facing settings revision field. The server guards its workspace write, but that is not permission to replay stale full settings. Reload and apply only deliberate changes; do not save unrelated values from an old form.

## Workspace policy

Recognized settings and defaults:

| Key | Default | Contract |
| --- | --- | --- |
| `roles` | `Customer, Prospect, Partner, Supplier, Investor, Shareholder, Research, Funder, Advisor, Authority, Other` | Complete string array, at most 40 entries of up to 80 characters; case-sensitive business relationship roles, not member permissions. |
| `staleDays` | `60` | Integer 1–3,650. |
| `defaultCurrency` | `EUR` | Three uppercase letters. Preserve currency on actual amounts; changing this default is not conversion. |
| `locale` | `en` | `en` or `da`. |
| `priorityWeights` | Five factory percentages below | Complete funding/legacy weighting object totaling 100. |
| `productPriorityRubric` | `null` | Product-only version-1 rubric or null; see below. |
| `fundingReminders` | `{enabled:true,daysBefore:7}` | Complete object; boolean plus integer 1–365. |
| `branding` | `{companyName:'',logo:null}` | Complete appearance value; passive SVG/PNG rules below. |
| `customFields` | `[]` | Complete list of at most 80 scalar-field definitions. |

Unknown workspace setting keys are rejected with `422 validation_failed`. There is no arbitrary external fetch URL, geocoder, custom JavaScript formula or workflow-engine setting. Offline geography and manually verified coordinates remain supported.

For `customFields`, each definition has a unique `key` matching `[a-zA-Z][a-zA-Z0-9_]*` (at most 64 characters), nonempty `label` at most 100 characters and `type` in `text|number|date|boolean|select|url|email`. Optional `options` is a string array of at most 100 values, each at most 100 characters; `required` is boolean; `kinds` restricts the definition to supported record kinds. Values live in `data.customFields`, not at arbitrary new `data` keys. Configured values are type-checked; dates use a real `YYYY-MM-DD`; URL values must be safe HTTP(S) without embedded credentials. Adding a required field can make later edits fail until existing relevant records are completed: assess that impact before an authorized change.

Example of a valid partial reminder-policy change:

```json
{"fundingReminders":{"enabled":true,"daysBefore":14}}
```

The shared reminder policy affects managed DISPLAY alarms after successful Calendar reconciliation. It does not enable disconnected calendars, modify sharing, create a Relations scheduler or send email. Independent existing alarms remain. Do not configure email alarms, invitations or send jobs as a workaround; all outgoing email remains human-only.

## Product and funding scoring

Keep `productPriorityRubric` separate from funding `priorityWeights`. Read the current saved policy before changing definitions. These are decision-support criteria, not verified return forecasts or funding success probabilities.

| Stable built-in key | Factory meaning | Factory percentage |
| --- | --- | ---: |
| `valueScore` | Value to us | 25 |
| `easeScore` | Ease of delivery | 15 |
| `demandScore` | Customer evidence | 20 |
| `fitScore` | Strategic fit | 30 |
| `confidenceScore` | Evidence strength | 10 |

Funding weights use the complete object:

```json
{"priorityWeights":{"valueScore":25,"easeScore":15,"demandScore":20,"fitScore":30,"confidenceScore":10}}
```

Product policy shape:

```text
{productPriorityRubric:{version:1,criteria:[
  {key,label,question,weight,enabled,options:[label0,label1,label2,label3,label4,label5]},
  ...all five built-ins, plus optional custom criteria...
]}}
```

This shape is explanatory, not a literal JSON payload. Start from the GET result (or the app's complete defaults), retain all five built-in keys, and send the complete edited rubric as one partial setting. Exact constraints:

- Five through twelve criteria: retain the five built-ins; disable rather than remove their identities. Up to seven custom criteria.
- Every key is unique. Custom keys match `custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55}`. Preserve identities across renames; do not repurpose keys without assessing stored answers.
- Nonempty `label` at most 80 characters; `question` at most 240; exactly six nonempty `options` labels, each at most 80 characters, for ratings 0–5.
- `enabled` is boolean. `weight` is an integer 0–100. Enabled weights total exactly 100; disabled weights do not contribute.
- Built-in answers remain directly in `data.valueScore` etc. Custom answers live in `data.priorityRatings`, for example `{"custom_delivery_risk":3}`; at most 32 saved custom answers, including historical retired criteria.
- Ratings are integers 0–5 or `null` for unknown. Only enabled, positive-weight criteria count. The derived score is `round(sum(rating / 5 * weight))`; incomplete answers produce an explicit lower/upper range, not fabricated zeros.
- Active weighted built-in ease/fit zero answers retain their blockers. TRL, TAM, money and probability remain separate evidence; they do not automatically become answers.

`productPriorityRubric:null` preserves prior workspace percentages until an explicit rubric is saved. When funding percentages change while the product rubric is null, the server first captures the previous product percentages into a rubric. Restoring product defaults is an explicit choice; it does not erase answers or reset funding weights. There is no arbitrary formula/script engine.

After changing a rubric, reassess incomplete records through actual evidence. Keep unknown ranges visible and create follow-up work. Verify Products and Overview use the same scope and saved rubric; do not manufacture ratings to restore a previous top-three shortlist.

## Document roots and permissions

`GET /document-workspaces/settings` returns `{revision,canConfigure,shared:true,sections,permissionsNote}`. Each section includes `key,label,configured,folderId,subpath,root,status,canWrite` and, when unavailable, a reason. Evaluate availability for the current viewer, not merely the manager who configured it.

| Section key | Canonical record kinds |
| --- | --- |
| `funding` | `funding` |
| `stakeholders` | `organization`, `person`, `site`, `relationship` |
| `products` | `initiative` |
| `work` | `task`, `interaction`, `opportunity`, `project`, `agreement`, `document`, `view`, `feedback` |

For an authorized manager change, send `PUT /document-workspaces/settings` with the **current settings revision**, one `section`, existing positive integer `folderId` and optional relative `subpath`. `folderId:null` clears that section's configuration; it is not deletion of existing files/bindings.

```json
{"revision":3,"section":"funding","folderId":123,"subpath":"Document/Funding"}
```

The values above are illustrative: replace revision and ID with observed values. The base folder must already exist and be readable/writable to the configuring user. Subpath permits at most 500 characters, twelve named levels and 180 characters per component; reject absolute/empty components, `.`/`..`, backslashes, controls and padded component names. Missing settings revision gives `428 settings_revision_required`; invalid revision gives 422; stale revision gives `409 settings_revision_conflict`.

Individual root configuration and reads create no folders. The first valid upload, copy or explicit `/brief` save lazily creates the needed subpath, record folder and categories. Existing record folder bindings survive root changes and renaming; a root change does not relocate old documents. Naming conflicts allocate a new name rather than take over unrelated files. Map and Overview reuse canonical records and own no separate tree.

| Category value | Exact folder name |
| --- | --- |
| `supporting` | `SUPPORTING_DOCUMENTS` |
| `background` | `BACKGROUND_DOCUMENTS` |
| `proposal` | `PROPOSAL_AND_APPENDIX` |

A funding record has one document workspace across its application rounds; use explicit round prefixes for files and requirements. Do not assume the app creates a folder per round.

Contract 6 adds guided setup for missing sections. A manager sends `POST /document-workspaces/settings/preview` with current `{revision,folderId}` to inspect the proposed children of a selected parent. This performs no writes. The response includes `parent`, `sections`, `canPrepare`, `permissionsNote` and `checkedAt`; section actions are `keep|create|reuse|blocked`. Explicit `POST /document-workspaces/settings/prepare` with the same body rechecks rights/revision and creates or reuses only missing section destinations. Names are Funding, Stakeholders, Products and Ideas, and Work. Existing configured sections and record bindings remain unchanged; no file is moved, deleted or shared. The response is fresh settings plus `setup:{prepared,kept,checkedAt}` with verified destination IDs. Settings also report `destination`, `destinationExists` and `recommendedFolderName` per section. If creation is interrupted, read settings and preview again; empty created folders can remain and are reused. Do not blindly replay a stale revision or clear existing section choices to make setup proceed.


Record visibility and Files sharing are independent. Connecting a folder does not share it. A restricted record does not make an already-shared folder private. Confirm the audience before saving record/mail details there; do not widen sharing to fix access errors. A Relations editor still needs the required Files rights.

Use the record's live manifest for exact upload/copy/review endpoints. `POST /document-workspaces/records/{id}/brief` with current `{revision}` creates `RECORD_INFO.md`, `RELATIONS_RECORD.json`, `CHECKLIST.json` snapshots, with collision-safe alternative names; it does not overwrite existing work. These are dated snapshots: editing them does not update the database. File presence, current-version review and programme compliance remain different facts. `workspace.progress.readyToSubmit` certifies only the implemented required-document/version condition, not human signoff or submission.

## Company appearance

Send a complete `branding:{companyName,logo}` value inside partial `PUT /settings`. This affects the selected Workspace workspace only, not global Nextcloud branding. Empty company name and `logo:null` use the neutral example appearance; your actual logo must be supplied before claiming it is used.

Logo shape is `{fileName,mimeType,content}`. `companyName` is at most 120 characters without control characters; `fileName` is a simple nonempty filename, at most 180 characters, without path separators/controls. Supported forms:

- `image/svg+xml`: raw UTF-8 SVG string in `content`, at most 256 KiB. Passive supported shape/path/text/gradient elements only; no scripts, event handlers, external references, style blocks/attributes, embedded images, foreign content, document entities, CDATA or processing instructions. At most 2,500 elements and depth 32. Use a plain exported SVG or PNG for complex styled artwork.
- `image/png`: base64 PNG string without a data-URL prefix; decoded size at most 256 KiB and dimensions 1–4,096 pixels in each direction. The server checks its signature and dimensions.

SVG stays vector artwork displayed as an image. Invalid branding returns `422 validation_failed` with field `branding`; do not weaken validation or fetch a remote logo URL as a substitute.

The Company appearance form also accepts local JPEG/WebP images and larger PNGs up to 5 MiB, with dimensions up to 4,096 pixels in each direction. It checks that the image decodes, then converts these raster uploads to a compact PNG within the stored 256 KiB limit; the original local file is unchanged. For SVG uploads, the form can flatten simple local class rules and allowlisted inline presentation styles into plain attributes, removing unused namespace declarations and editor `data-*` labels. It preserves supported vector geometry, then runs the same strict stored-SVG validator. Complex selectors, scripts, external resources and unsupported effects are rejected; export such artwork as a PNG. These are browser preparation steps, not additional API image types or permissions. Preview changes are local until **Save company appearance** is selected; success is reported only after a fresh settings read confirms the saved branding. If that read fails, reload Settings before retrying instead of assuming the save failed.

## App updates and secure sign-in

Settings has Connections, Appearance, Workspace & data, and Updates & help sections. Changes in each card remain drafts until saved. The Calendar/Deck cards can create personal destinations through their native APIs; do not broaden sharing to make a connection work. Mail credentials and OAuth remain in the native Mail/provider setup or account-reconnect flow. Relations does not store a second password, and Files/Calendar/Deck reuse the current Nextcloud session.

A Nextcloud administrator can select **Check for updates** in Updates & help. It reads the same server's official `/ocs/v2.php/apps/appstore/api/v1/apps?format=json` API, retaining only this app's installed and offered versions. This reflects the server's cached catalogue; a failed check is an error, not proof of being up to date. Open the app-specific native Apps screen for installation and any administrator confirmation, then reload Relations. There is no Relations self-update endpoint or global update action. Workspace administrator and Nextcloud administrator are different roles. Do not change server settings, update other apps or bypass cache/authentication controls to force an update.

## Membership and workspace boundaries

Read current bootstrap capabilities and `GET /access` in native contract 6. The access result is `{revision,role,canManageGrants,canGrantManager,providers,grants,members,membersComplete}`. It reports current effective membership, direct/inherited sources and provider availability. Earlier releases expose only individual `/members` operations; do not assume group/Team routes exist before checking capabilities.

Existing Nextcloud people, groups and Teams can receive workspace access. The native picker uses `GET /access/search?kind=user|group|team&q=...`, requires management permission and obeys Nextcloud's directory visibility rules. Empty queries do not enumerate accounts. Choose an observed `id`; do not guess a Team ID from its display name. This does not create accounts or add people to a native group/Team.

Authorized individual changes use `POST /members` with `{userId,role}` or `DELETE /members/{userId}`; success returns `{ok:true}`. Roles are `viewer|editor|manager|admin`; choose an existing active Nextcloud account. These routes do not invite an external email address. Only workspace administrators can manage manager/admin roles or people already holding those effective roles (`403 administrator_required`). Keep at least one active direct administrator (`409 last_administrator`).

Authorized group/Team grants use `POST /access/grants` with `{kind:'group'|'team',principalId,role,revision}`. Roles are `viewer|editor|manager`; administrator is individual-only. Only workspace administrators can add/change/remove manager grants. Remove one grant with `DELETE /access/grants/{id}` and `{revision}`. These calls return fresh access state. The access revision is the workspace revision, distinct from the document-settings revision: other shared settings or membership changes can invalidate it. Missing/invalid revision gives `428`/`422 access_revision_required`; a stale snapshot gives `409 access_revision_conflict`. Refresh and review instead of blind retry. Unknown/unavailable principals cannot be added just by supplying their ID.

Permissions combine by the highest currently applicable role. A person can have direct access plus several group/Team sources; removing one does not revoke the others. Current native membership, including authoritative inherited Team membership, is rechecked; provider failures do not retain a previous grant as access. Groups/Teams stay managed in their own Nextcloud interfaces, and existing individual administrator anchors remain. Record visibility and all Files/Calendar/Deck/Mail permissions are independent; granting Relations access never shares those resources.

Members include `userId,displayName,role,directRole,enabled,sources`; each source is `{kind,id,displayName,role}`. Nonmanagers see only their own sources and no editable grant list. All direct members remain visible; inherited rosters are bounded to 1,000 entries and may be incomplete. `membersComplete:false` is not evidence that an omitted person has lost access. New record owner, allowed recipient and assignee selections use fresh targeted membership checks, independent of the displayed list. An unchanged historical owner can remain after revocation without regaining access.

Removing a direct grant clears record allow-list entries only when no other current membership remains. It fails with `409 ownership_transfer_required` if the person would lose their final access while owning records, including deleted ones; reassign deliberately. Group/Team grant revocation and native membership changes remain effective without rewriting historical ownership. Workspace administrators can subsequently reassign those records. Do not delete records/audit history, grant yourself access or change a native group merely to overcome a failed operation.

After a mutation, read actual access again before reporting its effect; a timeout can follow a committed change. Refresh the current user's bootstrap/capabilities when their role may have changed. An accepted save followed by failed readback is unconfirmed, not permission to replay a create/remove automatically. `503 membership_unavailable` or `teams_unavailable` requires resolving the native availability problem, not interpreting the response as no members.

`POST /workspaces` with `{name}` returns `{workspace:{id,name,role:'admin'}}`, HTTP 201. Name length is 1–150 characters; an account is limited to 50 accessible workspaces for creation. Creation is an explicit action, not an ordinary bootstrap check. `POST /sample-data` is manager-only, requires an empty workspace and creates fictional examples; never run it on a live dataset as a repair step.

## Limits

Check installed capabilities and validation errors when versions change. The following limits are present in this implementation:

| Area | Limit |
| --- | --- |
| Record `data` | 128 KiB for the whole detail object; nested limits do not override it. |
| Ordinary JSON request/import batch | 2 MiB; import at most 1,000 resulting records. |
| CSV preparation | 2 MiB, 1,000 source rows, 128 columns, 50,000 characters per cell; resulting records still capped at 1,000. `.xlsx` is preparation material, not direct import input. |
| Record list | Default 200, maximum 1,000 per page; follow pagination. |
| Funding | 50 application rounds, 200 programme phases, 100 named dates and 100 payments per application. |
| Record named dates | 100 `scheduledDates` entries. |
| Funding partner metadata | 50 needs, 200 assignments, 100 task IDs per assignment. |
| Document checklist | 100 requirements; 20 explicitly linked files per requirement. |
| Document category listing | 500 direct children per category; inaccessible/truncated state has unknown readiness. |
| Document summary | 50 IDs per `/document-workspaces/summary` request; IDs string at most 2,500 characters. |
| Upload | 25 MiB, also constrained by server/PHP upload limits. |
| Generic Files browser | 1,000 entries per directory result. |
| Workspace inherited member display | 1,000 inherited entries; retain direct members and inspect `membersComplete`. Fresh selected-person checks determine authorization. |
| Integration settings/acknowledgements and Deck exchange request | 128 KiB. |
| Calendar exchange request | 2 MiB; event browse at most 200 results over at most five years. |
| Mail | 1–100 messages per page, default 25; 30 distinct values per explicit address/domain rule list. |
| Skill resources | 256 files, 2 MiB each, 16 MiB combined resources/ZIP; manifest 128 KiB. |

Split work into meaningful bounded batches without losing graph relationships. Keep detailed proposals, budgets and run evidence in files rather than large record fields. Do not truncate mandatory content to satisfy a limit and then mark it complete.

## Backups and recovery

`GET /export?format=json` preserves readable active business records as `{schemaVersion:1,exportedAt,workspace,records}`. CSV is a directory extract. Neither is a full installation backup. The app/skill ZIP preserves code/instructions, not live business state.

Preserve the normal coordinated Nextcloud database, configuration and Files backups for restoration, including the Relations tables/app configuration, document-root bindings and installed app versions. Companion Deck/Calendar state and private mailbox content need their own existing backup coverage. Never place secrets or a production database in a public release package or a general agent skill.

Portable record import assigns fresh IDs and importing ownership, remaps supported graph references, and clears server-local document file IDs/review proofs. It does not restore audit history, historical revisions, users, settings, section roots/bindings, file bytes, Mail accounts/content or native integration state. Reconnect actual destination files and re-review exact versions. Do not transplant native source identifiers blindly across unrelated servers.

Recovery procedure:

1. Establish which record/file/native operation actually succeeded. Preserve observed IDs, revisions, ETags, paths and error codes; redact secrets/private mail.
2. Obtain a fresh explicit-workspace bootstrap and current settings. Check the installed version and guide; do not operate against an assumed previous environment.
3. If restoring a full deployment, use the operator's approved Nextcloud restore process with a consistent backup set. A skill cannot reconstruct missing documents or credentials from metadata.
4. If importing a portable business graph, preview the exact bounded batch before authorized commit. Inspect destination IDs, owners and restricted visibility; avoid duplicate reimport after a lost response.
5. Re-read document roots/manifests, actual file content and permissions. Missing/truncated/inaccessible files keep readiness unknown. Review proofs belong to current file IDs/ETags.
6. Reconcile Deck and Calendar through their actual protocols before acknowledging success. On ambiguous native writes, inspect before retrying; retain pending/conflict state when unresolved.
7. Verify derived Overview, Map/date filters, Products rankings, Work and Gantt from the restored source fields. Charts and health reports are not independent databases to repair manually.

No generic idempotency key, distributed agent lock/lease or transaction covers all services. Coordinator task assignment does not create an exclusive server lock. Preserve stable application/date/checklist IDs within ordinary edits and use current record revisions; independent workers return proposed changes to a coordinator instead of racing full-record replacements.

## Truthful handoff

Report changed record IDs/revisions, saved file links/versions, configuration changes, connector states, gaps and next human actions. Distinguish a local save, successful native synchronization, a current document review and a human submission. The review endpoint does not enforce a separate human-only role; follow the workflow's human review requirements instead of claiming the server guarantees them.

Network health and feedback are review tools, not canonical business state. Feedback fields include `screen`, `severity:'idea'|'issue'|'blocker'`, `resolved`, `description`. Repair the actual missing/stale facts; never fabricate data to clear a warning. Use bootstrap `mode` and `version` to identify the installed runtime. Native `readiness.releaseChannel` describes the version's stable or prerelease channel; `appStorePublished` and `signedRelease` are `null` because bootstrap does not check those facts. Confirm publication from the actual App Store release and signing through Nextcloud integrity verification. A stable version, native runtime or signature file alone proves neither.

Implementation evidence: `docs/API_CONTRACT.md`, `docs/import-templates/import-contract.json`; native `WorkspaceService.php`, `RecordValidator.php`, `ProductPriorityRubric.php`, `PriorityWeights.php`, `FundingReminders.php`, `WorkspaceBranding.php`, `CustomFieldRules.php`, `DocumentWorkspaceService.php`, `DocumentWorkspaceStore.php`, `DocumentWorkspaceFiles.php`, `DocumentChecklist.php`, `AccessPolicy.php` and `ApiController.php`. Source-checkout paths for these PHP files are under `nextcloud/vansor_relations/lib/` in their `Service`, `Domain` or `Controller` directories.

## Shared and Team folder migration

Read the installed `documents.migration` capability before planning an existing-folder move. `POST /document-workspaces/migration/preview` uses the current document-settings revision, one section and a real destination folder ID. It is read-only. Exclude restricted records by default, including children linked to them. Never treat the configuring account’s Files access as proof that all workspace members may read the destination. A folder moves with every file it contains. The operator must confirm its native Files audience; included restricted records require a separate confirmation.

Start with the exact returned `planHash` and explicit confirmations. A request advances one record folder and returns a saved `migrationId`; subsequent steps use that identity. Read `GET /document-workspaces/migration` after any uncertain response before continuing. `paused` is not success, even with HTTP 200. Only `completed` confirms that the section’s destination for future folders changed. Stop retains already completed moves and bindings without rollback; inspect and re-preview meaningful source/destination changes. Only the original account resumes a journal, while another manager can stop it and prepare a fresh one under their own Files access. No endpoint creates a share or alters workspace grants.

Migration supports native local home sources and home-backed user/group shares, with local home/shared/Team destinations. Team-backed sources (including shares of Team folders) are blocked because public listings can hide descendants; use native Files for Team-to-Team moves and verify record connections. External, custom, remote, object and encrypted storage is rejected. Native encrypted descendants and nested bindings—including Files-hidden/deleted records—block an included source. Limits are 1,000 section bindings, 10,000 nodes per record, 50,000 nodes per plan, and 10,000 workspace records. Record mutations, app access/settings edits and new uploads/exports are blocked while a journal is running or paused; resume or stop it before other app changes. Native Files and external group/Team administration remain independent. The configuring account's access never certifies the audience of every moved file.
