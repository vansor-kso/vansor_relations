# Document workspaces: native Files API

Document workspaces connect a Relations section to an existing Nextcloud Files folder. They use the signed-in user's ordinary Files permissions. Choosing a root neither shares it nor changes existing sharing. A restricted Relations record does not make an already-shared Files folder private.

The API is part of the native Nextcloud app. Its base is normally `/index.php/apps/vansor_relations/api/v1`; subdirectory installations and pretty URLs may differ. The live manifest provides route-generated `apiBase`, endpoint paths, and the required `X-Vansor-Workspace` header. Use the same authenticated Nextcloud user and request protections as the rest of the Relations API.

## Roots and lazy folders

`GET /document-workspaces/settings` returns `{revision,canConfigure,shared,sections,permissionsNote}`. Each section contains `key`, `label`, `configured`, `folderId`, `subpath`, `root`, `status`, and `canWrite`. Contract 6 also returns `destination`, `destinationExists` and `recommendedFolderName`. Root/destination metadata contains `id`, `name`, `path`, `url`, and `canUpload`. The actual destination can differ from the selected root when a relative subpath is configured. Inaccessible roots or destinations expose no private folder name or path.

Managers configure a section with `PUT /document-workspaces/settings`:

```json
{
  "revision": 0,
  "section": "funding",
  "folderId": 123,
  "subpath": "Document/Funding"
}
```

`folderId` must identify an existing readable and creatable folder in that user's Nextcloud tree. The optional relative `subpath` does not need to exist. Valid sections are `funding`, `stakeholders`, `products`, and `work`. Funding records use Funding; people, organisations, sites and relationships use Stakeholders; initiatives use Products & ideas; other record kinds use Work. Map and Overview show these records without owning duplicate folders.

Setting `folderId` to `null` disconnects the section for future bindings. Changing a root never moves or deletes existing record folders. Settings use their own revision counter; stale writes fail with HTTP 409.

No GET endpoint creates a folder. The first valid upload, copy, or explicit save of record information creates the configured relative path, a record folder, and these category folders:

| API category | Folder name |
| --- | --- |
| `supporting` | `SUPPORTING_DOCUMENTS` |
| `background` | `BACKGROUND_DOCUMENTS` |
| `proposal` | `PROPOSAL_AND_APPENDIX` |

Names use the record title, such as `Example opportunity`. A same-name folder already in Files is preserved and a distinct name is allocated. Stable file IDs bind folders to records, so renaming or moving an accessible record folder in Files preserves the connection. A removed or inaccessible bound folder is reported as unavailable; it is not silently replaced.

## Prepare section folders together (contract 6)

The Settings picker can prepare the missing section destinations below an existing
parent. Both calls require a workspace manager, the current document-settings
revision, and the configuring user's ordinary Files permissions:

```json
{"revision":3,"folderId":123}
```

`POST /document-workspaces/settings/preview` performs no filesystem or settings
writes and returns:

```text
revision, parent, sections, canPrepare, permissionsNote, checkedAt
```

Each planned section contains `key,label,folderName,action,path,folder` and an
optional `reason`. Actions are `keep` for an existing configuration, `create` for
a missing writable child, `reuse` for an existing writable child folder, or
`blocked` for a collision or unavailable access. Folder metadata is returned only
after the current user's access check. The fixed child names are **Funding**,
**Stakeholders**, **Products and Ideas**, and **Work**.

`POST /document-workspaces/settings/prepare` uses the same body. It locks and
rechecks the settings revision, current manager permission, parent, every missing
section and the planned child names before creating anything. It reads back each
actual folder ID, then saves all new section choices together. The response is
the fresh settings object with:

```text
setup:{prepared:[{key,action:'created'|'reused',folder}],kept:[sectionKey],checkedAt}
```

Prepared roots use the child folder's real ID and an empty subpath. Existing
connections, including unavailable ones, are kept until deliberately changed
through the individual section action. Record bindings remain unchanged. The
operation does not move/delete files, add sharing or create record folders.

A failed operation can leave empty created folders while the original saved
connections remain unchanged. Refresh settings and preview again; the next
attempt reuses those folders. Repeating a completed setup preserves its revision
and does not duplicate folders.

| Error | Meaning and recovery |
| --- | --- |
| `428 settings_revision_required` | Read current settings before preparing. An invalid revision is 422. |
| `409 settings_revision_conflict` | Another settings change won; read and review a new plan. |
| `422 invalid_folder_id` | Select a valid existing folder from Files. |
| `403 document_folder_unavailable` | Current Files access does not permit the selected parent/destination. |
| `409 document_setup_unavailable` | At least one missing section is blocked; inspect the preview. |
| `409 document_setup_changed` | A destination changed during preparation; inspect Files and preview again. |
| `503 document_setup_incomplete` | Filesystem preparation was incomplete; inspect before retrying. |
| `423 document_workspace_busy` | Another settings operation holds the lock; refresh after it completes. |

## Read a record's documents

`GET /document-workspaces/records/{id}` returns:

```text
recordId, recordRevision, section, configured, initialized,
status, accessible, complete, canWrite,
folder, categories, files, checklist, progress, permissionsNote, checkedAt
```

`status` is `not-configured`, `pending`, `ready`, or `unavailable`. `pending` means the root is selected but this record has no folder yet. Each category contains its definition, folder metadata, direct files, `available`, `canUpload`, and `truncated`. Flat file entries contain `id`, `name`, `category`, `etag`, `url`, `mimeType`, and `size`.

Lists return at most 500 direct children per category. Nested folders can be opened through Nextcloud Files. Inaccessible or truncated listings make `complete` false and progress unknown. An unavailable folder cannot be treated as an empty completed folder.

`GET /document-workspaces/summary?ids=ID1,ID2` accepts at most 50 IDs and returns `{items,checkedAt}`. Each readable item includes record ID/revision, section, status flags, and live progress. Unreadable records are omitted without revealing whether they exist.

## Add documents

`POST /document-workspaces/records/{id}/upload` accepts multipart fields `file` and `category`. The app accepts files up to 25 MiB, subject to the server's own upload limit. Larger files can first be uploaded through Files, then copied using the next endpoint.

`POST /document-workspaces/records/{id}/copy` accepts JSON `{fileId,category}`. The selected file must be readable by the current user. Its source is preserved.

Both operations allocate a free destination filename. Their successful response is `{file,workspace}`. To connect the new file to one checklist item, also provide `checklistItemId` and the current record `revision`. This appends the new ID to that requirement, clears its prior review, and returns `{file,record,workspace}`. Stale revisions are rejected before creating folders or files. If a separate record update wins after the file is saved, the response preserves the file and includes a warning to refresh and connect it again.

## Checklist and human review

The normal record `data.documentChecklist` field contains up to 100 requirements:

```json
[
  {
    "id": "final-proposal",
    "label": "Final proposal",
    "category": "proposal",
    "required": true,
    "workflowState": "untouched",
    "expectedFileName": "proposal.pdf",
    "notes": "Check the application template before submission.",
    "fileIds": [],
    "reviewedFiles": []
  }
]
```

Use the normal revisioned `PUT /records/{id}` API to edit requirements. It expects a complete record: preserve its other top-level fields and merge the checklist into existing `data`. A partial replacement of `data` would discard unrelated details.

Preparation progress is stored separately in `workflowState`:

| Value | Label | Colour |
| --- | --- | --- |
| `untouched` | Not started | White |
| `underway` | Underway | Yellow |
| `done` | Done | Green |
| `blocked` | Cannot be done | Red |

A missing value on an older record becomes `untouched`. Set progress directly in
the checklist or its editor, or through the normal revision-checked record API.
Only these four strings are accepted; explicit `null`, colour names and unknown
states are rejected. Imports preserve declared progress while clearing local file
IDs and review proofs. Changing only progress keeps existing review proofs.
`done` does not establish file presence, current-version review, human approval or
submission. Missing files never change a requirement to `blocked` automatically.

Explicit `fileIds` take precedence over a filename and every listed ID must be present in the selected category. Otherwise, `expectedFileName` matches an exact, case-insensitive basename. A requirement without IDs or a filename remains unlinked. File presence and human review are separate counts. Empty checklists do not imply readiness. Imported files and review proofs are cleared because another server's IDs and approvals do not establish local completion.

After inspecting documents, review the exact versions shown in the current record response:

```json
{
  "revision": 4,
  "itemId": "final-proposal",
  "reviewed": true,
  "expectedFiles": [{"id": 456, "etag": "current-nextcloud-etag"}]
}
```

Send this to `POST /document-workspaces/records/{id}/review`. Use IDs and ETags from the displayed requirement's `files` or `matchedFiles` array. The server compares that exact set to the current Files listing. Changed versions, missing files, or a stale record revision return HTTP 409. This prevents a click from approving a newer version the reviewer never inspected. To clear review, send `reviewed:false`; `expectedFiles` is then unnecessary.

The response includes the updated record and document workspace. Current ETag changes invalidate review readiness. Nextcloud's ETag is the native version indicator; the app does not download and hash every document during ordinary views. No endpoint submits an application or approves content automatically.

## Agent manifest and explicit information snapshots

`GET /document-workspaces/records/{id}/manifest` is a side-effect-free JSON snapshot with `schemaVersion:1`, native endpoint paths, workspace header, current readable record, folder/file inventory, checklist, and progress. Agents should start here and respect the returned permissions and version checks.

`POST /document-workspaces/records/{id}/brief` with `{revision}` explicitly saves:

- `RECORD_INFO.md`: readable record information.
- `RELATIONS_RECORD.json`: the record and live manifest.
- `CHECKLIST.json`: requirements and their current progress.

These are dated snapshots, not a second editable database. Each save allocates new names when earlier snapshots exist, preserving human edits and prior exports. The response includes the actual saved file names and links. Before writing, the user must understand that these files inherit the chosen folder's existing Files permissions.

## Validation evidence

`tests/native-integration/document-workspaces.php` exercises real public Files APIs in the disposable Nextcloud 35.0.3 runtime. It covers lazy GETs, settings revision conflicts, path/upload preflight, file copying, duplicate-name preservation, checklist updates, review-version conflicts, external edits, stable IDs after moves, root changes, machine exports, record/Files access separation, viewer denials and missing folders. Guided setup also covers read-only previews, collisions, permissions revoked after a cached check, create/reuse/readback, settings preservation and retry recovery. Its own fixture folder is removed and database state rolled back. A valid multipart upload requires the separate HTTP/browser acceptance check because CLI inputs are not PHP uploaded files.

## Move existing section folders

Managers can preview and perform a journaled migration into an existing shared or Team folder. See [Document migration](DOCUMENT_MIGRATION.md) for the read-only preview, explicit audience confirmations, one-folder steps, nested/restricted exclusions, native identity checks, interrupted-response recovery and API. Ordinary root edits still affect future records only. The migration API is the explicit action that moves existing bound folders.
