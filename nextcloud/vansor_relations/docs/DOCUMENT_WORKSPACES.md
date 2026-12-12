# Document workspaces and checklists

Document workspaces connect a Relations record to ordinary Nextcloud Files. The app keeps the requirements and live progress together; users can also open the same documents directly in Files. A checklist keeps **preparation progress**, **file present** and **current version reviewed** separate.

## Section roots and folders

Configure a Files root for each of the four sections. Map, Overview, Gantt and other views display the same canonical records; they do not get separate document roots.

From `0.1.4`, **Settings → Connections** can prepare missing section folders
together: choose one existing parent, preview the changes, then explicitly prepare
the destinations. Existing section connections remain in place. You can also
choose a different folder for each section. See the [setup guide](SETTINGS.md#document-folders)
and [API/recovery details](document-workspaces-api.md#prepare-section-folders-together-contract-6).

| Section | Record kinds |
| --- | --- |
| Funding | `funding` |
| Stakeholders | `organization`, `person`, `site`, `relationship` |
| Products & ideas | `initiative` |
| Work | `task`, `interaction`, `opportunity`, `project`, `agreement`, `document`, `view`, `feedback` |

For example, set the Funding root to `Workspace/Documents/Funding`. The record **Example opportunity** uses a child folder there when document storage is first needed. Merely opening a record, importing a checklist, or configuring the root does not populate empty record folders. The document service owns folder creation and server-local bindings; a CSV cannot bind an item to an arbitrary Files node.

Each record workspace has three stable categories:

| Category key | Folder name | Typical contents |
| --- | --- | --- |
| `supporting` | `SUPPORTING_DOCUMENTS` | Registration, declarations, certificates and other evidence |
| `background` | `BACKGROUND_DOCUMENTS` | Call guidance, forms, reference material and instructions |
| `proposal` | `PROPOSAL_AND_APPENDIX` | Proposal, budget, appendices and the documents being prepared for submission |

These are suggested uses, not restrictions on file types. A requirement can be optional or required in any category. The folder names stay fixed when the app language changes.

Nextcloud Files access applies independently of Relations access. A user who can read a Relations item does not automatically gain access to its Files folder. Document status must be calculated using that user's current Files permissions. Inaccessible or incomplete listings show **unknown**, never a misleading 0% or 100%.

## A simple preparation workflow

1. Connect the section to its Files root once.
2. Open a record and add the document requirements. Give each a short label, a category and, when known, an exact expected filename. Mark optional material as optional.
3. Add documents to the record's category folders through the app or directly in Files. Refresh the document view to check the current listing.
4. Link a requirement to actual file IDs, or let its exact expected filename match a file in its category. Several explicitly linked files can satisfy a single requirement, such as a proposal and separate budget.
5. Open and inspect the documents. Mark the current versions reviewed once their content is ready. Uploading or finding a file does not review it.
6. Resolve missing and unreviewed required items before submitting through the funding programme's own process.

The overview measures required checklist entries, not the number of files or bytes uploaded. Optional items remain visible but do not reduce required progress. An empty checklist, or a checklist containing only optional entries, is **unassessed**. It does not claim that a proposal is ready.

## Preparation colours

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

## Canonical record field

Every record kind supports `data.documentChecklist`. The same structure is accepted in the JSON record API and as quoted JSON in the CSV column `documentChecklist`.

```json
[
  {
    "id": "registration",
    "label": "Company registration",
    "category": "supporting",
    "required": true,
    "workflowState": "untouched",
    "expectedFileName": "Company-registration.pdf",
    "notes": "Check that the registration is current.",
    "fileIds": [],
    "reviewedFiles": []
  },
  {
    "id": "proposal",
    "label": "Final proposal and budget",
    "category": "proposal",
    "required": true,
    "workflowState": "untouched",
    "expectedFileName": "Proposal-and-budget.pdf",
    "notes": "Review the final version before submission.",
    "fileIds": [],
    "reviewedFiles": []
  }
]
```

| Field | Contract |
| --- | --- |
| `id` | Required, unique in this checklist; 1–80 letters, digits, hyphens or underscores. Keep it stable through edits and reordering. |
| `label` | Required nonempty text; at most 180 characters. |
| `category` | `supporting`, `background` or `proposal`; defaults to `proposal`. |
| `workflowState` | `untouched`, `underway`, `done` or `blocked`; defaults to `untouched`. Declared progress is independent from live file presence and review. |
| `required` | Boolean; defaults to `true`. |
| `expectedFileName` | Optional exact basename, at most 240 characters. Case-insensitive match within the chosen category. No slash, backslash, wildcard or control characters; `.` and `..` are invalid. |
| `notes` | Optional text; at most 4,000 characters. |
| `fileIds` | Up to 20 distinct positive integer Nextcloud Files IDs. If present, every ID must exist in the chosen category. These take precedence over `expectedFileName`. |
| `reviewedFiles` | Up to 20 distinct objects with positive integer `id` and nonempty `etag` of at most 200 characters. Only current matching versions count as reviewed. |

There are at most 100 requirements per record. Unsupported fields, duplicate requirement IDs, invalid IDs and guessed `done` or `complete` flags are rejected. The ordinary **128 KiB record-data limit** still applies after normalization; a maximum-sized value for every optional field is not a guarantee that the complete record will fit. CSV also retains its 50,000-character cell and 2 MiB batch limits.

An empty `expectedFileName` with no `fileIds` is **unlinked**. It never completes just because the folder contains some files. A named requirement uses all exact case-insensitive matches in its category; every matched file must be reviewed. When names differ only by case, use explicit IDs to make the intended selection clear. Folders and other category names do not satisfy a file requirement.

## Live progress and review semantics

The pure domain helpers share one contract:

```js
evaluateDocumentChecklist(checklist, files, {
  accessible: true,
  complete: true,
})
```

```php
DocumentChecklist::evaluate($checklist, $files, $accessible, $complete);
```

`files` is a flat, permission-checked current listing of files in the record's managed category folders. Each file includes `id`, `name`, `category` and `etag`; it can also contain `url`, `mimeType` and `size`. The service must set `complete=false` if the listing is truncated or cannot be fully read. Metadata from inaccessible listings must not be used to calculate readiness.

The result contains:

| Result | Meaning |
| --- | --- |
| `known`, `accessible`, `complete` | Whether the current listing can establish document status. |
| `requiredTotal` | Number of required checklist entries. |
| `presentRequired` / `percentPresent` | Required entries whose linked files are all present. |
| `reviewedRequired` / `percentReviewed` | Required entries whose matched files all have current review evidence. |
| `readyForReview` | At least one required entry exists, and all required entries have their files present. |
| `readyToSubmit` | At least one required entry exists, and all required entries have their current files reviewed. This is checklist readiness, not a funding submission or a legal/compliance certification. |
| `missing` | Required entries that are missing or unlinked. |
| `unreviewed` | Required entries that are present but need current-version review. |
| `rows` | Every normalized requirement, its current matching files and its status. |

Each row has `files` and `matchedFiles` aliases, `missingFileIds`, `present`, `reviewed` and `status`. Status is one of `unlinked`, `missing`, `present`, `reviewed` or `unknown`. A known missing row has `present=false` and `reviewed=false`. An unknown row has both values `null` and no matching-file metadata.

For inaccessible or incomplete listings, counts of present/reviewed entries and both percentages are `null`; both readiness flags are false. `missing` and `unreviewed` are empty because absence has not been established. With no required entries, percentages remain `null` and readiness remains false, even if optional documents exist.

A review is valid only when **every** matching file's current, nonempty etag equals the reviewed etag saved for that file ID. Editing or replacing a file invalidates its review. Deleting a linked file, or moving it outside the selected category, removes presence. A same-name replacement cannot silently replace an explicit ID. Renaming a file that is linked by ID retains its identity; a requirement linked only by filename must match its new name.

The explicit review action supplies the file IDs and etags shown to the reviewer. The server compares that set to its live listing and rejects the action if a file changed or another matching file appeared. Refresh and inspect the new version before reviewing again.

Changing a requirement's label, category, required flag, expected filename, instructions or selected file IDs clears its prior review. This rule is enforced by native and review API validation, including direct agent edits that resubmit an old review proof. Reordering requirements or selected IDs, trimming surrounding text, or changing filename letter case does not change the review scope. New records and new requirement IDs start without review evidence. An explicit review action can still set or clear evidence on an existing, unchanged requirement.

## Agent and spreadsheet handoff

Download the installed app's `import-contract.json`, field dictionary and full kind-specific CSV template. Every full template includes `documentChecklist`; the Funding starter and connected example include fictional document requirements. The machine-readable checklist contract specifies allowed properties, limits, defaults and transfer rules.

For preparation agents:

- Use stable requirement IDs and preserve the original source or instructions in `notes`.
- Propose explicit filenames and categories. Do not invent completion, receipt, submission or approval facts.
- Leave `fileIds` and `reviewedFiles` empty in a transfer. They refer to one Nextcloud server's files and versions.
- After import, use the authorized record document workflow to upload the files, inspect current file metadata and link IDs if needed. Importing checklist JSON alone does not upload documents or create folders.
- Re-read live status after writing a file. A remembered status is not proof that the current folder still contains the reviewed version.
- Leave document review as an explicit action. Human reviewers can inspect the same files in the app and in Nextcloud Files.

CSV and JSON imports preserve IDs, labels, categories, requirements, expected filenames and notes, but **always clear `fileIds` and `reviewedFiles`**. Native `DocumentChecklist::forImport()` and shared `forImportDocumentChecklist()` implement this rule. The original source is not mutated. Public templates contain no saved Files root, folder binding, permission grant or account credential. File contents must be transferred separately through Nextcloud Files.

The existing import workflow remains create-only with preview. Source record IDs connect records within a batch and are remapped by the server; they are not update keys. Checklist IDs are stable *within their record*. Neither CSV metadata nor a readiness indicator submits a funding application.

### Authentication and backup boundaries

Agents can use the existing authenticated app session and the document API identified in the record's manifest. Relations mutations retain Nextcloud session authentication and CSRF protection. This feature does not introduce an API key, an unattended scheduler or a built-in autonomous agent. Ordinary Nextcloud WebDAV access remains subject to that account's Files permissions. A manifest describes record, category, file and route identifiers; it grants no access by itself. Uploading through WebDAV does not mark a document reviewed or submit an application.

Section roots and record-folder bindings are stored in the installed app's instance/workspace configuration. They are **not included in the business-record JSON export**. Preserve them with the Nextcloud/server backup, alongside the actual Files data and app configuration. A record export preserves business requirements; restoring it to another installation requires reconnecting Files roots and folders, transferring files separately, and reviewing the current versions again. Import clears server-local checklist file IDs and review evidence even if their numeric IDs happen to exist on the new server.

## Implementation references

- Shared domain: `shared/document-workspaces.js`.
- Native domain: `nextcloud/vansor_relations/lib/Domain/DocumentChecklist.php`.
- Portable import contract: `web/lib/import/document-contract.js`.
- Focused domain and import tests: `web/tests/document-workspaces.test.mjs` and `nextcloud/vansor_relations/tests/Domain/DocumentChecklistTest.php`.

Transport routes, root configuration, folder creation and upload permissions belong to the native document-workspace service. Its API responses call the domain helper above rather than storing a permanent percentage that can become stale.
