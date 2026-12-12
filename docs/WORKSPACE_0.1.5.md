# VANSOR Workspace 0.1.5 — second implementation pass and continuation

**Later CI/CD iteration:** [FULL_UPDATE.md](FULL_UPDATE.md) describes the complete
GitLab release and optional AIO update flow. Its [current verification report](verification/full-update-0.1.5.json)
is separate from the feature checks recorded in this handoff.

**Source delivery:** `VANSOR_Workspace_0.1.5_iteration2_source.zip`.
This is the second local iteration of the unpublished 0.1.5 candidate, continuing
candidate commit `2dde9b40cd343c9923b171e944b4b1fa8d920fa3`. It supersedes the first
source ZIP for further development. The version remains 0.1.5 because neither
candidate has been published. The complete [request acceptance map](WORKSPACE_ACCEPTANCE.md)
connects each requested feature to its actual controls, source and checks.

This source candidate continues the preliminary Workspace changes against public
repository commit `8bce61f39d2fe8e101daf0719f1d04144d06bbf8`. The recovered patch
targeted that commit. Its FundingDeadlinesEditor precondition contained a stale
blob hash; the actual source and every replacement anchor were reviewed before
applying the changes. The original patch remains separate from this complete
repository.

The app remains `vansor_relations`, with the same PHP namespace, API routes,
database tables and existing connector identities. Version 0.1.5 changes the
display name to **VANSOR Workspace**. It does not create a replacement app or
require a database export/import. Document migration is an optional Files
operation, separate from the rename.

## Implemented scope

| Requirement | Result in this candidate | Main source |
| --- | --- | --- |
| General application name | Workspace labels in the native shell, app metadata and current interface. Existing Calendar UIDs, Deck markers and folder bindings remain compatible. | `appinfo/info.xml`, `PageController`, integration mappers |
| Funding name | Main navigation uses Funding and Opportunities. | `web/lib/navigation.js` |
| Full opportunity pages | Funding selections open saved information, application finances, partners, documents, mail and connected records on a full page. Map retains its sidebar. | `DetailDrawer.vue`, `records/FullRecordPage.vue` |
| Individual Gantt | Each funding/product page has its own schedule. Date actions open the Dates & milestones editor. | `FundingGantt.vue`, `RecordForm.vue` |
| Checklist colours | White = Not started, yellow = Underway, green = Done, red = Cannot be done. Preparation state is persisted and importable; file presence and version review remain separate facts. | `DocumentWorkflowState.vue`, `shared/document-workspaces.js`, `Domain/DocumentChecklist.php` |
| Overview pagination | Next Actions and Coming Up expose their full derived queues with Previous/Next; pages reset or clamp after relevant filter/count changes. | `OverviewView.vue`, `OverviewPager.vue` |
| Map improvements | More filters, bounded hover presentation, independent Stakeholders/Funding/Products categories and date/year filtering. Products use explicit linked locations; unlocated records remain listed. Map record selections continue to open the sidebar. | `MapView.vue`, `web/lib/map/` |
| Location picker | An offline map writes bounded coordinates for a linked location. Manual entry remains available; location precision is not invented. | `forms/LocationPicker.vue` |
| Stakeholder overview | Interactive, keyboard-accessible charts and scoped drilldowns. Counts and lists use consistent live-location/open-follow-up rules. | `stakeholders/StakeholderOverview.vue`, `web/lib/stakeholders.js` |
| Shared and Team folders | Read-only preview, explicit audience confirmation, restricted-record exclusions, native Files moves, a durable journal, resume/stop and a final section-root update. Supported storage and recovery limits are documented separately. | `DocumentMigration*`, [migration guide](DOCUMENT_MIGRATION.md) |
| Product roadmap | Stage cards and the timeline share a stage filter. Editors can change a product's stage and open its date editor. | `ProductRoadmap.vue`, `RoadmapStages.vue` |
| Product pages and diagrams | Saved TRL, commercial assumptions, weighted score contributions and explicit linked funding/stakeholder/work groups. Unknown values remain unknown. | `ProductVisuals.vue`, `web/lib/products/visuals.js` |
| Keep view state | Opening a full page retains the underlying view, filters, year and page. Returning restores that view. | `App.vue`, `web/styles/layout.css` |
| Work with Deck and Calendar | Open/overdue tasks, upcoming task links, work shortcuts, native companion links and an explicit synchronization action with error handling. | `integrations/NextcloudWork.vue` |
| Navigation cleanup | Six primary sections; focused stakeholder/work subviews and footer links replace More Tools. | `App.vue`, `web/lib/navigation.js` |
| Clearer deadline editing | Timing fields and phases are grouped in Dates & milestones, with expand/collapse, certainty, cutoff time/timezone and stable nested IDs. | `RecordForm.vue`, `FundingDeadlinesEditor.vue` |
| Agent workflow | The bundled operator guidance starts with products, then funding, actual applications and stakeholder/partner planning. Contract 7 exposes new checklist/migration capabilities. | `docs/agent-skill/`, `docs/agent-capabilities.json` |
| Manual App Store release | GitHub publication workflow and GitLab protected-tag manual signing/publication job; exact artifact verification and ordinary Store-install acceptance follow. | `.github/workflows/`, `.gitlab-ci.yml`, `scripts/publish-*.py` |
| Source ZIP | Deterministic complete editable source export with private/runtime/dependency exclusions and a checksum. | `scripts/release-source.py --format zip` |

## Further defects corrected in the second pass

### Pages, navigation and product roadmap

New funding records now open on full pages outside Map. Saving an expanded Map
record keeps it expanded, and priority assessment saves retain the original
record and browsing context. Reviewing funding returns to its opportunity,
instead of displaying the internal assessment record. Selecting the current
navigation section closes the open record properly.

The portfolio stage selector, roadmap stage cards, counts and timeline now share
one filter. Empty stages retain the controls needed to recover. Full pages have
direct Summary, Schedule, Documents, Work, Emails and Connections links, with
scroll/focus behavior and unique Gantt disclosure IDs. Documents reveals the
single existing panel lazily; changing records does not trigger a read of the
previous record's Files.

### Documents, migration and saved work

**Stop remaining moves** stays available during automatic document migration.
The acknowledged current folder finishes before the remaining journal stops.
An uncertain response is reconciled with the server journal rather than blindly
repeating a mutation. Completed migrations still finish normally.

File selection captures its original record and category. Switching records
before the native chooser returns cannot upload the earlier selection to a
different record. Mail tracking saves are similarly scoped; a late response
cannot close a newly opened editor. Duplicate application/checklist submissions
are guarded.

Application and Work deadlines retain their local time and timezone offset.
Same-day application obligations sort by their actual instants. Completed
projects and other completed work no longer leave unfinished derived dates in
the overview or timeline; an award or submission still leaves subsequent
obligations active. Stored milestone completion flags are not rewritten.

### Maps and settings

Map markers and offline geography follow the displayed world copy. Fit locations
uses the smallest longitude span across the date line; large bounds do not
overflow JavaScript's function argument limit. The location picker initializes
after it becomes visible, centres an existing selection correctly and provides
keyboard-usable map-centre actions. Saved coordinates remain canonical.

Workspace Settings refreshes untouched values while retaining local edits. A
pre-save read detects conflicting same-field changes observed before saving,
and the write contains only changed fields. A no-change save still refreshes the
parent app. This preflight is not an atomic compare-and-swap guarantee: another
manager can change the same field between the read and write.

Old settings, deleted-record, restore and workspace-creation responses cannot
populate a different account/workspace. Role changes cancel invalid requests
while preserving permitted draft input; account/workspace changes clear old
input. Restore clicks are serialized, and the deleted-record scan reports when
its 10,000-record limit prevents a complete inventory.

### Release verification

GitHub workflows now select explicit Bash, so a failed native PHP check piped
through `tee` retains its failing status. The GitLab native runner records
selected companion-test evidence and returns the actual subprocess failure.
Regression checks execute real failing commands to verify these behaviors.
No credentials are embedded in the repository or release artifact.

## Validation and release state

| Executed local check | Result |
| --- | --- |
| JavaScript and review-service tests | 514 passed, 0 failed, 0 skipped |
| PHP domain tests | 100 passed, 0 failed |
| Packaging/publication tests | 74 passed, 0 failed; actual Nextcloud trust root used |
| Operator helper/package tests | 22 passed |
| Authenticated native core and access, SQLite | 21 HTTP groups and 10 workspace-access groups passed |
| Authenticated native core and access, PostgreSQL 17.12 | 21 HTTP groups and 10 workspace-access groups passed |
| Document migration | 17 groups passed, including real Team folders and hidden-name collision preservation |
| Calendar / Deck exchange | 17 / 15 groups passed with the real JavaScript adapters |
| Named dates / multipart Files | 9 / 3 groups passed |
| Agent resources | 8 installed-discovery and 11 authenticated HTTP groups passed, plus 2 fixture guards |
| Builds and contracts | Native and review production builds, installed Nextcloud schema, 40 document mirrors, 38 operator resources and public API checks passed |

These are checks executed for the second iteration. Counts represent distinct
scopes, not a single combined test total. PostgreSQL verified the native PHP/API
source, which is unchanged from the first candidate; it does not certify browser
rendering. The refreshed SQLite instance also contains the current built assets
and bundled operator resources.

The [initial verification record](verification/workspace-0.1.5.json) retains the
earlier 13 document, 6 Mail, additional connector/funding/reminder and lifecycle
upgrade/restore results, Docker/add-on helper tests and dependency audit. Those
complementary checks were not repeated or relabelled as fresh second-pass results.
The dependency lockfile and native PHP runtime/schema did not change in this pass.

The native test harness also now turns uncaught assertions into a nonzero process
exit, so a host web exception handler cannot make an unsuccessful CLI check look
successful.

The [second-pass verification record](verification/workspace-0.1.5-iteration2.json) contains the actual
test results, environment and unresolved checks. The current
[release status](release-status.json) is a candidate receipt. Historical 0.1.4
publication, installation and live acceptance evidence is preserved in
[its own receipt](verification/release-status-0.1.4.json); it does not certify
these new changes.

Local validation uses a disposable Nextcloud 35.0.3 instance with fictional
accounts and records. No production server, real stakeholder, workspace
membership or live document folder is part of the test fixture. Native domain,
authenticated HTTP, Files, connector and packaging checks have separate scopes.
Unit tests and compilation do not establish browser rendering acceptance.
MariaDB could not start because this environment denied its required Unix
socket; no app checks ran on it. PHP 8.3/8.5, the exact hosted matrix and real
Docker remain unexecuted for this candidate.

The candidate is **unsigned and unpublished**. Required release gates are:

1. Run the exact uploaded source through the hosted CI matrix.
2. Complete browser acceptance on a disposable installation, including small
   screens, navigation, dates, map/chart drilldowns and the intended folder ACLs.
3. Use the existing app-specific Nextcloud certificate and key to sign the
   verified immutable tag.
4. Publish the exact signed archive and verify ordinary Store discovery and
   fresh installation.
5. Perform the separately authorized production app update and scoped checks.

The previously observed Docker health-check failure on public main is not
reported as repaired solely because diagnostics were added. The new diagnostics
retain bounded, redacted container status/logs before cleanup. Real Docker
lifecycle execution remains a hosted/environment acceptance check.

## Continue from the complete source ZIP

Extract the `vansor-relations/` directory and upload its contents to the GitLab
repository root. Preserve the dot-prefixed workflow/configuration files,
including `.gitlab-ci.yml` and `.github/`. Dependency folders, local databases,
credentials, build caches and signing keys are intentionally absent.

```bash
npm ci
npm run check
npm test
python3 -m unittest discover -s tests -p '*_test.py'
python3 scripts/package-agent-skill.py --source docs/agent-skill --check
npm run build
php nextcloud/vansor_relations/tests/run.php
php scripts/check-public-api.php
python3 scripts/release-native.py pack
```

Use Node 24+, Python 3 and Nextcloud-compatible PHP/extensions. The final command
creates an **unsigned** native app archive for isolated testing. Full native
integration requires a separate disposable server; the tests create fixtures.

For GitLab publication, configure the protected release tag and the existing
app credentials exactly as described in [Release](RELEASE.md#gitlab-ci-and-manual-publication).
The public project/package URLs must be anonymously downloadable by the Store.
After the verify jobs pass for an immutable stable tag such as `v0.1.5`, the
manual **publish_appstore** job signs, verifies, uploads and submits the release;
the next stage checks installation through the official Store. Uploading source
alone does not publish an app update.

## Maintain the contracts

The native PHP implementation is authoritative. When fields or routes change,
update the shared schema, capability metadata, import declarations and bundled
operator references. Generate import templates, copy their contract/instructions
to the operator assets, mirror canonical native guides, then regenerate the
operator package. Keep source/native AGENTS copies identical.

Keep the public repository generic. Actual company records, contacts, product
plans and deployment configuration belong in private authorized workspaces.
The default uploads folder name and stable integration markers deliberately
retain their previous identities for existing installations.
