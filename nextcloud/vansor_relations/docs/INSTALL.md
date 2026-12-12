# Installing and updating VANSOR Workspace

Source candidate **0.1.5** changes the display name to **VANSOR Workspace**, with
the existing app ID `vansor_relations`. It is not yet a signed Store release.
The published-version installation evidence below concerns **0.1.4**, which uses
the name **VANSOR Relations**. The source ZIP includes `docs/WORKSPACE_0.1.5.md` with source-build instructions
and the remaining release checks.

## Install through Nextcloud Apps

Stable **0.1.4** is published in the
[official App Store](https://apps.nextcloud.com/apps/vansor_relations) for
**Nextcloud 35** and **PHP 8.3–8.5**:

1. Sign in to your Nextcloud as an administrator.
2. Open **Apps**, search for **VANSOR Relations**, and choose **Download and enable**.
3. Open **Relations** from Nextcloud's app navigation.
4. Create a workspace and grant access to existing Nextcloud people, groups or Teams.
5. Add a stakeholder, funding opportunity or product, or use the CSV import templates.

A new workspace starts empty. Company records, contacts and private documents
are not included in the public app; optional demonstration content is fictional.

The native app runs inside Nextcloud. Customer installation requires no terminal,
Node, Python, Composer, separate database, map-service account or Docker sidecar.
Nextcloud describes browser installation and updates in its
[Apps management guide](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html).
Administrator access, a compatible server and server connectivity to the App Store
are required.

The [0.1.4 signed release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4)
and stable App Store publication are verified. Its exact source passed all eight
[native CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48170491759),
and the public archive matches the verified signed package. **Fresh installation
through the ordinary Store passed** on Nextcloud 35.0.3 in
[run 48171870655](https://github.com/vansor-kso/vansor_relations/actions/runs/48171870655).
All 244 installed files matched the signed archive; trusted integrity passed
before and after the authenticated app-page/bootstrap check, and the workspace
started and remained empty. See the [installation report](verification/appstore-install-0.1.4.json).

**Scoped production update acceptance passed on 9 December.** Native Apps updated
Relations from 0.1.3 to 0.1.4, and fresh app reloads, retained connection access,
logo save/readback/reload and the in-app update check passed. The
[live receipt](verification/live-acceptance-0.1.4.json) distinguishes those checks
from new document/event/card write tests and other users' access.
Check [release status](release-status.json) for the recorded scope. The earlier
[catalogue checkpoint](verification/catalogue-propagation-0.1.4.json) preserves the
initial wait: the fixture selected 0.1.3 four times before selecting 0.1.4 on its
fifth ordinary check, after 3,606.7 seconds. Individual servers may retain an older
catalogue until their normal refresh; no fixed propagation time is guaranteed.
The [public-feed observation](verification/public-feed-0.1.4.json) and native
installation result remain separate evidence.

### Previous installation evidence: 0.1.3

The `0.1.3` listing was published on 8 December 2026. Its
[ordinary Store installation passed](https://github.com/vansor-kso/vansor_relations/actions/runs/48144271755)
on fresh Nextcloud 35.0.3, with all installed files matching the signed archive,
trusted integrity verified and an empty authenticated workspace. See the
[installation report](verification/appstore-install-0.1.3.json). The
[initial Store check](verification/appstore-install-0.1.3-initial.json) installed
`0.1.2` and correctly failed the expected-version check; the corrected readiness
check waits for Nextcloud's own selected release before its ordinary installation attempt.
[Fresh installation of the previous `0.1.2` release through the official Store
passed on Nextcloud 35.0.3](https://github.com/vansor-kso/vansor_relations/actions/runs/48108922242)
the same day. Individual servers may still have an older App Store catalogue.
Refresh the Apps page after the catalogue updates. If the app remains missing,
check the published compatibility range and the server's App Store connectivity;
no fixed cache refresh time is guaranteed.

A normal Apps update from `0.1.2` to `0.1.3` also passed on an existing authorized
deployment. Fresh Apps and Relations Settings views both confirmed the new
version; the [live acceptance report](verification/live-acceptance-0.1.3.json)
records the tested workflows, preserved connections and recoverable fixture cleanup.

## Check the exact release first

The public source repository is
[github.com/vansor-kso/vansor_relations](https://github.com/vansor-kso/vansor_relations).
The current stable release is **0.1.4**, for **Nextcloud 35** and **PHP 8.3–8.5**.
The package's `appinfo/info.xml` is authoritative for the version being installed.
Release notes and verification reports distinguish declared compatibility from
combinations that have actually passed tests.

A development ZIP contains source code. An unsigned `.tar.gz` is a test package.
For manual administration, use the signed installable archive attached to the
[0.1.4 release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4),
with its checksum and signature. Normal users install through Nextcloud Apps.

Normal Apps installation on a compatible stable-channel server needs a published
stable version such as `0.1.4`. The App Store accepts versions such as `0.1.5-rc.1`, but Nextcloud
filters prereleases from the default stable channel. They are eligible by default
on the `beta`, `daily` and `git` channels. Use an isolated test server for candidates;
changing a version label or GitHub prerelease checkbox does not complete release
checks or change the version inside the package. See the
[official prerelease rules](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/release_process.html#pre-releases),
[App Store version rules](https://nextcloudappstore.readthedocs.io/en/latest/developer.html#info-xml)
and the repository's [Releases page](https://github.com/vansor-kso/vansor_relations/releases).

If the app is not listed or the server reports no compatible release, check the
published version, compatibility range and channel. Do not disable signature
checks or alter compatibility metadata to bypass a rejection.

## Set up the workspace

Start with a small number of records and connect additional sections as needed:

| Setting | What to choose |
| --- | --- |
| People, groups and Teams | Existing Nextcloud people or native groups/Teams with Viewer, Editor or Manager access; Administrator remains a direct individual role. |
| Company appearance | Preview and save your name/logo; safe SVG and PNG plus supported local JPEG/WebP conversion. |
| Document folders | Choose one parent, preview and create/connect section folders, or connect separate destinations for each section. |
| Calendar | Choose a writable calendar or create a personal one, then Save Calendar and check access. |
| Deck | Choose or create a permitted board/list, then Save Deck; automatic task linking remains a separate choice. |
| Mail | Open Add account in Mail or Manage or reconnect in Mail, finish native login, then Refresh Mail accounts. |

Use **Settings → Connections** for folders and connected apps, **Appearance** for
the logo, and **Workspace & data → Team access** for permissions. For a group or
Team, choose its principal type, search, select a role and **Save access**. The
highest applicable role wins; removing one grant may leave another source of
access. Files, calendars, boards and mailboxes keep their independent permissions.
See [Settings](SETTINGS.md) and [workspace access](WORKSPACE_ACCESS.md).

Enter mailbox passwords, provider app passwords and OAuth approvals only in the
native Mail/provider sign-in flow. Relations does not create a separate email
password store. Files, Calendar and Deck use the current Nextcloud session.

A section root can contain an optional relative path. Per-record document folders
are created only on the first upload, copy or explicit record-information save;
viewing a record or saving settings does not create all folders in advance.

The same person, organisation, funding opportunity or product should be linked
from other records instead of being copied into a second profile. Records with
no coordinates remain available in lists and do not disappear from the workspace.

## Connect optional Nextcloud apps

Calendar, Deck and Mail remain separate apps. Administrators enable compatible
versions through Nextcloud Apps. Files is part of the native Nextcloud environment.
Relations does not change file shares, calendar sharing, board membership or
mailbox access automatically.

**Calendar and Deck are bidirectional for supported mapped fields.** A change on
one side can update its counterpart; a change on both sides requires conflict
review. Connections run while Relations is open and visible, with retries on a
later visit. A record can hold several named dates with independent events.
Recurring Calendar series and invitation changes remain in Calendar. Tasks connect
to Deck; an organisation or funding item connects through its related tasks.

Funding reminders use Calendar DISPLAY alarms, seven days before eligible funding
deadlines by default, configurable from 1–365 days or off. A successful event
synchronization does not guarantee delivery by every Calendar client.

**Mail is read-only.** Matching uses the current viewer's accessible Mail messages
and exact-address/domain rules. The record Emails tab refreshes while visible.
Mailbox synchronization remains Mail's responsibility. The app does not send,
reply, forward, mark messages read or copy private matching results into the shared
business record.

For details, see [connected work](CONNECTED_WORK.md),
[document workspaces](DOCUMENT_WORKSPACES.md), [Mail tracking](MAIL_TRACKING.md)
and [agent imports](AGENT_IMPORT.md).

## Updates and recovery

In 0.1.4, a Nextcloud server administrator can also open **Settings → Updates &
help → Check for updates**. The read-only check reports the version offered by
that server. **Open app update screen**, or **Install [version] in Nextcloud**,
opens Relations in native Apps. Nextcloud handles installation and any
administrator confirmation. Save pending input and reload Relations afterwards.

Published compatible updates appear in Nextcloud's Apps screen. Before upgrading,
read the release notes and make a coordinated backup of the Nextcloud database,
configuration and file storage. Follow the
[Nextcloud backup guide](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/backup.html)
and [restore guide](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/restore.html).

Relations business records, memberships, settings and integration state are not
stored entirely in ordinary files. CSV/JSON exports and a source ZIP do not
replace a full server backup. Keep linked documents and database state together
when rehearsing recovery. A code downgrade alone is not a database rollback.

Disabling the app preserves its stored records. Archive and soft-delete/restore
are application workflows; they do not erase linked Nextcloud documents. Cards,
events or documents already created in other apps retain their own lifecycle and
permissions. If permanently retiring the app, plan retention and cleanup with the
server administrator rather than deleting database tables by guesswork.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| App missing from Apps | Confirm there is a published compatible release for the server and update channel. |
| Files cannot be opened | Verify that this user can open the same folder/file in Nextcloud Files. |
| Calendar or Deck fails | Open the destination directly, check access, then review the visible connection error or conflict. |
| No related mail appears | Check the account and Mail synchronization, matching rules, direction and account filters. Read the panel's partial/error status. |
| A total differs from expectations | Check workspace, access scope, filters, application status and currency. Unknown amounts are not zero. |
| Import fails | Download the per-kind template and correct the reported row/field errors before trying again. |

Report reproducible issues through the
[public issue tracker](https://github.com/vansor-kso/vansor_relations/issues/new/choose).
Include versions and a redacted error message. Never post account passwords,
private mail content, database dumps or customer documents publicly.
