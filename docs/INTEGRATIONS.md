# Nextcloud integrations

Relations connects saved work to the signed-in user's Nextcloud Files, Deck and
Calendar. Tasks can synchronize with Deck cards in both directions. Calendar
connections support deadline updates and importing existing events as tasks.
These features run inside Nextcloud; the standalone review service does not
simulate successful connections. For everyday steps, read
[Connected work](CONNECTED_WORK.md).

For `0.1.4`, [Settings and connection setup](SETTINGS.md) describes the separate
connection cards, folder setup preview, destination creation, native Mail sign-in
and app-update controls. Connection checks and settings saves are distinct from
the **Sync connected work now** action, which can run pending native writes.

Private matching through the current user's public Nextcloud Mail API is documented
separately in [Mail tracking](MAIL_TRACKING.md). It does not send mail or run an
IMAP synchronization service.

## Choose destinations and access

In **Settings → Connections**, choose a writable calendar and enable **Add new
deadlines to this calendar**, then save Calendar. It starts disabled. This setting is personal
to the signed-in user and the selected Relations workspace; it is the initial
destination for generated deadline events. Importing an existing event keeps
that event in its original calendar.

Choose Deck defaults in settings, or choose a board and list when connecting a
saved task. Individual connections remain available; the optional **Automatically
add my open workspace tasks** setting can create cards for the bounded eligible
task scope described below. Enabling Deck alone does not turn on that option
or create cards for every record. Calendar sharing and Deck board membership continue to
determine who can see their events and cards. Changing Relations permissions
does not change those external sharing settings.

Calendar and Deck are optional. Files remains available through Nextcloud.
Calendar storage uses Nextcloud's DAV service; the Calendar app supplies its
calendar interface. An unavailable app or destination produces a connection
error without undoing a saved Relations record. Creating/importing connected
tasks requires permission to edit the Relations workspace. Remote operations
also require the current user's permissions in the target Nextcloud app.

## Files: choose, upload and link

The file field opens the official `@nextcloud/dialogs` file picker. It returns a
real file node; Relations checks its ID against the current user's file tree
before accepting metadata. A saved document record stores the file ID, allowing
Nextcloud to resolve its current name and link.

The upload action accepts a local file into the user's `Relations` folder. An
API caller may select another accessible folder by ID. The app limit is **25
MiB**, subject to any smaller PHP/server limit. Larger files can be uploaded in
Nextcloud Files and then selected. Filename collisions produce a new filename;
existing content is not overwritten.

Uploading or linking never automatically shares the file. A colleague needs
both the Relations document permission and Nextcloud file permission to open the
linked document. File access is checked again when opening it. A viewer cannot
use Relations' upload endpoint to mutate a workspace.

For record-specific preparation, **Documents & checklist** uses the configured
Funding, Stakeholders, Products or Work root. Its first valid upload, copy or
explicit information save creates the record folder and three document
categories. Reads and settings changes do not create folders. Checklist reviews
refer to current file IDs and versions; changing a file invalidates an older
review. Existing bound folders keep their identity when the section root is
changed. See [Document workspaces](DOCUMENT_WORKSPACES.md) and its
[API contract](document-workspaces-api.md).

## Deck: connected tasks in both directions

Open a saved task's **Connections** tab, then **Add to Deck**. Choose a board,
list and either a new card or an existing card. For a new card, select assigned
board users and tags; new tag names can be added. For an existing card, choose
whether to import its task fields immediately or keep both versions until a
later change. The differences panel offers explicit directions when needed.

| Shared field | Behaviour |
| --- | --- |
| Title and description | Changes can move between the task and card; the Relations backlink remains on cards written by Relations. |
| Start and due dates | Timed values keep their instant. An unchanged date-only Relations deadline stays date-only. |
| Completion | Completing or reopening the linked work updates its counterpart. |
| Tags | Relations tags map to Deck labels. |
| Assigned users | Multiple workspace members can be assigned. Users who only belong to Deck remain assigned there; importing them does not add workspace members. |

Ownership, Relations visibility, business relationships and linked-file
permissions remain local to the Relations record. Organisations, people, funding
opportunities and other business records connect through a **linked follow-up
task**. Synchronizing that task does not replace the business record's profile,
amounts or application phases.

Use **Deck & Calendar → Deck boards** to browse accessible boards and lists,
search cards and import selected cards. Imports default to **Only me, until I
share it**; workspace access is an explicit choice. Opening this view from a
stakeholder's **Import from Deck** action carries that stakeholder as the related
record. Reimporting an accessible card already connected to a task reuses that
task. Moving a connected card between lists on the same board is detected;
moving it to another board requires an explicit connection review.

### Optional automatic linking for owned tasks

In Settings, choose a Deck board and list, then explicitly enable
**Automatically add my open workspace tasks**. The personal setting applies
only in the current Relations workspace. It includes existing and newly saved
open tasks owned by the current user, with workspace visibility and accessible
workspace-visible linked records. Completed, cancelled, archived, restricted
or already connected/imported tasks are excluded. Tasks linked to restricted or
unavailable records stay manual, even when the task itself looks shared.

Automatic creation runs through the same plan, actual Deck write and exchange
checks as the ordinary client. Board members can see exported task details;
Relations does not change board membership or underlying file access. Failures
remain visible and retryable. Turning the option off stops new automatic
attempts; it does not delete cards or disconnect existing task links. New
unlinked cards created in Deck still require an explicit import, so this is not
whole-board mirroring. The option runs only while Relations is open and visible;
there is no background worker.

### Deck conflicts, retries and limits

Relations compares the current task and card with their last synchronized
versions. A change on one side can synchronize automatically. If both sides
changed, choose **Use Deck changes** or **Send Relations changes** after reviewing
the differing fields. A changed record revision or a changed preview requires a
refresh; it is not silently accepted as the reviewed version.

New cards carry a stable source marker so ordinary retries can find an existing
creation. Imports also retain a source identity on the task. Browser locks
serialize cooperating tabs when available. Deleting a Relations task does not
delete its Deck card; removing or losing access to a card produces a connection
error.

Deck's REST API does not provide an atomic transaction covering the card, labels
and user assignments, or a conditional update equivalent to a CalDAV ETag. The
adapter checks snapshots before and after writes, but a very closely timed
external edit can still race. A partial write is reported for review and retry.
Separate devices can also race to create a new card before either sees its
source marker. These safeguards are not a distributed exactly-once guarantee.

## Calendar: generated deadlines and imported events

### Generated deadline events

After selecting the calendar in settings, the following saved dates can create
events with stable resource identities:

| Source | Calendar dates |
| --- | --- |
| Organisation or person | Next relationship/contact review |
| Follow-up task | Due date, including an explicit time; an applicable end time retains event duration |
| Opportunity | Expected close date |
| Agreement | Renewal, end and calculated notice deadline; notice uses renewal first, otherwise end |
| Document | Expiry/review date |
| Project | End date and each dated milestone |
| Funding | Confirmed application phases and explicit review date |
| Priority item | Explicit decision/delivery date |

Date-only deadlines remain all-day entries. Task timestamps preserve their
instant; the task interface displays their local time and offset. A confirmed
funding phase with a cutoff time and IANA timezone is exported as a timed event.
An unspecified timezone is not replaced with an invented cutoff. Planned,
provisional, month-window, rolling, unannounced and portal dates are not exported
as confirmed funding deadlines.

Changing a deadline updates the same event. Supported Calendar date edits can
update the original Relations field. Calculated agreement notice dates must be
changed through the agreement's renewal/end date or notice period in Relations.
Milestone IDs survive reordering and editing. Legacy milestones receive stable
IDs when their record is normalized on save, with old managed events cleaned up
before replacements are created.

Generated events contain a reminder title and a link back to Relations.
Restricted records and their phases/milestones use generic titles. Private notes,
commercial details and file contents are not copied into these generated
reminders. Relations does not add attendees, invitations or notification alarms.
Completion updates the managed reminder title. Removing a generated deadline,
archiving/deleting its source or losing access to its source can remove the
managed reminder when permission-checked cleanup runs.

### Import existing Calendar events

Open **Deck & Calendar → Calendar events**, choose a writable calendar and a date
range, then **Find events**. Select events, an optional related record, and task
access. **Private to me** is the default. Searches show up to 200 events; narrow
the range if more are available.

Import creates a connected task and keeps the original event. Repeated imports
reuse the accessible connected task. The event's title, description, categories,
start/end dates and supported completion/cancellation state map to the task. Its
start is the task's due date, with start and end also retained for scheduling.
Timed events keep their instant and timezone context; unchanged duration is
retained when a linked deadline moves. Existing timezone components, alarms and
other unmapped event properties are preserved during supported updates.

**Invitations are read-only from Relations.** They can be imported for reference,
and Calendar changes can be read, but attendee/organizer changes and outgoing
invitation updates stay in Calendar. Recurring series and recurrence exceptions
are unsupported for import; the app does not flatten a series into a single task.
Adding task assignees does not create Calendar attendees.

### Calendar conflicts, disconnect and recovery

One-sided supported changes can synchronize automatically. If both the record
and event changed, the connection shows a conflict. Review both and choose
**Use Calendar changes** or **Use Relations changes**. The choice affects mapped
fields; it cannot override an invitation restriction or missing calendar access.

CalDAV writes use conditional requests: new resources use `If-None-Match: *`,
and updates/deletions use `If-Match` with the known ETag. A retry acknowledges an
earlier write only when its mapped event fields match. A failed operation does
not undo the saved Relations record. Missing or externally changed events are
reported for review rather than silently recreated or overwritten.

**Disconnect Calendar** preserves both the Relations record and its Calendar
event, and pauses automatic synchronization for that record. **Reconnect
Calendar** restores its former connection identities and checks access again;
changes made during the pause can still need conflict review. A deleted imported
task does not delete the original Calendar event. Restore the task to review or
disconnect its link. Generated-reminder cleanup and imported-event preservation
are intentionally different behaviours.

Turning off **Create Calendar events for new deadlines** pauses the generated
deadline connection without mass-deleting events. Explicit imported-event links
remain connected; use their per-record disconnect control to pause them.

## When synchronization runs

Checks run while Relations is open and visible: on opening, after saved record
changes, when returning focus to the app, and at its approximately 60-second
visible refresh. Use the record's controls or **Check connected work** in settings
for a manual check. Workspace switching cancels the previous workspace's request
chains. A failed operation can be reviewed and retried on a later check.

There is **no unattended integration server job**. Closing Relations stops these
checks; edits in Deck or Calendar are read when an authorized editor returns.
Connections are personal to the current user/workspace, and synchronization
does not grant access to either app's records or files.

## Verification and references

Required checks and the scope of release evidence are described in
[VERIFICATION.md](VERIFICATION.md). These are separate from Docker deployment,
signing and official App Store release gates; this guide is not a claim that
those gates have passed.

- [Relations integration endpoint contract](API_CONTRACT.md#native-nextcloud-integrations)
- [Funding Gantt integration and scope](GANTT_INTEGRATION.md)
- [Nextcloud public JavaScript APIs](https://docs.nextcloud.com/server/stable/developer_manual/digging_deeper/javascript-apis.html)
- [Official file-picker library](https://github.com/nextcloud-libraries/nextcloud-dialogs)
- [Public Calendar manager interface](https://github.com/nextcloud/server/blob/v35.0.3/lib/public/Calendar/IManager.php)
- [Public writable-calendar interface](https://github.com/nextcloud/server/blob/v35.0.3/lib/public/Calendar/ICalendarIsWritable.php)
- [Public Calendar creation interface](https://github.com/nextcloud/server/blob/v35.0.3/lib/public/Calendar/ICreateFromString.php)
- [Deck's supported REST API](https://github.com/nextcloud/deck/blob/main/docs/API.md)
- [CalDAV protocol](https://www.rfc-editor.org/rfc/rfc4791)
- [Conditional HTTP requests](https://www.rfc-editor.org/rfc/rfc9110.html#name-conditional-requests)
