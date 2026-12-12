# Settings and connection setup

Open **Settings** in Workspace. The page has four sections:

| Section | What you can do |
| --- | --- |
| Connections | Choose document folders, connect Calendar and Deck, and open secure Mail account setup. |
| Appearance | Upload and preview your company logo, change the name and save the workspace appearance. |
| Workspace & data | Import or export records, manage team access, switch workspaces and recover deleted records. |
| Updates & help | Check the version offered by Nextcloud, open the app's update screen and download the operator guide. |

Switching between these sections keeps the current forms open and retains their
unsaved input. Save changes in the relevant card before leaving Settings or
reloading the app.

## Editing shared workspace settings

The advanced settings form updates untouched fields when a background refresh
brings new server values. Your own unsaved edits remain in place. Saving refreshes
the current settings and sends only the fields you changed, so changing the
follow-up interval does not replace another manager's currency or custom fields.
If the same field changed elsewhere, the form identifies that conflict and keeps
your draft. **Use current settings** discards your draft in favour of the latest
observed values; **Discard changes** resets an ordinary local draft.

Changing workspace, account or access role cancels outstanding panel requests and
clears the previous context. Old responses cannot display deleted records, apply
settings or switch the newly selected workspace. Restoring a deleted record is
serialized, and an older list refresh cannot put it back in the deleted list.

## Document folders

Workspace managers can choose one parent folder in Nextcloud Files and preview
four destinations: **Funding**, **Stakeholders**, **Products and Ideas**, and
**Work**. The setup action creates missing child folders, reuses existing writable
folders with those names, and connects sections that have no saved destination.
It keeps every existing section connection.

Use each section's change action when you want a different folder for that
section. The picker lets you browse actual Nextcloud folders. You do not need to
find or enter a numeric file ID.

Folder checks report current access, the actual destination and whether it exists.
An older saved relative path can remain configured until its children are created
by the first document upload. Opening a folder uses the actual destination when
it exists.

Setup does not move documents, delete files or change sharing. People still need
access through Nextcloud Files independently of their Workspace workspace role.
If a suggested folder name is occupied by a file, or a destination is read-only,
choose another parent or connect that section separately.

If setup is interrupted, refresh the folder status and preview again. Created
folders are discovered and reused. A failed operation can leave empty folders,
but it does not partially replace the saved section connections.

## Calendar

Choose an existing writable calendar or create a personal calendar from the
Calendar card. Save the selected destination to enable new deadline events.
Use the connection check to confirm that the saved calendar is still available.

A shared calendar exposes its entries to its existing participants. Creating a
calendar from Workspace does not add participants or invitations. Review shared
destinations before selecting them.

Connected dates exchange changes while Workspace is open or an authorized client
is running. Checking a connection reads its configuration; checking connected
work can perform pending synchronization. Conflicts appear in the affected
record's connection panel. See [connected work](CONNECTED_WORK.md).

## Deck

Choose an existing board and list, or explicitly create a personal board from
Settings. After creating a board, add a list from the same card and save the
destination. Creating a list requires the board's management permission.

Save the selected board/list to enable task connections. Automatically linking
eligible open tasks is a separate choice; review it before enabling. Existing
restricted records stay subject to their access rules.

Workspace does not add people to a board or change its sharing. Other board
members can see the details exported to that board. You can open Deck, browse
existing cards and retry connected work directly from Settings.

## Mail and passwords

Workspace uses the email accounts already connected to **your** Nextcloud Mail.
The Mail card lists their availability and provides an account setup link. Add a
new account in Nextcloud Mail. To repair an existing account, open Mail and use
that account's settings or reconnect prompt.

Enter email-provider passwords, app passwords and OAuth approvals only in the
secure Nextcloud Mail/provider sign-in flow. Workspace does not create a second
password store. Files, Calendar and Deck use your existing Nextcloud session.

After returning to Workspace, check Mail again. Open a record's **Emails** tab
to choose its matching addresses and domains. Accounts and matching messages
remain personal to the current user; tracking rules belong to the record.
An account list confirms access to Mail's account API, not an end-to-end live
delivery test. Workspace does not send email. See [Mail tracking](MAIL_TRACKING.md).

## Company logo

Open **Appearance**, choose a logo and inspect the preview before saving.
The uploader supports safe SVG and PNG artwork, plus local conversion of supported
JPEG/WebP images to PNG. Common SVG editor exports with simple local colour
classes or inline presentation styles are converted to passive SVG attributes.
The original file remains unchanged.

The saved format remains a validated passive SVG or PNG. Scripts, external
resources and unsupported active SVG features are rejected with an explanation.
The saved logo is limited to 256 KiB; the uploader can resize raster images for
the navigation logo. Use a simple SVG export or a smaller PNG when an image
cannot be prepared within the limit.

Saving verifies the returned appearance. Reload Workspace to check the saved logo
in the navigation. Removing a logo restores the generic example mark.

## People, groups and Teams

Open **Workspace & data → Team access**. Search for an existing Nextcloud person,
group or Team, select its role and save. Group and Team access follows current
membership; the page shows inherited access sources alongside direct members.
If several entries apply, the highest role wins. Removing one entry can leave
access through another group, Team or individual grant.

Groups and Teams can be Viewers, Editors or Managers. Only workspace
Administrators can manage Manager access, and Administrator access must stay
assigned directly to a person. Keep at least one direct Administrator.

The grant controls only this Workspace workspace. Files, Calendar, Deck and Mail
retain their native permissions. Read [workspace access](WORKSPACE_ACCESS.md) for
the role table, restricted records, removal rules and incomplete-list handling.

If someone cannot open Workspace, a Nextcloud administrator can review **Apps →
VANSOR Workspace → Limit to groups**: this native group gate applies before any
individual or Team workspace grant; see the [three access layers](WORKSPACE_ACCESS.md#native-app-availability).

## Updating Workspace

A **Nextcloud administrator** can use **Updates & help → Check for updates**.
The check reads the same server's official app catalogue and reports the installed
version and any update offered for Workspace. It does not update other apps.

Use **Open app update screen**, or the offered version's install button, to open
Workspace in Nextcloud Apps. Nextcloud handles compatibility, trusted package
installation and any administrator password confirmation. After installation,
return and reload Workspace so the page uses the new code.

New releases can take time to appear in an existing server's cached catalogue.
“No newer version currently offered” is the result of that server's check, not
a promise that no newer release exists elsewhere. A failed check is shown as an
error and is never presented as an up-to-date result.

## References

- [Nextcloud Apps management](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html)
- [Nextcloud Mail user guide](https://docs.nextcloud.com/server/stable/user_manual/en/groupware/mail.html)
- [Workspace installation guide](INSTALL.md)
- [Workspace API contract](API_CONTRACT.md)
- [Release notes](https://github.com/vansor-kso/vansor_relations/releases)
