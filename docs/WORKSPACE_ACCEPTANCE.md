# Workspace request acceptance map

This document traces the requested application improvements to actual controls,
canonical source and executable checks. It covers the Workspace continuation,
including earlier setup, branding, native group/Team access, mindmaps, product
scoring and import requirements. It is an application acceptance map, not a
business-data import plan.

The delivery is a complete editable source repository for the operator to upload
to GitLab. The application keeps the `vansor_relations` app ID and existing
record/file identities. This iteration does not change the production server,
add real stakeholders, change real group membership, send email or publish an
App Store release.

## Read the evidence correctly

The tables identify the implementation and relevant regression checks. A test
file's presence is not evidence that a particular checkout passed it. The
version-specific execution record is linked from the current
[release status](release-status.json); the [verification guide](VERIFICATION.md)
describes the separate checks.

Local automated UI checks execute Vue rendering, events, state or lifecycle
logic with controlled dependencies where stated. They do not establish that a
real browser renders every screen correctly. Local native checks use a
disposable Nextcloud instance and fictional fixtures; those results do not
certify a production installation or every supported server combination.

## Application identity, navigation and record pages

| Request | Actual control or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Use a more general application name | The native app and current interface display **VANSOR Workspace**. Existing users keep the same app ID, database tables and connector identities. | [Native metadata](../nextcloud/vansor_relations/appinfo/info.xml), [application shell](../web/App.vue), [source consistency check](../scripts/check-source.mjs), [native metadata check](../scripts/check-native.php). |
| Rename Funding | The primary navigation entry is **Funding and Opportunities**, opening its dedicated overview. | [Navigation model](../web/lib/navigation.js), [navigation regression](../web/tests/navigation.test.mjs), [portfolio navigation regression](../web/tests/portfolio-navigation-ui.test.mjs). |
| Remove More Tools and reorganize navigation | Six primary sections expose the core work. Stakeholder subviews and the Work selector expose their related views. Footer links are **Network health**, then **Feedback & release**, immediately above **Settings**. | [Application shell](../web/App.vue), [navigation model](../web/lib/navigation.js), [navigation interaction checks](../web/tests/workspace-navigation-ui.test.mjs). |
| Open funding opportunities on full pages | Open an opportunity from the funding register/overview to see its saved information, application finances, partners, schedule, documents, work, emails and connections. | [Record detail composition](../web/components/DetailDrawer.vue), [full-page shell](../web/components/records/FullRecordPage.vue), [full-page section](../web/components/records/FullRecordSection.vue), [page and navigation checks](../web/tests/workspace-pages.test.mjs). |
| Open Products & Ideas on full pages | Product, idea and theme selections open the same full-page record structure, with product-specific diagrams and assessment actions. Selecting related records continues through their canonical IDs. | [Products view](../web/components/products/ProductsView.vue), [record detail](../web/components/DetailDrawer.vue), [workspace navigation checks](../web/tests/workspace-navigation-ui.test.mjs). |
| Retain side panels on Map | Selecting a map marker keeps its record in the sidebar. **Open full page** explicitly expands eligible funding/product/opportunity records. Back restores the underlying view. | [Map](../web/components/MapView.vue), [application selection actions](../web/App.vue), [navigation interaction checks](../web/tests/workspace-navigation-ui.test.mjs). |
| Preserve browsing context | The underlying portfolio/map remains mounted while a full page is open. Returning preserves its filters, year, page and scroll. Workspace changes recreate the relevant view state. Searches stay within their intended section context. | [Application shell](../web/App.vue), [workspace navigation checks](../web/tests/workspace-navigation-ui.test.mjs), [portfolio navigation checks](../web/tests/portfolio-navigation-ui.test.mjs). |

## Funding, deadlines, applications and documents

| Request | Actual control or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Add individual opportunity Gantt charts | Each eligible full page contains **Schedule & deadlines**. **Edit dates** opens the record's **Dates & milestones** editor. The funding Gantt also supports connected work or an explicit all-workspace-work scope. | [Funding Gantt](../web/components/funding/FundingGantt.vue), [timeline derivation](../web/lib/funding/timeline.js), [timeline checks](../web/tests/funding-timeline.test.mjs), [editor route checks](../web/tests/workspace-pages.test.mjs). |
| Make deadline editing clearer | The editor groups primary dates, funding phases and named dates in **Dates & milestones**. Phases retain stable IDs, certainty, source wording, conditions, cutoff time and timezone. Expanding a section does not manufacture a date. | [Record form](../web/components/RecordForm.vue), [phase editor](../web/components/forms/FundingDeadlinesEditor.vue), [named date editor](../web/components/forms/ScheduledDatesEditor.vue), [date validation checks](../web/tests/deadlines-editor.test.mjs), [phase editor checks](../web/tests/workspace-pages.test.mjs). |
| Keep actual deadlines accurate | Unknown/rolling programme dates remain unknown/rolling. Timed application and Work dates display their local clock and offset. Same-day application obligations order by their actual instants. Completed records have completed derived dates, while an award or submission leaves subsequent work active. | [Deadline derivation](../web/lib/deadlines.js), [application presentation](../web/lib/funding/application-ui.js), [application UI checks](../web/tests/funding-application-ui.test.mjs), [scheduled-date checks](../web/tests/scheduled-dates.test.mjs), [native named-date exchange](../tests/native-integration/scheduled-dates.py). |
| Show all Next Actions and Coming Up | Overview provides previous/next controls for both queues and clamps/resets pages when the relevant data or filters change. | [Overview](../web/components/overview/OverviewView.vue), [pager](../web/components/overview/OverviewPager.vue), [pagination checks](../web/tests/overview-pagination.test.mjs). |
| Track researching, applications, awards and rejection | The opportunity stage and the actual application rounds remain separate. **Track application**, **Mark as applied**, **Record decision**, **Record payment**, **Edit details** and **Dates & work** edit actual application records. The award choice is an explicit human entry. | [Application panel](../web/components/funding/FundingApplicationsPanel.vue), [application editor](../web/components/funding/FundingApplicationEditor.vue), [application normalization and totals checks](../web/tests/funding-applications.test.mjs), [native funding exchange](../tests/native-integration/funding.py). |
| Show applied-for, awarded, received and pending money | **Applications & funding received** and each opportunity distinguish requests, decisions and actual payment entries. Totals remain separate by currency; missing amounts stay unknown. | [Application register](../web/components/funding/FundingApplicationsView.vue), [financial summary](../web/components/funding/FundingFinancialSummary.vue), [financial derivation](../web/lib/funding/applications.js), [funding application checks](../web/tests/funding-applications.test.mjs). |
| Keep documents and record information together | **Documents & checklist** exposes the record folder, actual category files, uploads, copy from Files, requirement preparation/review, saved record information and manifest download. Configured category folders are `BACKGROUND_DOCUMENTS`, `SUPPORTING_DOCUMENTS` and `PROPOSAL_AND_APPENDIX`. Folders are initialized on an explicit first write, not merely by reading a record. | [Document panel](../web/components/documents/DocumentWorkspacePanel.vue), [native workspace service](../nextcloud/vansor_relations/lib/Service/DocumentWorkspaceService.php), [native document checks](../tests/native-integration/document-workspaces.php), [multipart upload checks](../tests/native-integration/files-upload.py). |
| Use white, yellow, green and red checklist states | **Preparation** stores **Not started** (white), **Underway** (yellow), **Done** (green), and **Cannot be done** (red). Stable stored values remain `untouched`, `underway`, `done`, and `blocked`. File presence and current-version review are separate from preparation state. | [Workflow control](../web/components/documents/DocumentWorkflowState.vue), [shared checklist contract](../shared/document-workspaces.js), [workflow-state checks](../web/tests/document-workflow-state.test.mjs), [checklist editing checks](../web/tests/document-ui.test.mjs). |
| Keep uploads and edits attached to the intended record | A file chooser captures its record, category and context. Switching records invalidates the old selection. Application and checklist forms ignore duplicate submissions while saving; Mail tracking responses cannot close a different record's newly opened editor. | [Document panel](../web/components/documents/DocumentWorkspacePanel.vue), [Mail panel](../web/components/integrations/MailPanel.vue), [real Vue workflow regressions](../web/tests/workflow-interactions.test.mjs). |
| Show linked emails on the full page | **Emails → Set up email tracking/Edit email tracking** configures matching rules. The panel reads the signed-in user's accessible Mail accounts through the supported public API and opens messages in native Mail. Refresh, account/direction filters and continued search remain available. | [Mail panel](../web/components/integrations/MailPanel.vue), [Mail adapter](../web/lib/integrations/mail.js), [Mail API checks](../web/tests/mail-public-api.test.mjs), [native fictional Mail fixture](../tests/native-integration/mail-index.php). |
| Plan required partners using stakeholder capabilities/tags | **Partners → Find partners/Plan partners** records sourced needs, suggested/shortlisted/confirmed assignments, responsibilities and linked tasks. Suggestions use accessible existing records; a tag match does not establish a commitment. | [Partner panel](../web/components/funding/FundingPartnersPanel.vue), [partner editor](../web/components/funding/FundingPartnerEditor.vue), [partner checks](../web/tests/funding-partners.test.mjs). |
| Configure funding reminders | Funding reminder settings expose the default lead time and editable reminder policy. Native event/reminder generation keeps actual confirmed dates and completion conditions. | [Reminder settings](../web/components/funding/FundingReminderSettings.vue), [reminder checks](../web/tests/funding-reminders.test.mjs), [native reminder mapper](../tests/native-integration/funding-reminders.php), [native reminder service check](../tests/native-integration/funding-reminder-service.php). |

Document folder names are based on the saved record name when initialized, with
collision handling and persistent native IDs. Uploaded filenames remain the
supplied filenames. This acceptance map does not claim automatic renaming of
existing files or a company-specific naming convention. See
[document workspaces](DOCUMENT_WORKSPACES.md) for the actual behavior.

## Map and stakeholder workspace

| Request | Actual control or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Improve map hover presentation | Markers expose bounded, readable hover summaries built as text nodes; clusters describe their categories and open a selectable record list. Selecting a record closes competing secondary panels. | [Map component](../web/components/MapView.vue), [map marker/HTML checks](../web/tests/map-icons.test.mjs). The final visual appearance still needs real-browser acceptance. |
| Add category and time filters | Map offers independent **Stakeholders**, **Funding** and **Products** layers with relevant common/section filters and deadline/year scope. Products use explicit accessible site/stakeholder links; unlocated records remain in **Browse records**. Saved older two-layer selections retain their meaning. | [Map layers and filters](../web/lib/map/layers.js), [deadline filters](../web/components/map/DeadlineFilters.vue), [layer checks](../web/tests/map-layers.test.mjs), [date filtering checks](../web/tests/map-deadlines.test.mjs). |
| Support worldwide and Arctic browsing | Marker longitudes follow the visible world copy. **Fit locations** uses a compact longitude arc across the date line. Offline geography maintains neighboring world copies without rewriting saved coordinates. | [Map geometry](../web/lib/map/geometry.js), [offline geography](../web/lib/map/offline.js), [geometry checks](../web/tests/map-geometry.test.mjs). |
| Pick stakeholder locations interactively | In a location editor, **Choose location on map** accepts a click or keyboard map movement followed by **Use map centre**. **Centre on selection** and **Clear location** are available. Numeric fields remain usable. A new selection retains metadata and sets precision to unknown until assessed. | [Location picker](../web/components/forms/LocationPicker.vue), [picker lifecycle/events checks](../web/tests/location-picker-ui.test.mjs), [coordinate checks](../web/tests/map-geometry.test.mjs). |
| Add stakeholder overview with interactive charts | **Stakeholders → Overview** shows accessible interactive charts. Segments/legend entries drill into the address book with an additional removable **Chart selection** filter, preserving the existing search/filter scope. Coverage, location and open-follow-up counts use consistent live-record rules. | [Stakeholder overview](../web/components/stakeholders/StakeholderOverview.vue), [coverage rules](../web/lib/stakeholders.js), [coverage checks](../web/tests/stakeholder-coverage.test.mjs), [navigation drilldown checks](../web/tests/workspace-navigation-ui.test.mjs). |
| Keep a full stakeholder mindmap and sub-mindmaps | **Stakeholders → Mindmap** provides the full network, named mindmaps, search/filtering, selected-stakeholder focus and connection depth. Named maps store record membership; they reuse canonical people, organisations and relationship records. | [Mindmap workspace](../web/components/mindmap/StakeholderMindmap.vue), [named map controls](../web/components/mindmap/MindmapCollections.vue), [collection checks](../web/tests/mindmap-collections.test.mjs), [graph checks](../web/tests/mindmap.test.mjs), [native import check](../tests/native-integration/mindmap-import.php). |
| Make mindmap interaction practical | **Add stakeholder**, **Add connection**, **Browse names**, **Focus network** and saved-map controls operate on actual records. Hover/focus previews close when the detail sidebar opens; they do not obscure a second selected record view. | [Mindmap controls](../web/components/mindmap/StakeholderMindmap.vue), [preview lifecycle](../web/lib/mindmap/preview.js), [preview checks](../web/tests/mindmap-preview.test.mjs). This development work does not populate real stakeholders. |

## Products, ideas, themes and prioritization

| Request | Actual control or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Keep product/idea/theme information and commercial evidence | The assessment editor supports products, ideas and strategic themes, including TRL/target TRL, technology/topic, TAM and its basis, development effort/cost, commercial amount/horizon/probability, customer evidence and strategic fit. Unknown facts stay unset. | [Priority wizard](../web/components/funding/PriorityWizard.vue), [product contract checks](../web/tests/products.test.mjs), [product scoring checks](../web/tests/product-scoring.test.mjs). |
| Compute reproducible priorities and a Top 3 | **Products & ideas → Overview** displays **Top 3 products** drawn from complete, active, unblocked assessments. Comparison exposes scores, missing answers and blockers. The **Advanced scoring settings** control lets authorized managers change the product rubric/weights and optional criteria. Funding assessments keep their own scoring settings. | [Product overview](../web/components/products/ProductOverview.vue), [scoring settings](../web/components/products/ProductScoringSettings.vue), [shortlist derivation](../web/lib/products/overview.js), [overview checks](../web/tests/product-overview.test.mjs), [scoring checks](../web/tests/product-scoring.test.mjs). |
| Improve the visual and interactive roadmap | The product roadmap exposes stage cards and a timeline using the same category/stage scope. Editors can move a product's saved stage and open its dates; date/year views use saved schedule facts. | [Product roadmap](../web/components/products/ProductRoadmap.vue), [stage controls](../web/components/products/RoadmapStages.vue), [roadmap checks](../web/tests/products-roadmap.test.mjs), [shared stage/page checks](../web/tests/workspace-pages.test.mjs). |
| Add dedicated product diagrams | Full product pages show saved/current/target TRL, score contributions and unknowns, commercial assumptions, and groups of explicit linked funding, stakeholders, work and products. Diagram links open those canonical records. | [Product visuals](../web/components/products/ProductVisuals.vue), [visual derivation](../web/lib/products/visuals.js), [visual/model checks](../web/tests/workspace-pages.test.mjs). |

The Top 3 control is specifically a **product** shortlist. Ideas and themes remain
separate categories with their own comparison/filtering; the application does
not invent a company portfolio or convert a theme into a product to fill the
shortlist. The diagrams visualize saved record data rather than providing a
separate free-form drawing editor.

## Connected work, setup, appearance and shared access

| Request | Actual control or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Improve Work with Deck and Calendar | **Work** opens a combined task summary, next actions, Deck/Calendar tabs, native-app links and **Sync connected work**. Imports preserve original source connections; per-record integration status exposes conflicts and retries. | [Work landing page](../web/components/integrations/NextcloudWork.vue), [synchronization coordinator](../web/lib/integrations.js), [coordinator checks](../web/tests/integration-coordinator.test.mjs), [native Deck exchange](../tests/native-integration/deck-exchange.py), [native Calendar exchange](../tests/native-integration/calendar-exchange.py). |
| Simplify initial setup | **Settings → Connections** groups document folders, Calendar, Deck and Mail. Calendar and Deck have separate drafts, explicit save/check actions, real availability feedback and their supported creation actions. Unrelated settings are not resubmitted by another card. | [Settings sections](../web/components/SettingsView.vue), [integration settings](../web/components/IntegrationSettings.vue), [connection checks](../web/tests/connection-settings.test.mjs), [connection lifecycle checks](../web/tests/connection-settings-lifecycle.test.mjs), [native connector checks](../tests/native-integration/connector-services.php). |
| Make document-folder setup usable | **Settings → Connections → Document folders** lets a manager choose existing roots or prepare the section folders through a previewed native action. Existing folders are verified, unavailable entries remain visible, and app reads do not create folders. | [Folder settings](../web/components/documents/DocumentFolderSettings.vue), [folder setup checks](../web/tests/document-folder-setup.test.mjs), [native document checks](../tests/native-integration/document-workspaces.php). |
| Fix company logo upload | **Settings → Appearance → Upload company logo** prepares a validated SVG/PNG/JPEG/WebP locally, previews it, and saves only branding. The control supports replacing, discarding changes or restoring the neutral example mark. Saved appearance is read back. | [Branding controls](../web/components/BrandingSettings.vue), [upload preparation](../web/lib/branding-upload.js), [upload checks](../web/tests/branding-upload.test.mjs), [branding validation](../web/tests/branding.test.mjs), [native branding domain checks](../nextcloud/vansor_relations/tests/Domain/WorkspaceBrandingTest.php). |
| Share the workspace with existing native groups and Teams | **Settings → Workspace & data → Team access** searches real native principals and grants supported workspace roles. Effective access can come from individual, Nextcloud group or Team grants; removing one grant does not remove a person from a native group/Team. | [Team access controls](../web/components/settings/TeamAccessSettings.vue), [access guide](WORKSPACE_ACCESS.md), [access interaction checks](../web/tests/workspace-access-ui.test.mjs), [native access checks](../tests/native-integration/workspace-access.php). |
| Move existing document workspaces to shared/Team folders | **Settings → Connections → Document folders → Move existing documents** previews one section, requires destination-audience confirmation, performs native moves with stable-ID checks and records a durable journal. **Resume migration**, **Stop remaining moves**, and **Refresh migration status** are actual actions. Stop remains available during a move and takes effect after the current folder finishes. | [Migration controls](../web/components/documents/DocumentMigrationSettings.vue), [migration coordinator](../web/lib/documents/migration.js), [migration guide](DOCUMENT_MIGRATION.md), [migration continuation checks](../web/tests/document-migration.test.mjs), [UI interruption checks](../web/tests/workflow-interactions.test.mjs), [native migration checks](../tests/native-integration/document-migration.php). |
| Keep settings current across refreshes and workspace switches | The workspace settings state scopes requests to their active instance, preserves current drafts appropriately and prevents old responses from populating another workspace. Workspace settings refresh from the current server state and accept only a valid server save response for the active context. | [Workspace settings](../web/components/settings/WorkspaceSettings.vue), [settings-state checks](../web/tests/workspace-settings-state.test.mjs), [settings lifecycle checks](../web/tests/settings-lifecycle.test.mjs). |

### Shared-folder scope

Workspace records remain in the native application database. The migration
control moves record **document folders**, not the application database or
server installation. Workspace access, Files sharing, Deck, Calendar and Mail
access remain independent.

Supported migration sources are native local home folders and ordinary shares
backed by that storage. Supported destinations include local personal/shared
folders and local Team folders. Existing Team-backed sources, external/custom/
remote/object storage and encrypted storage are rejected. Public Team listings
can hide descendants, so the app cannot prove a complete inventory for moving a
Team source. Use native Files for those moves and verify the retained record
connections. Restricted records are excluded unless explicitly included and
confirmed. See the [complete migration limits](DOCUMENT_MIGRATION.md).

### Connector scope

Deck and Calendar synchronization runs while the app is open and visible, or
through an authorized client implementing the documented protocol. This source
does not install an unattended synchronization service. The Mail panel reads
the user's accessible metadata/previews; it is not an email-send function.
Fictional cached Mail test data does not establish a successful real IMAP login
or delivery of a notification.

## Agent workflow and imports

| Request | Actual route or resulting behavior | Implementation and acceptance checks |
| --- | --- | --- |
| Start agent work with products, then funding, applications and stakeholders | **Settings → Updates & help** exposes the bundled agent guidance. Its explicit four-stage workflow hands product evidence to matched funding, actual application drafts and an existing-stakeholder responsibility plan. New real stakeholder records require explicit task authorization; human submission and no-agent-email boundaries remain. Authenticated discovery returns the actual installed capabilities/resources and portable skill ZIP. | [Agent guide](../web/components/AgentGuide.vue), [operator skill](agent-skill/SKILL.md), [product-first workflow](agent-skill/references/app-map.md#product-first-workflow), [capability document](agent-capabilities.json), [installed discovery check](../tests/native-integration/agent-discovery.php), [authenticated transport check](../tests/native-integration/agent-transport.py). |
| Supply stakeholder/funding/product imports and preserve relations | **Import CSV** and the template controls expose the current import contract. Stakeholders use organisation/person/site records; products/ideas/themes use initiative records. CSV/JSON processing validates bounded input, stable nested IDs and links; imports create records and clear host-local file/review evidence. | [Template controls](../web/components/import/ImportTemplates.vue), [import contract generator](../web/lib/import/contract.js), [import checks](../web/tests/import.test.mjs), [import-kit checks](../web/tests/import-kit.test.mjs), [native CSV exchange](../tests/native-integration/csv-import.py). |
| Keep source generic and business data private | Defaults and test fixtures use generic/fictional content. The source export excludes runtime data, credentials and signing material. Agents do not add real stakeholder records as part of this development task. | [Agent rules](../AGENTS.md), [source packager](../scripts/release-source.py), [release-content checks](../tests/release/test_release.py). |

The bundled skill supplies operating procedures, not an account, browser
session, daemon or automatic authority to modify a live workspace. Humans retain
application submission, signatures, commitments and award confirmation. The
actual installed [API contract](API_CONTRACT.md) governs available operations.

## Release pipeline and remaining acceptance gates

| Request or gate | Implemented path | Current acceptance boundary |
| --- | --- | --- |
| Provide the entire fixed repository for GitLab upload | [Source exporter](../scripts/release-source.py) creates the complete editable source ZIP and [source/package checks](../tests/release/test_release.py) verify its boundaries. | Deliver source with its checksum and current verification report. The operator uploads the extracted repository contents, including dot-prefixed CI files, to GitLab. |
| Start the complete release with one pipeline action | [Full update guide](FULL_UPDATE.md) and [GitLab pipeline](../.gitlab-ci.yml) provide `verify`, `release` and `release-and-update`. Version and public links are prepared, immutable source is tagged, and the parent follows the actual tag pipeline. | Implemented and locally tested helper logic; hosted GitLab execution remains pending. |
| Sign exactly what passed tests and publish it | [Artifact comparison](../scripts/verify-release-artifact.py), [signing](../scripts/sign-release.py) and [GitLab publisher](../scripts/publish-gitlab.py) bind source/report/unsigned/signed bytes. | Candidate remains unsigned and unpublished until the protected hosted run succeeds with the existing release credentials. |
| Verify ordinary fresh installation and update/restore | [Prepublication baseline](../scripts/capture-release-baseline.py), [fresh install](../scripts/check-appstore-install.py), and [ordinary upgrade/restore](../scripts/check-appstore-upgrade.py) are mandatory acceptance jobs. | Actual baseline capture/trust passed locally. Historical update execution was blocked at native Store DNS before app:update; candidate Store acceptance remains pending publication. |
| Complete the PHP/database and real Docker matrix | GitLab now requires PHP 8.3/8.4/8.5, SQLite/PostgreSQL/MariaDB, companion/lifecycle and actual [Docker lifecycle](../scripts/ci-docker-smoke.py) jobs. | Locally recorded tests apply only to their stated environments. Docker and the hosted matrix still require the configured runners. |
| Make interactive browser acceptance a release gate | [Browser workflow](BROWSER_ACCEPTANCE.md) exercises native desktop/mobile full pages, checklist edits, map/sidebar/back navigation and roadmap persistence with scoped fictional fixtures. | Fixture seed/cleanup and evidence regressions passed locally. Real Chromium download/launch was blocked; the CI gate requires actual successful execution. |
| Back up and update the live app automatically | [AIO deployment](DEPLOYMENT.md) performs read-only preflight before publication, verifies a fresh Borg backup, updates only the app and checks exact bytes, trust, HTTP and unchanged core/other apps. | Implemented with failure/reconciliation tests. No production access/update occurred in this source-only handoff; one-time AIO runner/backup/health configuration is required. |
| Report complete results truthfully | [Aggregate report](../scripts/release-summary.py) validates every required receipt and their version/source/archive identities; incomplete evidence fails. | Local positive and failure-regression tests passed. No generated local report claims the full hosted release or production update succeeded. |

Release status must remain explicit until those gates are completed. A prepared
pipeline, passing local tests, a signed archive, App Store publication and a
successful production update are different outcomes. Record the evidence for
each against the exact release source and artifact.
