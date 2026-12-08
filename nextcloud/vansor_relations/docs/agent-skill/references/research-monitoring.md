# Research runs, updates and continuation

Read for an authorized funding search, an incremental refresh or a future recurring monitoring setup. This procedure operates through existing APIs; the app and skill do not contain a background research daemon.

## Define the authorized run

Use `assets/runner-profile.template.json` as a supporting configuration file. Specify the actual instance/base path, explicit workspace ID, human owner, secret-manager reference, approved sources, organisation/product scope, relevant territories/TRL/instruments, time horizon, change authority, output folder and resource limits. The template is disabled and has no credentials. Resolve missing mandatory values before a scheduled write run.

A human may authorize internal research, creation of evidence-backed opportunities/stakeholders, updates to known records, official-document downloads, draft files and preparation tasks within that scope. Do not ask again for every authorized write. A general profile does not authorize outreach, submission, signatures, account changes, broad sharing, purchases or replacing human decisions. Operator tool restrictions must enforce the no-email boundary; a Markdown rule cannot revoke a different tool's privileges.

Configure actual schedules only when the user requests one and the execution host, credentials, permissions, source scope, timezone and reporting destination are concrete. The profile alone schedules nothing. Do not announce a running monitor because the skill contains a cron example. Use the platform-adapters guide for runtime-specific setup; keep reports local/in the workspace rather than emailing them.

## Search and verify

1. Read the company evidence profile, current products/technologies and existing funding/partner records with pagination. Separate commercial goals from eligibility facts. Use the human's selected priorities rather than assuming every call is desirable.
2. Read the source register. Search current official programme portals, national/regional agencies and relevant institutions; use aggregators only to discover official leads. Track query, language, date window, pages checked and failures. Include amendments, FAQs, closing calls and later-stage obligations.
3. Open the official call and current attachments. Capture exact call identifier/round, source URL, update/version, terms, eligible applicants/locations/costs, partner rules, published budget basis, cutoff wording/timezone and unresolved portal details. Verify with primary documents; do not rely on a search snippet.
4. Compare with the saved source inventory. A different checksum, version, URL, date or deadline is a review signal; classify the actual semantic change. An inaccessible or failed fetch is not evidence that a call closed.
5. Record a checked-on date only for sources actually verified. Summaries must say which sources failed or were outside scope. Never describe a bounded source sweep as all funding opportunities worldwide.

## Reconcile without duplicates

Build a candidate key from the verified official programme/call identifier and round. A canonical official URL can help, but fragments, tracking parameters and locale aliases require careful normalization. Same name, same funder, or same city alone is not identity. Preserve distinct rounds and instruments.

Run `scripts/intake_plan.py` against normalized candidates and a fully paginated record snapshot for a conservative draft plan. It reports exact source/reference matches and ambiguous cases; it does not infer legal identity, fuzzy-merge records or write to the app.

The candidate input is a JSON array with unique `candidateId`, `name`, `sourceUrl`, optional `sourceReference` and optional `roundKey`. The snapshot input is `{"records":[...actual funding records...],"complete":true}` only after full pagination; otherwise set `complete:false`. Example candidate shape: `{"candidateId":"source-row-1","name":"Verified call title","sourceUrl":"https://agency.example.invalid/call","sourceReference":"Official call ID","roundKey":"2027"}`. Example values must be replaced with actual verified facts. Output actions are `review-update-existing`, `create-candidate`, `review-required` or `blocked-incomplete-snapshot`. Even an exact match is a draft plan requiring source/round verification and a current server read. Exit 0 means no unresolved identity/coverage flags, 1 means reviews/coverage blockers, 2 means invalid input; none indicates a write occurred. Inspect all matches and current revisions before acting.

For an existing call, fetch its latest manifest, compare changed fields against source evidence and PUT a complete merged record. Preserve historical applications, human decisions, payments, partner work, notes, ACLs and tasks. A new source amount must not overwrite an application's requested/awarded amount. Keep superseded official source files for audit; clearly label the current version.

For a genuinely new call, create a researched funding record and record the returned ID. Do not create a submitted application, award, payment or confirmed partner. A draft round can be created as preparation begins. If approval to pursue is unresolved, record a decision task. New facts and drafted tasks/files may be created within the run's explicit authority; large scope changes remain human decisions.

## Obtain and file programme material

Follow the documents-evidence guide. Download the actual official guidance/template/amendment rather than saving a link and claiming the file is present. Verify readable content/type/version, record retrieval details and checksum, then upload into `background`. Copy required supplied evidence into `supporting` only with permission and preserve its source. Use `proposal` for editable drafts and submission exports.

For a retry, inspect the manifest and source register before uploading. The server allocates new names on collisions; it does not deduplicate automatically. Verify the returned file ID/name/ETag, re-read the checklist, and merge a saved-but-unlinked file after a concurrent-edit warning. Keep detailed evidence/logs in files rather than exceeding record limits.

## Update the useful work

Translate material changes into the correct programme phase, application date, task, partner need, requirements matrix or draft section. Keep official and internal dates distinct. Re-evaluate candidate fit and consortium gaps early, including rich profiles beyond tags. Recheck budgets and affected narrative when a rule changes. Invalidate outdated file reviews instead of preserving a false green status.

Reconcile linked Calendar events/Deck cards with current permissions and snapshots. Execute an available record-scoped Mail query plan through the same viewer's public Mail API; an empty plan is not a completed search. Summarize actual observed messages with links and preserve incomplete-search warnings, without treating previews as the full inbox. A decision email creates a human review item; it does not automatically award funding. Private Mail excerpts must not be copied into a broadly shared run log.

## Checkpoints and failures

Use `assets/run-state.template.json` for a private supporting ledger: run ID, profile version, workspace, source/query coverage, candidate keys, record IDs/revisions, actual artifact IDs/checksums, performed operations, pending work, errors and next checkpoint. Write checkpoints after completed units of work. Keep secrets and full mail bodies out.

The server is authoritative after an interruption. Re-read any ambiguous create/upload/import/connector outcome before retrying. Bound transient retries with backoff; stop on authentication, permission or persistent schema failures and retain prepared drafts. On a conflict, compare both versions and merge only nonconflicting facts. Do not advance a source's last-success checkpoint on a failed or partial fetch.

Prevent overlapping scheduled writers using the runner's actual lease/job system if available. The app supplies no distributed lock or exactly-once transaction. When no lock exists, run one coordinator and serialize writes to the same record; a run-state file is not a robust cross-host lock.

## Report the run

Save a compact report with new/changed/unchanged/blocked opportunities, imminent verified cutoffs, partner gaps, files actually obtained, source failures, relevant observed mail and concrete human decisions. Link the exact canonical records and evidence. State the next scheduled run only when the scheduler reports it; otherwise say the workflow is prepared but not scheduled.
