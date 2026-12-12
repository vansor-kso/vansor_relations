# VANSOR Workspace

A native Nextcloud workspace for stakeholders, funding, products and connected
work. The app uses your Nextcloud accounts, database, interface and Files
permissions. It does not require a hosted VANSOR service.

## Start with your work

| Page | Purpose |
| --- | --- |
| **Overview** | Review the funding, product and stakeholder portfolios, next actions and upcoming dates. |
| **Map** | Explore stakeholder and funding locations, choose layers and filter by tags or deadline period. |
| **Stakeholders** | Maintain people, organisations, capabilities, connections and named mindmaps. |
| **Funding and Opportunities** | Track opportunities, partners, application rounds, requested/awarded/received money and continuing obligations. |
| **Products & ideas** | Compare commercial value, effort, customer evidence, strategic fit and TRL, then plan the roadmap. |
| **Work** | Manage connected tasks, projects, agreements, documents and completed interactions. |

Start a workspace, add its existing Nextcloud users and create a few records.
Advanced fields, filters and settings are optional. Newly created workspaces
start empty; demonstration records are separate fixtures.

## Connect files, dates and tasks

**Files:** connect shared section folders in Settings. Each record's supporting,
background and proposal folders appear on the first upload, copy or explicit
information save. Checklists distinguish a file's presence from review of its
current version. White, yellow, green and red indicate preparation progress;
these states do not replace file review. Existing record folders can be moved
with preview and recovery controls in Settings; see [document migration](docs/DOCUMENT_MIGRATION.md).
Linking a file does not grant permission to open it.

**Deck:** connect a task to a new or existing card, or import accessible cards.
Mapped titles, descriptions, tags, assigned users, dates and completion can move
in both directions. Conflicting edits require review. Optional automatic linking
applies only to eligible open tasks owned by the current user.

**Calendar:** connect several named dates per record to separate events, or
import supported existing events. Stable identities and conditional writes
protect ordinary retries. Funding DISPLAY reminders default to seven days and
can be changed or disabled. Calendar notification delivery depends on the client.

**Mail:** use a record's Emails tab to match exact addresses and domains against
your own accessible Nextcloud Mail messages. Results remain private to the
viewer and use supported read-only APIs. Workspace does not send mail, change
read flags, or use matching messages to confirm an award.

Deck and Calendar synchronization runs while Workspace is open and visible.
Mail refreshes its visible panel; Mail manages its own mailbox synchronization.
No unattended integration daemon or automatic funding-submission service is
installed. See [connected work](docs/CONNECTED_WORK.md),
[document workspaces](docs/DOCUMENT_WORKSPACES.md) and
[Mail tracking](docs/MAIL_TRACKING.md).

## Import information and connect an agent

Use the CSV templates and guided import to validate new records, links,
coordinates, amounts and deadlines before saving. Imports create records;
they do not overwrite existing records. See [agent imports](docs/AGENT_IMPORT.md).

The app includes [AGENTS.md](docs/AGENTS.md), the
[portable operator skill](docs/agent-skill/SKILL.md), reference guides and
proposal/budget/risk templates. **Settings → Agent access & guide** provides
authenticated discovery and a complete skill download.

The skill does not grant access or start a scheduler. A human authorizes the
account and workspace. Agents may research, prepare and check information;
humans send email, commit partners, sign declarations, submit applications and
confirm awards.

## Installation and release status

The stable release target is 0.1.0 for Nextcloud 35 and PHP 8.3–8.5. Read its
`appinfo/info.xml`, signature and release notes for its exact version and state.
An unsigned candidate is a test artifact, not an official App Store release.

Once a signed compatible release is published, administrators install and update
it through **Nextcloud → Apps → VANSOR Relations → Download and enable**.
Customers do not need a terminal, Node, Python, Composer, a separate database or
a Docker sidecar. See [installation](docs/INSTALL.md).

## Data, privacy and recovery

Business records live in the Nextcloud database. Documents stay in Nextcloud
Files. Workspace/record, Files, Calendar, Deck and Mail permissions are independent.
The offline map does not send locations to an external map or geocoding service.

Back up the coordinated Nextcloud database, configuration and file storage before
upgrades. A CSV/JSON export or a copy of the app code is not a full server backup.
See [privacy](docs/PRIVACY.md), [security model](docs/SECURITY.md) and
[installation and recovery](docs/INSTALL.md).

## License and support

Licensed under **AGPL-3.0-or-later**; see [COPYING](COPYING). Full third-party
license notices accompany the compiled package. Nextcloud and its optional
companion apps remain separate projects.

Source and support: <https://github.com/vansor-kso/vansor_relations>.
Include the app, Nextcloud, PHP and relevant companion versions, steps to
reproduce and a redacted error message in bug reports. Never include a private
key, app password, real email content or a confidential funding document in a
public report. The [changelog](CHANGELOG.md) describes changes between versions.
