# Connected work in VANSOR Workspace · 0.1.7

Use Workspace to keep people, organisations, funding, products and their work
together. Deck holds connected board tasks, Calendar holds connected events, and
Files holds documents. Each app keeps its own sharing and permissions.

## Work home

Open **Work** and choose **Assigned to**. Filter the list by overdue, due today, upcoming or undated tasks. Use **Assign** to select a primary assignee and colleagues. **Schedule** opens Dates & milestones. With a time set, use the 15-minute or one-hour buttons to adjust the deadline. **Done** closes a task.

The Work selector also opens projects, documents, agreements and activity. **Deck boards** and **Calendar events** keep their own access controls. **Sync connected work** reports partial failures. Linked work is checked while Workspace is open.

## Start with a stakeholder

1. Open **Stakeholder map** and select a marker. You can also open a
   person or organisation from the directory.
2. The first **Overview** tab shows open **Tasks**, **Documents** and **Useful
   links**, with contact information and locations.
3. Choose **Add task**, **Link document** or **Add link**. New work opened from
   this profile starts linked to that stakeholder.

Tasks show deadlines and assigned users. Open a task to edit its description,
start, deadline, optional end, tags and multiple assignees. A date-only deadline
can stay date-only. Use an explicit time when the task has an exact cutoff;
imported times are displayed in your local timezone with an offset.

Use the record editor's **Essentials**, **Details**, **Dates & milestones**, **Connections** and **Access**
sections for its main fields, business context, related records and visibility.
Workspace managers can define typed custom fields and choose which are required.
Connections can describe introductions, ownership or collaboration with dates,
strength and evidence. Related records show backlinks.

The stakeholder overview includes explicitly connected work, including work
linked through a project or a contact at an organisation. A shared city or a
relationship between two organisations does not automatically make all their
tasks belong to one another.

## Keep documents and useful links with the work

Choose **Link document**, give it a name, and use **Choose from Files** to select a
Nextcloud file or **Upload a file** to add one. Link the document to the relevant
stakeholder, funding opportunity, project or agreement, and add a review/expiry
date if needed. An external document can use its web address instead.

Uploads through Relations go into your **Relations** folder. The limit is
**25 MiB**, subject to any smaller server limit; larger files can be uploaded in
Nextcloud Files first. A filename collision creates a new name, preserving the
existing file. Opening a linked file checks its current Nextcloud access.

**Add link** saves a titled http/https reference, such as a partner portal,
application page or product brief. It is an ordinary linked document record and
can be edited later.

Linking or uploading does not share a file. A colleague needs both permission to
read its Relations document record and permission to open the underlying
Nextcloud file.

## Add a task to Deck

1. Save and open the task, then choose its **Connections** tab.
2. In **Deck**, select **Add to Deck** and choose an accessible board and list.
3. Create a new card, choosing assigned board users and tags, or select an
   existing card. Existing-card connections let you import its task fields now
   or retain both versions until a later change.
4. Save the connection. **Open in Deck** takes you to the actual card.

Title, description, start/due dates, completion, tags and assigned users can
synchronize in both directions. Multiple workspace members are supported.
Assignees who belong only to Deck remain assigned in Deck; connecting a task
does not add them to the Relations workspace.

For an organisation, person, funding opportunity or other business record, use
**Add linked task** or **Import from Deck** in its Connections tab. The follow-up
task carries the card workflow; the business record keeps its profile, amounts,
contacts and application phases.

To bring existing cards into Relations, open **Deck & Calendar → Deck boards**.
Choose a board/list, search and select cards, then **Import selected**. Imports
default to **Only me, until I share it**; choose workspace access deliberately.
Opening the importer from a stakeholder keeps that stakeholder as the related
record. Reimporting an accessible card already connected to a task reuses it.

Board members can see the card's task content. Relations ownership, record
visibility and linked-file access remain separate. Deleting a Relations task
does not delete its Deck card.

## Put deadlines in Calendar

For generated reminders, open **Relations settings**, choose a writable
**Calendar**, enable **Create Calendar events for new deadlines**, and save.
This personal setting applies to your selected Relations workspace. The initial
calendar is chosen here; the record's connection panel is for checking,
reviewing and pausing existing links.

Saved task deadlines, relationship reviews, document reviews, project
ends/milestones, agreement dates, opportunity close dates and confirmed funding
phases can become Calendar events. Changing a supported date in either app
updates the connected field/event. Agreement notice dates are calculated:
change their source renewal/end date or notice period in Relations.

Date-only deadlines remain all-day entries. Exact task times retain their
instant. Funding cutoffs use their saved time and IANA timezone; uncertain,
rolling or unannounced dates do not become invented exact Calendar deadlines.
Generated reminders use a short title and source link; restricted records use
generic titles. They do not copy private notes or file contents or create
invitations.

### Import existing events

Open **Deck & Calendar → Calendar events**. Choose a writable calendar and
**From/Through** dates, then **Find events**. Select events, an optional
**Connect to** record, and task access, then import. Results are limited to
200 events per search; narrow the period if necessary.

Imports default to **Private to me**. They create connected tasks while keeping
the original events, and repeated imports reuse accessible connected tasks.
Title, description, categories and dates are mapped. The event's start becomes
the task's due date, and its start/end remain available for scheduling. Supported
date edits retain the event's timezone context and unchanged duration.

Invitations can be imported for reference, but their outgoing changes and
attendee/organizer workflow stay in Calendar. Recurring series and recurrence
exceptions are not supported for import. Task assignees are not Calendar
attendees. An imported event is kept if its Relations task is deleted.

### Review a conflict or pause a connection

If both sides changed, open the task's **Connections** tab and review the issue.
For Deck, choose **Use Deck changes** or **Send Relations changes**. For Calendar,
choose **Use Calendar changes** or **Use Relations changes**. These choices
replace mapped fields, so select the version you want to retain.

**Disconnect Calendar** preserves the record and event and pauses automatic sync
for that record. **Reconnect Calendar** resumes its former links after checking
access; changes made during the pause may require review. If an event was
deleted, restore it in Calendar or disconnect the record. A failed operation
does not undo a saved Relations record.

Turning off the settings option pauses generated reminders without mass-deleting
them. Explicit imported-event links stay connected until you disconnect them.

## Several dates and the stakeholder mindmap

Use **Dates & milestones** on a customer, person or proposal to add several named dates with independent Calendar events. The **Stakeholder mindmap** and combined **Address book** use the same canonical stakeholders and relationships. See the [stakeholder workspace guide](STAKEHOLDER_WORKSPACE.md) for the full workflow.

## Filter the map by deadline

On the stakeholder map, expand its filters and use **Deadline period**:

| To see | Choose |
| --- | --- |
| Everything regardless of date | **All dates** |
| Work during 2027 | **A specific year → 2027** |
| A particular application or delivery window | **Custom date range**, then **From** and **Through** |
| Completed work in a selected period too | **Include completed work** |

Both endpoints are inclusive: a range ending 31 December includes that day.
A year is 1 January through 31 December. Date filters exclude undated work.
An incomplete or reversed custom range shows an explanation and no matches.

A stakeholder matches when its own review or explicitly connected work has a
matching deadline. Marker counts and the result list use the same matching
records. Only accessible records contribute. An estimated date keeps its
uncertainty; filtering does not confirm it.

### Funding and Gantt

The **Funding & priorities** workspace has **Map**, **Gantt** and **Priorities**
tabs. Its Map/Gantt filters also offer **Deadline period**. Funding matches when
a recorded application phase falls within the selected period. If you also
choose a timing preset or date certainty, the same phase must satisfy those
date conditions. Completed phases are excluded unless the selected period's
**Include completed work** option admits them.

Switching between Map and Gantt keeps the funding selection. The Gantt chart
receives the matching funding records, including their other phases for context,
and can include explicitly connected tasks/projects. Its own **Year**, scale and
date-certainty controls determine what is drawn. **Include all workspace work**
broadens that context explicitly; a matching funding phase is not a promise that
every connected task falls inside the map's date range.

Select a bar or deadline to open its record; edit the record to change dates.
Single deadlines appear as diamonds, saved work periods as bars, and uncertain
dates stay visibly distinct. The schedule list provides another way to review
the same entries. Relations uses the Frappe Gantt engine also used by Deck, with
Relations records as its chart input. Read the
[funding and priorities guide](FUNDING_PRIORITIES.md) for assessments and schedules.

## Import your existing register

Open **Import CSV** from the directory, funding workspace or settings. Choose a
UTF-8 CSV/TSV or JSON file, map columns, review errors and duplicates, then confirm
the planned records. Unknown columns can be kept as custom details or ignored.
An organisation/person row can also create a linked location.

The file limit is **2 MiB** and **1,000 source rows**; the final batch must also
fit **1,000 records**, including generated locations. Correct or explicitly
exclude problematic rows before confirmation. Imports validate the complete
batch before committing and do not overwrite existing records. Ambiguous
name-based links require correction. JSON transfers the record graph with new
identities; previous owners, access grants and file IDs do not grant destination
access.

See the [CSV import guide](CSV_IMPORT.md) for templates and mapping details.

## When connected changes appear

Relations checks connections while it is open and visible: on opening, after
saved changes, when focus returns, and approximately every 60 seconds. Use
**Sync Calendar**, the Deck direction controls, or **Check connected work** in
settings for an immediate review/check.

Closing Relations stops these checks; they resume when an authorized editor
returns. There is no unattended integration server job. Deck's separate card,
label and assignment requests are not one atomic operation. Closely timed
external edits or partial failures can require review and retry; cross-device
card creation is not guaranteed exactly once.

## Further references

- [Integration behaviour and limits](INTEGRATIONS.md)
- [Nextcloud Files and WebDAV](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html)
- [Nextcloud Calendar](https://apps.nextcloud.com/apps/calendar)
- [Official Deck REST API](https://github.com/nextcloud/deck/blob/main/docs/API.md)
- [Nextcloud app management](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html)
