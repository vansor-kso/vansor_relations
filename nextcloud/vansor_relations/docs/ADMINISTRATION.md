# Administration

## First use

Sign in to Nextcloud and open **Relations**. If the account does not belong to a Relations workspace, the app creates a private, empty workspace with that account as its administrator. A Nextcloud administrator does not automatically become a member of other users' Relations workspaces through the application.

Workspace administrators can add existing, active Nextcloud user IDs. This does not send invitations or create Nextcloud accounts. Workspace managers may manage viewer and editor memberships; only workspace administrators may grant or change manager and administrator roles. The app prevents removal or demotion of the last administrator.

Before removing a member, transfer all of their record ownership. This includes soft-deleted records, which must be restored and reassigned. Removing membership immediately denies subsequent workspace requests and removes explicit record grants; earlier downloaded copies cannot be recalled.

## Roles

| Role | Access |
|---|---|
| Viewer | Read and export permitted records. |
| Editor | Create and edit permitted records; change access only on records they own. |
| Manager | Manage records and settings, restore deleted records and manage viewer/editor memberships. |
| Administrator | Manager capabilities plus administration of manager/administrator memberships. |

Managers and administrators can access restricted business records within their workspace. They still need independent Nextcloud Files access for linked files.

## Settings and geography

Settings support stakeholder roles, the stale-contact threshold, default currency, locale preference and custom field definitions. Currency amounts are recorded with their currency; the app does not silently convert exchange rates.

The map uses bundled Natural Earth geography. Locations can carry manually entered coordinates and a stated precision. Missing coordinates keep the organisation or person in the directory. Address entry never invokes an external geocoder in this build.

## Daily operations

Archive a record by changing its status to `archived` when its history should remain. Delete is reversible and refuses records that still have live dependents. A manager can restore deleted records, provided their links are valid and accessible.

Concurrent edits are rejected with an actionable conflict instead of overwriting another user's changes. Reload and review the current record before resubmitting. Concurrent membership or workspace edits may also require a reload.

Tasks and renewal dates appear in the interface. Scheduled Nextcloud notifications and email delivery are not enabled in this alpha.

## Backup and maintenance

Back up the complete Nextcloud database, configuration, file storage and app release with your normal Nextcloud backup process. Business records live in `vr_*` tables with the instance's configured database prefix. Do not edit these tables directly. Future schema changes must use new migration classes.

Test restoration and upgrades on a separate instance before relying on the app as the only operational record. The package uses Nextcloud's normal app database migrations and requires no separate service or database extension.
