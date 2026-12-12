# VANSOR Workspace for Nextcloud

[![Native Nextcloud verification](https://github.com/vansor-kso/vansor_relations/actions/workflows/native-ci.yml/badge.svg)](https://github.com/vansor-kso/vansor_relations/actions/workflows/native-ci.yml)
[![License: AGPL v3 or later](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg)](LICENSE)

**People, funding and products — connected to the work that moves them forward.**

VANSOR Workspace is a native Nextcloud app for teams that need one place to manage
stakeholders, funding applications, product decisions and their supporting work.
It uses Nextcloud's interface, accounts, database and Files permissions. The
installed app runs inside your Nextcloud server; it does not depend on a hosted
VANSOR service.

[App Store](https://apps.nextcloud.com/apps/vansor_relations) ·
[Installation](docs/INSTALL.md) · [Settings and connections](docs/SETTINGS.md) · [User guides](#documentation-and-support) ·
[Releases](https://github.com/vansor-kso/vansor_relations/releases) ·
[Report a bug](https://github.com/vansor-kso/vansor_relations/issues/new/choose)

## Publish an update from GitHub

After [one-time setup](docs/DEPLOY_NEXTCLOUD.md), open
**[Actions → Deploy stable release to Nextcloud](https://github.com/vansor-kso/vansor_relations/actions/workflows/deploy-nextcloud.yml) → Run workflow**
on **main**. GitHub reads the version from the source, runs native verification,
signs the tested package, publishes it and checks installation and upgrade on
disposable servers. A push to main runs tests only. Each Nextcloud administrator
decides when to install the published update.

## Current source candidate: 0.1.8

This checkout contains **VANSOR Workspace 0.1.8**, with the existing app ID
`vansor_relations`. Existing records, routes and integration identities remain
compatible. The rename does not require a separate installation or database move.

Open an opportunity from **Funding and Opportunities**, or expand its side panel
on the map. **Schedule** starts with that record’s own dates. Planning options
can add linked work. Under **Products & ideas**, open an item from Priorities
to add interactive charts or attach a diagram through Documents. Chart choices
last for the current tab. Files permissions apply separately to attachments.

In **Work**, filter by assignee and deadline to see what needs attention. Choose
**Assign** to add colleagues, **Schedule** to adjust a date or **Done** to close
a task. A task assignment leaves the existing record and file permissions intact.

The candidate adds full funding and product pages, preparation checklist states,
interactive product and stakeholder views, clearer dates, and a resumable move of
existing document folders to a selected shared or Team folder. GitLab now includes
a complete release action: version/tag preparation, required tests, signing, App
Store publication, ordinary installation/upgrade acceptance and optional verified
AIO backup/update. Start with [the full update guide](docs/FULL_UPDATE.md). See the
[implementation and handoff](docs/WORKSPACE_0.1.5.md),
[document migration guide](docs/DOCUMENT_MIGRATION.md), and
[release instructions](docs/RELEASE.md).

**This candidate has not been signed, published or installed on production.**
[Current verification](docs/VERIFICATION.md) and [release status](docs/release-status.json)
separate local checks from hosted CI, browser acceptance and publication gates.

### Previous release: 0.1.4

**Stable `0.1.4` was published in the [Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations)**
for Nextcloud 35. It adds clearer Settings, guided folder setup, personal Calendar
and Deck setup controls, native Mail reconnection links, improved logo uploads,
group and Team workspace grants, and an administrator update check. See
[Settings](docs/SETTINGS.md) and [workspace access](docs/WORKSPACE_ACCESS.md).

The [signed GitHub release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4)
identifies source `cb70bf938cb948588c14fa149968a57e95aa9601`.
All eight [exact-source CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48170491759)
passed. All 243 reviewed runtime files match the signed package; signing adds only
`appinfo/signature.json`. Trusted integrity, archive signature and an anonymous
public download were verified. New workspaces start empty; optional examples are
fictional and the supplied private logo is excluded from the reviewed package.

**Fresh official Store installation and scoped production update acceptance passed.**
The [Store installation report](docs/verification/appstore-install-0.1.4.json)
confirms Nextcloud 35.0.3 installed the exact 244-file signed package, passed
trusted integrity and opened an empty native workspace. On 9 December, the
[authorized live update](docs/verification/live-acceptance-0.1.4.json) upgraded
Relations from 0.1.3 to 0.1.4 through native Apps. Fresh reloads, existing
Files/Calendar/Deck/Mail access, supplied logo save/readback/reload, workspace
views and the in-app update check passed. The live checks did not create test
business records or exercise new document/event/card writes.
[Historical release status](docs/verification/release-status-0.1.4.json) and [verification](docs/VERIFICATION.md)
record the scope and limits. The earlier
[catalogue wait](docs/verification/catalogue-propagation-0.1.4.json) and
[initial CI failure](docs/verification/native-ci-0.1.4-initial.json) remain as
historical evidence; the corrected run passed before publication.

### Previous release: 0.1.3

**Previous stable `0.1.3` was published in the [Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations)**
for Nextcloud 35. This release fixes false Calendar update conflicts when a proxy
changes an event's response validator, while preserving conditional overwrite
protection. The [signed GitHub release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.3)
contains the installable package, checksums and verification report. New workspaces
start empty; optional demonstration records are fictional. See
[release status](docs/release-status.json) and [verification](docs/VERIFICATION.md)
for the exact source, package and completed checks.

All eight [native CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48135807662)
passed for the exact `0.1.3` source, and its signed runtime files match the CI-built
package. [Fresh installation through the official Store passed](https://github.com/vansor-kso/vansor_relations/actions/runs/48144271755)
on Nextcloud 35.0.3: all 237 installed files matched the signed archive, trusted
integrity passed, and the authenticated workspace remained empty. The
[0.1.3 installation report](docs/verification/appstore-install-0.1.3.json) records
the result. The subsequent [operator-observed update and live checks](docs/verification/live-acceptance-0.1.3.json)
also passed: Calendar edits in both directions and event removal, Deck date
clearing, read-only Mail matching, document download integrity and fixture cleanup.
The [initial older-version selection failure](docs/verification/appstore-install-0.1.3-initial.json)
and the previous `0.1.2`
[Store installation report](docs/verification/appstore-install-0.1.2.json) remain
available as historical evidence. See [installation](docs/INSTALL.md) if a server's
cached catalogue does not yet show the update.

## Six places to work

| Page | What your team can do |
| --- | --- |
| **Overview** | See funding, products and stakeholders together, with the next actions and upcoming dates. |
| **Map** | Explore stakeholders, funding and explicitly linked product locations; switch layers and filter by category, tags or deadline period. |
| **Stakeholders** | Keep people and organisations in an address book; connect their roles, capabilities, relationships and named mindmaps. |
| **Funding and Opportunities** | Research opportunities, plan partners, prepare applications and track requested, awarded and received money. |
| **Products & ideas** | Compare commercial potential, effort, customer evidence, strategic fit and TRL; choose priorities and plan the roadmap. |
| **Work** | Manage connected tasks, projects, documents, interactions and agreements, with Deck and Calendar connections. |

Pages keep their main action visible. Longer profiles, detailed filters and team
settings expand when needed. The map uses bundled geography, with 20 SVG marker
symbols and eight colours; it does not require a tile-service account or send
addresses to a geocoder.

## Keep the whole relationship together

An organisation or person can have several roles, locations, tags and named
dates. Add capabilities, technologies, facilities, relevant experience, capacity
and evidence, then link that stakeholder to funding, products and work. A map
marker, address-book entry and mindmap card open the same underlying record.

Funding opportunities support several application rounds, partner requirements,
responsibilities, budgets, source links, documents and continuing obligations.
Submission, award and payment are distinct: a human records each decision, and
the overview keeps currencies separate. Reporting dates remain active after an
award. Shared tags suggest possible partners; they do not confirm eligibility
or a partner's commitment.

Products, ideas and themes have separate views and optional assessments. Record
current and target TRL, technology, hardware/software scope, revenue assumptions,
market size, development cost and customer evidence. Priority scores show their
inputs and missing information. Workspace managers can change the scoring rubric;
the factory defaults remain visible.

## Work with the Nextcloud apps you already use

| Connection | Supported workflow |
| --- | --- |
| **Files** | Choose or upload documents; connect section folders; preview and resume a move of existing record folders; track preparation separately from file presence and review. |
| **Deck** | Create or import task cards with boards, lists, assigned users, labels, dates and completion. Review conflicts when both sides change. |
| **Calendar** | Connect several dates per record to events, import supported existing events, and synchronize mapped date changes. Funding reminders default to seven days and can be changed or disabled. |
| **Mail** | Match exact addresses or domains against the signed-in user's accessible Mail messages through supported read-only APIs. Messages stay private to that viewer. |

A Nextcloud administrator can also use **Apps → VANSOR Workspace → Limit to
groups** to control native app availability before workspace grants; see the
[three access layers](docs/WORKSPACE_ACCESS.md#native-app-availability).

Files, cards, calendars and mailboxes retain their independent Nextcloud
permissions. Linking a record never grants access to a file or mailbox.

Deck and Calendar synchronization runs while Workspace is open and visible, or
when a separately authorized client implements the documented exchange protocol.
It is not an unattended server service. Mail refreshes the visible record panel;
Mail itself manages mailbox synchronization. Workspace does not send email or
invitations, submit funding applications, or infer award decisions from messages.
See [connected work](docs/CONNECTED_WORK.md), [documents](docs/DOCUMENT_WORKSPACES.md)
and [Mail tracking](docs/MAIL_TRACKING.md) for precise behavior and limits.

## Bring your data and your agents

Keep your organisation’s records, contacts, research and supporting documents in
your authorized Nextcloud workspace. This source repository is for application
code and generic documentation. Do not commit exported business records, private
messages, credentials or company planning files to it.

CSV/TSV import offers column mapping, row validation and duplicate review before
creating records. Every record kind has starter/full templates and a
machine-readable field contract, including linked records, coordinates, money
and several deadlines. Imports are create-only; use revision-checked edits to
update existing records. JSON export supports transferring the record graph.

The app ships with a provider-neutral **vansor-relations-operator** skill, focused
references and templates for research, partner planning, proposals, budgets,
risks, documents and delivery. Find the guide and downloadable skill in
**Settings → Updates & help**, or start with [AGENTS.md](AGENTS.md).

See [Settings](docs/SETTINGS.md) for the folder, Calendar, Deck, Mail, appearance
and update controls. The published release and completed checks are identified
above; provider login and production acceptance retain their separate scopes.

The skill is documentation, not a credential or autonomous worker. A human must
authorize access to the intended Nextcloud account and workspace. Agents may
prepare and check work; **humans send email, commit partners, sign declarations,
submit applications and confirm awards**.

## Install

Install the published app on a compatible Nextcloud server:

1. Sign in to Nextcloud as an administrator.
2. Open **Apps**, search for **VANSOR Workspace** (the published 0.1.4 name is **VANSOR Relations**), and choose **Download and enable**.
3. Open the app, create a workspace and grant access to the existing Nextcloud people, groups or Teams who need it.
4. Configure optional Files, Calendar, Deck and Mail connections for your work.

End users do not need Node, Python, Composer, a separate database or a Docker
sidecar. Stable `0.1.4` supports **Nextcloud 35** and **PHP 8.3–8.5** and is
published on the normal stable channel. The package metadata and
[recorded checks](docs/VERIFICATION.md) describe its compatibility and tested scope.
Use an isolated test instance for prerelease candidates.
See [installation and updates](docs/INSTALL.md).

## Develop and verify

Use Node.js 24 or newer, npm and Python 3 for the build tools. Native verification
also requires a supported PHP runtime with the extensions required by Nextcloud
and a disposable Nextcloud installation.

```bash
npm ci
npm run check
npm test
npm run build:native
php nextcloud/vansor_relations/tests/run.php
php scripts/check-native.php /path/to/disposable/nextcloud
python3 scripts/release-native.py pack
```

The final command creates an **unsigned** native archive in `artifacts/`. It is
suitable for testing. Use the [manual GitHub action](docs/DEPLOY_NEXTCLOUD.md)
for a signed App Store release or see [release procedures](docs/RELEASE.md) for recovery.

For native development and isolated review, see [native preview](docs/NATIVE_PREVIEW.md)
and [Docker review](docs/DOCKER_REVIEW.md). Do not point integration tests at a
production instance: they create, change and clean up fixture records.

| Directory | Contents |
| --- | --- |
| `nextcloud/vansor_relations/` | Native app metadata, PHP services/controllers, migrations, templates and packaged resources. |
| `web/`, `shared/` | Vue interface, shared contracts, validators and bundled map data. |
| `tests/` | JavaScript, packaging and native integration tests. |
| `scripts/`, `.github/workflows/`, `.gitlab-ci.yml` | Build, validation, packaging and release automation; complete GitLab release/AIO update flow. |
| `docs/` | User guides, API contracts, agent skill and verification records. |
| `docker/`, `infra/railway/` | Optional isolated review infrastructure. |
| `review/` | Separate review-service backend; not part of the installed Nextcloud runtime. |

## Documentation and support

- [Installation and updates](docs/INSTALL.md)
- [Settings and connection setup](docs/SETTINGS.md) and [people, groups and Teams](docs/WORKSPACE_ACCESS.md)
- [Funding applications](docs/FUNDING_APPLICATIONS.md) and [partner planning](docs/FUNDING_PARTNERS.md)
- [Products and roadmap](docs/PRODUCT_ROADMAP.md)
- [Stakeholders and mindmaps](docs/STAKEHOLDER_WORKSPACE.md)
- [Document folders and checklists](docs/DOCUMENT_WORKSPACES.md)
- [CSV and agent imports](docs/AGENT_IMPORT.md)
- [API contract](docs/API_CONTRACT.md) and [bundled agent skill](docs/agent-skill/SKILL.md)
- [Privacy](docs/PRIVACY.md), [security reporting](SECURITY.md) and [support](SUPPORT.md)
- [Contributing](CONTRIBUTING.md), [changelog](CHANGELOG.md) and [release process](docs/RELEASE.md)

Use [Issues](https://github.com/vansor-kso/vansor_relations/issues) for reproducible
bugs and feature requests. Follow [SECURITY.md](SECURITY.md) for sensitive reports
instead of posting credentials, private messages or customer information publicly.

## License

VANSOR Workspace is licensed under **AGPL-3.0-or-later**; see [LICENSE](LICENSE).
Native packages include the full license and notices for their bundled
dependencies and geography. Nextcloud, Calendar, Deck and Mail are separate
projects and are not bundled in the Workspace app archive. Publication on the
App Store does not imply a Nextcloud Featured designation or endorsement.
