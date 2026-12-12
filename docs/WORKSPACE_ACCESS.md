# Workspace access: people, groups and Teams

From Relations `0.1.4`, open **Settings → Workspace & data → Team access** to
control who can enter the selected workspace and what they can do. You can give
access to an existing Nextcloud person, group or Team. The picker uses Nextcloud's
own permitted collaborator search. It does not create accounts or change the
membership of a Nextcloud group or Team.

Nextcloud groups and Teams are separate native identities. Groups are managed
through Nextcloud's account administration. Teams are user-managed collections of
people, with their own membership and visibility rules. Relations uses those
existing identities and checks their current membership.

## Native app availability

A Nextcloud server administrator can open **Apps → VANSOR Relations → Limit to
groups** to choose which native Nextcloud groups may use the app. This is
Nextcloud's app-availability gate and is checked before Relations workspace
permissions. The native selector accepts Nextcloud groups; a Relations Team
grant is not a substitute for membership in an allowed native group.

A direct individual workspace role or an inherited Team role cannot bypass that
server gate. If a person cannot open Relations at all, check app availability
first. Once the app is available to them, grant access to the intended workspace
separately. Changing one layer does not change the others.

| Layer | Who or what it controls | Where to manage it |
| --- | --- | --- |
| Native app availability | Which native Nextcloud groups can use Relations at all. | Nextcloud administrator: Apps → VANSOR Relations → Limit to groups. |
| Relations workspace and records | Which people, groups or Teams can enter a workspace and which records their role/visibility rules permit. | Relations: Settings → Workspace & data → Team access, plus record visibility. |
| Connected resources | Access to folders, calendars, boards and each viewer's mailboxes. | Native Files, Calendar, Deck and Mail permissions. |

## Choose a role

| Relations role | What it allows in this workspace |
| --- | --- |
| Viewer | Read accessible records and the views/exports available to them. Cannot change records or shared settings. |
| Editor | Create and edit accessible records and connected work. Record-access changes still require ownership or management permission. |
| Manager | Manage workspace settings and ordinary membership, and read/manage restricted records. Cannot grant or manage Manager/Administrator access. |
| Administrator | Manage all workspace roles, including Manager and other Administrator assignments. At least one direct individual Administrator must remain. |

Groups and Teams can receive **Viewer**, **Editor** or **Manager** roles. The
Administrator role is assigned directly to a person. A workspace Administrator
is different from a Nextcloud server administrator; installing app updates still
requires the latter.

Manager and Administrator are broad roles within a workspace. Use a separate
workspace for a distinct confidential team when its records should be isolated
from another workspace's managers. **Restricted** record visibility is available
for narrower access inside a workspace, with the existing owner/allowed-person
and manager/administrator rules. Restrictions are per record, not per field.

## Give a specific group or Team access

1. Select the intended workspace and open **Team access**.
2. Choose the appropriate principal type, search for the existing person, group
   or Team and check the displayed name and native ID. Results show known
   individual, inherited or group roles. If the member list is incomplete,
   a missing role label cannot establish that someone has no access.
3. Select the matching result. New grants start at **Viewer**. Select the
   required role and choose **Save access**. Review the returned entry and
   effective member list, then repeat for each person, group or Team.
4. For linked documents or connected work, separately check the folder, calendar
   and board audience in their native Nextcloud apps.

The access page shows direct and inherited sources. Membership is dynamic: people
joining an authorized group or Team receive its role, and leaving removes that
source of access. This uses Nextcloud's current membership state, including
inherited Team membership when reported by its public API.

If more than one entry applies to a person, the **highest role wins**. For example,
a direct Editor who also belongs to a Manager group is a Manager. Removing one
entry does not remove another valid source. To understand someone's effective
permissions, inspect all their displayed access sources.

## Remove access safely

Removing a group or Team entry revokes that entry for the workspace. It does not
delete the Nextcloud group/Team or remove people from it. Individual permissions
or other inherited grants can still apply.

Removing a direct person who would lose their final workspace access requires
their owned records to be reassigned first, including deleted records. When a
group/Team grant is revoked or its membership changes, revocation can take effect
without deleting or rewriting that person's historical records. A workspace
administrator can review and reassign those records. A historical owner field
alone does not grant access to a workspace.

After a successful access change, Relations refreshes the current user's
capabilities. Open clients also refresh permissions periodically; every new
server request is authorized again. Previously downloaded exports and separate
copies in other apps cannot be recalled by revoking Relations access.

## Files, Calendar, Deck and Mail have their own permissions

| Resource | Where its access is controlled |
| --- | --- |
| Relations records and workspace settings | Relations Team access and record visibility. |
| Documents and section folders | Nextcloud Files sharing and folder permissions. |
| Calendar events | The destination calendar's native sharing permissions. |
| Deck cards | The board's membership and permissions. |
| Matching email | The current viewer's own connected Mail accounts. |

Adding a group to Relations does not share its folders or boards. Connecting an
already shared destination does not narrow that destination's audience. Open the
native resource and review its sharing before placing confidential information
there. Relations does not change these permissions to make a failed connection
work. When the native app supports sharing with the same group or Team, choose
that identity deliberately in that app.

## Missing search results or incomplete lists

Search follows the server's native visibility and autocompletion rules. A missing
result may be unavailable to the current person; Relations does not enumerate the
whole server or bypass those rules. Teams must be available to the current user.
An unavailable provider is shown explicitly and cannot confer access through a
cached grant.

Effective member lists are bounded and can be incomplete for large groups or an
unavailable provider. The page reports that condition. It does not interpret an
incomplete list as proof that an omitted person has lost access. New owner,
recipient and assignee selections are checked separately against current
membership on the server.

If someone cannot open the app at all, a Nextcloud administrator may also have
restricted which groups can use Relations in the native Apps screen. That
server-level setting is separate from access to a particular Relations
workspace. Relations does not change it.

## References

- [Nextcloud Teams and public API](https://github.com/nextcloud/circles)
- [Nextcloud Teams user guide](https://docs.nextcloud.com/server/stable/user_manual/en/groupware/contacts.html#teams)
- [Nextcloud sharing visibility and autocompletion](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/file_sharing_configuration.html)
- [Nextcloud file and folder sharing](https://docs.nextcloud.com/server/stable/user_manual/en/files/sharing.html)
- [Nextcloud app availability and updates](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html)
- [Relations security model](SECURITY.md)
- [Relations API contract](API_CONTRACT.md)
