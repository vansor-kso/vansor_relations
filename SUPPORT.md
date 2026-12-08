# Getting help

## Start with the guide for the task

- [Install or update](docs/INSTALL.md).
- [Connect tasks and dates](docs/CONNECTED_WORK.md).
- [Track funding applications and money](docs/FUNDING_APPLICATIONS.md).
- [Plan funding partners](docs/FUNDING_PARTNERS.md).
- [Manage document folders and checklists](docs/DOCUMENT_WORKSPACES.md).
- [Use products, ideas and the roadmap](docs/PRODUCT_ROADMAP.md).
- [Import agent-prepared information](docs/AGENT_IMPORT.md).
- [Understand related emails](docs/MAIL_TRACKING.md).
- [Connect an authorized agent](AGENTS.md).

## Bugs and feature requests

Use the [issue templates](https://github.com/vansor-kso/vansor_relations/issues/new/choose).
For a bug, describe one reproducible problem and include the app, Nextcloud, PHP,
database and affected companion-app versions. State whether it occurs in the
native Nextcloud app or a separate review build. Screenshots with fictional or
redacted records are helpful.

For a feature, describe the task, who needs it and what currently gets in the way.
A focused workflow is easier to assess than a list of unrelated additions.

Before reporting a connector issue, verify that the same account can open the
file, calendar, board or mailbox directly in its own Nextcloud app. Relations
access does not grant access to those resources. Include the displayed connection
error, but remove tokens, email contents, customer information and private URLs.

## Sensitive reports

Follow [SECURITY.md](SECURITY.md) for vulnerabilities. Do not post passwords,
app passwords, signing keys, real messages, complete logs, database backups or
funding proposals in public issues. Supply a minimal fictional example instead.

## Scope

This repository maintains VANSOR Relations. Nextcloud server administration and
bugs in separate apps belong to their respective maintainers after the problem
has been isolated. Relations is a community project with no support-time or
production-availability guarantee.

Installing an operator skill does not start an AI service or grant an agent access.
Agent-provider setup, credentials and scheduling remain the operator's responsibility.
