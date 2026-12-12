# Move record documents into a shared or Team folder

A workspace manager can use **Settings → Connections → Document folders → Move existing documents to a shared or Team folder** to move an existing section into a folder selected through Nextcloud Files. Repeat for Funding, Stakeholders, Products and Ideas, and Work as needed. Supported sources are native local home folders and ordinary user/group shares backed by local home storage. Destinations can be native local home/shared folders or local Team folders that the configuring account can already read and write. External, custom, object, remote and encrypted storage is rejected before moving content. A share of an external mount remains unsupported even when its recipient can read and write it.

Existing **Team-backed source folders**, including shares of Team folders, are blocked before moving. Their native public listings can hide descendants, so the app cannot establish a complete source inventory. Use Nextcloud Files for Team-to-Team or Team-to-personal moves and verify the resulting record connections. Already-connected folders at the selected destination can remain in place; this does not authorize moving a Team source elsewhere.

## Preview and execute

1. Select the section and its existing destination folder. Restricted records and records that depend on them are excluded by default.
2. Preview the actual source folders, separate destination names for collisions, excluded records and blocking conditions. A preview never creates folders or moves files. Use **Show only blocked folders** to locate problems. This filter changes the list on screen only. Resolve every blocker before starting.
3. Check the destination's collaborators and native Files permissions. The preview verifies the current account; it cannot establish that every workspace member has the required access. Existing destination ACLs govern moved content. Workspace membership and Files sharing remain separate.
4. Confirm the audience. Including restricted records requires a second explicit confirmation. Each selected record folder moves with **all** its contents, including files that are not individually linked in a checklist.
5. Start the move. The app advances one record folder per request and saves its progress on the server. After every move it verifies native folder and file IDs throughout the folder. It changes the section's destination for future records only after all included moves are verified.
6. To use the same destination for the next section, reopen the completed migration and select **Use this folder for Stakeholders** (or the next section shown). This fills in the destination when it is still writable. It clears the restricted-record choice and both confirmations. Review a fresh preview before starting the next move. For separate section folders, choose another destination instead.

If the preview shows no folders to move, **Update destination** only changes where new folders will be created. The preview also counts records that do not yet have a connected folder.

The app calls Nextcloud's public native node move API; it does not copy files and invent replacement links. Existing checklist references, category bindings and document records continue to use their stable file IDs. Nextcloud may change ownership, effective access, ETags or backend metadata according to its native move semantics. Current-version reviews remain subject to the live ETag check.

Other sections, unbound folders, excluded records and soft-deleted records stay in place. A source containing another bound record's folder is blocked, including nested excluded, deleted and Files-hidden records. The internal exclusion index contains only record IDs; hidden record content is never exposed in a plan. Separate these record folders in Files before retrying. Unreadable or encrypted contents, nested mounts, a destination below a source, and move permission failures are also blocked before execution.

Collision names are allocated in the preview. At execution, the app verifies the actual destination parent identity and checks the target name again through Nextcloud 35's typed `BeforeNodeRenamedEvent`, after native path locks are acquired. A conservative native cache ID lookup also detects names hidden by destination ACLs without exposing their content. A concurrent Files creation aborts the rename rather than overwriting the newly created target. The temporary listener is removed after the move attempt.

## Interruptions and recovery

Migration is a sequence of native filesystem operations, not a transaction spanning Files and application settings. A failure can leave some folders at the destination and others at their source. Their existing record bindings remain usable through native IDs.

The saved journal records the original account, destination, source identities and per-folder status. **Refresh migration status** after a lost response. **Resume migration** reconciles the current folder location before performing another move. It never blindly repeats a preview as a new operation.

**Stop remaining moves** remains available while folders are moving. It waits for the current folder request to finish and then stops the saved journal before another folder starts. This preserves a move already in progress; it does not interrupt or roll it back. If the final folder has already completed, the migration finishes normally. A lost stop response is reconciled through the same status read as a lost move response.

A changed source, record revision, category, destination, access or collision pauses the operation. For a meaningful change, choose **Stop remaining moves**, inspect the folders, and create a fresh preview. Stopping reconciles any interrupted move it can still inspect, keeps completed moves and releases the temporary guard on app changes. It does not roll back moves or delete files. A manager can stop a journal even when Files access has been revoked, but only its original account can resume it, because the preview's Files permissions belong to that account.

While a migration is active, record creation/update/delete/restore/import, workspace settings and membership/grant changes, document-folder settings, and new app uploads/brief exports are blocked. These app operations use the same server lock as migration, so record visibility or a referenced ancestor cannot change between permission checks and a move. An already-running upload holds its record lock; migration pauses when that record is busy. Native Files clients and Nextcloud group/Team membership administration remain independent. Avoid reorganizing the selected folders or changing their audience while migration is running; this feature does not freeze external ACL administration or prove access for every collaborator. Changed identities are reported for inspection rather than silently remapped.

## Native API

These routes are native-only, under the installed API base, with `X-Vansor-Workspace`, authentication and ordinary CSRF protection for POST. All require workspace manager permission.

| Method and route | Purpose |
| --- | --- |
| `GET /document-workspaces/migration` | Current journal summary, status, counts, current-user destination access and `canResume` |
| `POST /document-workspaces/migration/preview` | Read-only plan for one section |
| `POST /document-workspaces/migration/run` | Start the reviewed plan, or advance/reconcile one journal step |
| `POST /document-workspaces/migration/stop` | Stop pending moves while retaining completed bindings |

Preview body:

```json
{"revision":3,"section":"funding","folderId":123,"includeRestricted":false}
```

`revision` is the current document-settings revision, not the workspace or record revision. `folderId` is an existing writable destination folder. A preview returns `planHash`, `canStart`, `destination`, `entries`, `futureRecords` and `permissionsNote`. Entry actions are `move`, `keep`, `excluded` and `blocked`; names allocated for a collision are part of the reviewed plan. Each included entry binds its current record revision, folder ID, source path/ETag, target name and recursive identity hash/count. The journal stores those hashes rather than every descendant ID.

Limits are 1,000 bound folders per section, 10,000 nodes per record folder, 50,000 nodes across a plan, 10,000 destination children and 10,000 workspace records in the exclusion index. Processed and queued nodes count against the inventory budget immediately; a limit aborts the preview before any move. The native directory-listing API returns a complete array for one directory, so an exceptionally large single directory still depends on the server's own listing/memory limits. Larger moves belong in native Files.

Start body adds the returned hash and explicit confirmations:

```json
{
  "revision":3,"section":"funding","folderId":123,"includeRestricted":false,
  "planHash":"exact hash from the current preview","confirmFilesAccess":true
}
```

When `includeRestricted:true`, also send `confirmRestrictedAccess:true`. The server recomputes the plan under the settings lock before saving a journal or moving anything. Later steps use only:

```json
{"migrationId":"exact returned journal ID"}
```

The same body stops a journal. Journal statuses are `running`, `paused`, `completed` and `stopped`. An operation that encountered a recoverable filesystem error returns `paused` with an `error` object; HTTP 200 alone does not mean migration completed. A lost response must be reconciled with GET. Completed journal IDs remain idempotent while that journal is current; a different journal ID returns `409 document_migration_changed`.

| Error | Next action |
| --- | --- |
| `settings_revision_required` / `settings_revision_conflict` | Refresh settings and preview again |
| `document_migration_preview_changed` | Review a fresh plan; no new journal was started |
| `document_migration_confirmation` | Confirm the actual destination audience |
| `document_migration_active` | Resume or stop the existing journal |
| `document_migration_source_changed` / `document_migration_binding_changed` | Inspect Files and records, stop, then preview again |
| `document_migration_collision` / `document_migration_destination_changed` | Inspect the changed destination and replan |
| `document_migration_identity_changed` | Inspect moved content and its native IDs before proceeding; no automatic replacement mapping is guessed |
| `document_migration_owner` | Use the original account or stop and preview with the current account |
| `document_migration_too_large` | Use native Files to move in appropriate batches |
| `document_migration_storage_unsupported` | Use a supported local native destination or handle the unsupported storage separately in Files |
| `document_migration_source_unsupported` | Move an existing Team-backed source through native Files; verify the retained record connections |

## Verification scope

`tests/native-integration/document-migration.php` exercises disposable Nextcloud 35 with checksum-pinned Team folders 23.0.1. It checks read-only previews; nested restricted and Files-hidden folders; a collision created after preflight; stale hashes and explicit confirmations; settings/upload/record/access guards; interrupted-move recovery; file/category/folder IDs; new-record destinations; stop/retry; native local cross-user shares; real home/share-to-Team moves and existing group member access; and rejection of Team-backed sources, non-local storage capabilities and native encryption flags. A native advanced-ACL fixture verifies that hidden destination content survives an attempted collision. Browser logic tests cover acknowledged continuation, lost responses and workspace changes. Domain tests cover cumulative inventory budgets. These tests cover their local fixtures; other Team ACL variants and third-party storage wrappers still require installation acceptance. No test establishes that every workspace member has the required Files permissions.

Public API references: [Nextcloud filesystem API](https://docs.nextcloud.com/server/stable/developer_manual/basics/storage/filesystem.html), [public Node interface](https://github.com/nextcloud/server/blob/stable35/lib/public/Files/Node.php), [typed rename event](https://github.com/nextcloud/server/blob/stable35/lib/public/Files/Events/Node/BeforeNodeRenamedEvent.php), [public share manager](https://github.com/nextcloud/server/blob/stable35/lib/public/Share/IManager.php), and [Team folders](https://github.com/nextcloud/groupfolders).
