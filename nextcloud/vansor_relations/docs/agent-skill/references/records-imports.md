# Records and imports

Read this before any create, update or bulk import. The installed contract and current server response outrank an older packaged copy. No database or filesystem edits replace authenticated app writes.

## Record operations

The API paths below are relative to the discovered `apiBase`:

| Operation | Request and result |
| --- | --- |
| Discover context | `GET /bootstrap` |
| Discover agent contract | `GET /agents/capabilities`; `GET /agents/guide` downloads `AGENTS.md`. Both require Nextcloud authentication and return no business records. |
| List records | `GET /records?kind=funding&limit=200&offset=0`; result `{items,total,offset,limit}` directly at the JSON root, with no `ok`, `data` or `ocs` wrapper. Follow pagination; maximum limit 1,000. Filters also include `status`, `priority`, `ownerId`, `role`, `q`. |
| Read one current record with Files context | `GET /document-workspaces/records/{id}/manifest`; contains `record`, `recordRevision`, document state and endpoint paths even before a folder is initialized. |
| Create a record | `POST /records` with its full editable fields; result includes `record` and optional integration state. Save the returned server ID and revision. |
| Update a record | `PUT /records/{id}` with the current integer `revision` and **complete editable record**, merging changes into existing `data`. This is replacement, not JSON Patch. |
| Import prepared records | `POST /import/preview` with `{records:[...]}`; inspect errors, then `/import/commit` with the same records and `confirmed:true` only within an authorized import task. Create-only; no upsert. |
| Inspect audit | `GET /audit?offset=0&limit=100`; permission-filtered history of changes, not a document-content review certificate. |
| Export business records | `GET /export?format=json`; actual files, credentials, folder bindings and native companion records need separate backup. |

Editable record fields are `kind`, `name`, `roles`, `status`, `priority`, `ownerId`, `visibility`, `allowedUserIds`, `tags`, `data` and, on updates, `revision`. Preserve fields outside the assigned change. Use existing member IDs for ownership and task assignees. Record IDs are assigned by the server; do not generate an idempotency key and assume the server recognizes it.

On HTTP **409**, fetch the current record, compare the changed fields with your starting revision, and merge only nonconflicting work. Never simply replace the revision and replay stale data. **428** means the required version information is missing. **422** means correct the indicated validation field. **401/403/404** require checking authorization, workspace and record availability; do not widen access or enumerate hidden records. On a timeout after a create/upload, inspect current records/files before retrying: create, upload, copy and snapshot actions are not exactly-once operations.

Use the installed import contract and field dictionary as the authoritative field list. They are in the app's `docs/import-templates/` and downloadable through Import CSV. For a source checkout, use `docs/import-templates/import-contract.json` and `shared/detail-schema.json`. Never invent fields such as `application.ready`, `agentLocked`, `budgetLines` or `done` on a checklist. Structured supporting material belongs in files; approved scalar extensions can use the workspace's `customFields` contract.

## Prepare a safe import

Use `assets/import-contract.json` for the packaged field definitions and the installed Import CSV download for the current version. `assets/import-instructions.md` explains column mapping, JSON cells and references. Load only the relevant kind's definitions. A supporting requirements/budget CSV is **not** a Relations import file.

1. Paginate existing records; compare official call identifier, round, source and legal identity before creating anything. Similar names alone do not authorize a merge.
2. Separate genuinely new records from changes to existing IDs. The CSV/JSON importer creates new records; it never updates an existing funding call. Update known IDs with full revisioned PUTs instead.
3. Prepare the required columns for the target kind. Use UTF-8, ISO dates, decimal values without currency symbols and exact template headers. Multiple dates/applications/partners use the contract's structured JSON columns, not invented numbered columns. Unavailable money or ratings stay null/empty rather than zero.
4. Use only declared local-reference syntax from the import guide. Real server IDs must already exist and be accessible. Preview must resolve all cross-record links before commit.
5. Run preview, read every error and the actual normalized records, and reconcile counts. Commit the same reviewed payload once as part of the authorized operation. Record created IDs immediately.
6. Re-read records after commit and inspect canonical links. Imported file IDs, review proofs and connector identities are cleared by design; explicitly associate accessible local files and current integrations afterward.

## Repetition and partial failure

Track discovered keys and resulting IDs in the private run ledger, but treat the server as authoritative. A failed or interrupted create/import can have an ambiguous outcome: search the exact source identity before retrying. Do not retry an entire batch blindly. The app supplies neither generic idempotency keys nor a transactional operation spanning records and Files.

## Schema boundaries

The supported kinds are organization, person, site, funding, initiative, task, interaction, opportunity, project, agreement, document, relationship, view and feedback. There is no separate API kind for a budget, technology, proposal section, email, risk or work package. Use existing fields plus linked supporting files/tasks. New custom scalar fields require the workspace's actual configuration; a skill must not invent them in a record.

After an installed app upgrade, compare capabilities and import contract before continuing. Validate the **entire resulting payload**, including fields carried over from a saved or exported record, against the installed contract. A legacy/foreign field is not valid merely because it was in the input. If such a field appears, preserve the original snapshot and the value in a supporting draft, name the exact unsupported path, and block sending that payload until the owner or a verified migration resolves it. Do not silently drop it, invent a custom-field definition, or replay it as if the server would accept it. Separate preservation checks, schema checks and live acceptance in the review report; a local round-trip comparison cannot certify all three.
