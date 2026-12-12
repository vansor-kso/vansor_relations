# Privacy and data handling

This document describes the native VANSOR Relations app. A separately hosted
review environment, a Nextcloud hosting provider or an external agent has its own
operator and data handling arrangements.

## Where information is stored

| Information | Location and use |
| --- | --- |
| Stakeholders, funding, products, tasks, applications and links | App tables in your Nextcloud database, scoped to a Relations workspace. |
| Membership, record access, settings and audit history | Nextcloud/app database and user preferences, used to authorize and coordinate work. |
| Group and Team workspace grants | App-owned grant rows referencing existing Nextcloud identities; effective membership is checked through Nextcloud. |
| Uploaded documents and record folders | Nextcloud Files, under the folder selected by the user or workspace manager. |
| Document checklist reviews | Relations metadata tied to the file identity and current version; the original file stays in Files. |
| Calendar and Deck connection state | Relations records/user preferences plus the mapped events/cards in their respective apps. |
| Related Mail results | Read from the current user's authorized Mail API and displayed in the active client; not copied into a shared Relations record. |
| Exports and downloaded guides | Files downloaded or explicitly saved by the user; their later handling is the user's responsibility. |

The app has no requirement to send your business records to a separately hosted
service. It includes its frontend, map geography and marker icons locally. The
built-in map does not send addresses or coordinates to a tile provider or
geocoder. External links open the destinations chosen by the user.

## Who can read the information

Relations checks the selected workspace membership and record access on the
server. Restricted records and inaccessible linked records affect views, counts,
search and exports. Managers and administrators have the elevated access described
by the app's role model. Restrictions are at the record level, not per field.

From contract 6, existing Nextcloud groups and Teams can receive workspace roles.
Access follows their current membership, and the highest applicable role wins
when more than one grant applies. Individual administrator grants remain required.
The access page shows effective members and their access sources; it reports when
a listing is incomplete. Adding a Relations grant does not add anyone to a
Nextcloud group/Team or share a separate folder, calendar, board or mailbox.

Nextcloud Files, Calendar, Deck and Mail enforce separate permissions. Linking a
document does not share it. Exporting a task to Deck or a date to Calendar places
the mapped fields in that destination, where its existing members/readers may see
them. Review destination access before connecting sensitive work.

Related emails belong to the viewer's accessible Mail accounts. A colleague who
can open the same stakeholder does not gain access to those messages. Matching a
domain uses that exact domain; subdomains and lookalike domains are not silently
included. Results are not evidence of consent, a confirmed partner or a funding
award.

A Nextcloud server administrator can administer the database and storage. This
app does not provide end-to-end encryption against that administrator. Nextcloud
file encryption should not be described as encryption of Relations database
fields; see the
[Nextcloud encryption documentation](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/encryption_configuration.html).

## Connectors and notifications

Files operations use the current user's accessible tree. Uploading, copying or
linking does not create a public share. Reads do not create record folders.

Deck and Calendar share only the fields documented in the connection workflow.
Generated Calendar reminders avoid private record notes, and restricted records
use generic titles. Funding reminders use DISPLAY alarms, with no email attendees
or invitations. Existing Calendar clients and server configuration determine
whether and when notifications appear.

Mail access is read-only through documented Mail APIs. Relations does not collect
IMAP/SMTP credentials, send email, fetch message attachments, or mutate read flags.
Mail continues to manage its own account connections, indexing and retention.
The visible panel can show partial results when a mailbox fails or a search bound
is reached; it does not claim that every message has been retrieved in that case.

Synchronization is client-driven while the relevant app/view is open and visible.
The bundled skill does not install an unattended monitor or scheduler.

## Agents and exports

The app includes instructions and templates that a user may give to an authorized
agent. Loading those instructions grants no account access. Access must be
explicitly authorized for the chosen server, account and workspace. An agent's
provider or local runtime may process information it retrieves; select and
configure that provider according to your organisation's requirements.

Agents may prepare research, records, files, proposals and review evidence.
The operating rules prohibit agent email sending and reserve partner commitments,
signatures, application submission and confirmed award decisions to humans.
Do not put app passwords or signing keys in records, prompts, CSVs or proposal files.

Exports contain information the requesting user can access at the time. A
downloaded export, externally opened file or previously shared card cannot be
recalled automatically after access is revoked. Share and retain exports with
that limitation in mind.

## Retention and deletion

The app supports archive, soft deletion, audit history and authorised restoration.
These are not a promise of immediate physical erasure. Disabling the app preserves
its data, and deleting a Relations record does not delete its linked Files or Deck
cards. Calendar cleanup is permission- and conflict-aware; it cannot remove an
event if the account no longer has the required access.

The Nextcloud operator determines backups, server logs and organisational retention.
Business records and file contents must be included in coordinated recovery plans.
A CSV/JSON export or a copy of the app code is not a full Nextcloud backup. See
[installation and recovery](INSTALL.md).

## Reporting concerns

For general questions, use the
[project issue tracker](https://github.com/vansor-kso/vansor_relations/issues).
For vulnerabilities, follow the
[security reporting policy](https://github.com/vansor-kso/vansor_relations/blob/main/SECURITY.md).
Do not attach private mail, credentials, database dumps or real customer records
to a public report. The technical boundaries are described in [SECURITY.md](SECURITY.md).
