# Stakeholder workspace

Workspace keeps one set of people, organisations and connections across the
**Map**, **Stakeholder mindmap** and **Address book** views. Use the stakeholder
tabs to switch between Overview, Address book and Mindmap; Map remains its own main
destination with Stakeholders, Funding and Products layers. Product locations
come from explicitly linked sites or stakeholders. None creates a second copy
of your contacts.

## Interactive overview

The stakeholder Overview shows people and organisations, relationship roles, location coverage and open follow-ups. Chart segments and their labelled legends can be activated with the keyboard or pointer. A drilldown retains the search and existing filters used by the count and applies the chart selection as an additional visible filter. Closed, completed, cancelled, archived and deleted tasks are excluded from open follow-ups; cancelled, archived and deleted locations do not count as active coordinates.

Add or edit a stakeholder's linked location and open **Choose location on map** to pick coordinates from the offline map. Manual coordinates remain available. Confirm the location precision yourself; clicking a map does not establish a verified street address.

## Address book

Open **Address book** to browse organisations and people together. Start with
Show, Relationship and relevant Tag filters; **More filters** reveals importance,
owner, records needing attention, country, industry and status. Search uses the
same workspace search as the other views. Default columns are Stakeholder,
Contact details, Relationship and Next step, with email and phone together.
**Display options** contains sorting, page size and optional columns. Long values
wrap; narrow content widths use labelled rows instead of overlapping columns.

Choose **Add stakeholder** for a person or organisation, or **Import CSV**. Selecting a record
opens the normal Nextcloud detail sidebar, with contact information, locations,
tasks, documents, links, named dates and connections. The specialised **People**
and **Organisations** views remain available.

This is the Workspace address book. It does not create a separate Nextcloud
Contacts/CardDAV address book or claim to synchronise with the Contacts app.
The two applications continue to use their own records and sharing rules.

## Several dates for a customer or proposal

Open the record and choose **Add date** in **Dates & milestones**. You can also
use the **Dates & milestones** tab in the full record editor. Each entry has:

- A descriptive label, such as Customer workshop, Proposal submission or Decision.
- A date, with an optional exact local time.
- A type: meeting, proposal, follow-up, decision, delivery, review or other.
- Optional notes and a completed flag.

A record can contain up to 100 named dates. Organisations, people,
proposals/opportunities, projects, agreements, documents, funding opportunities
and products/ideas support them. A proposal stored as a document supports the
same date section as an opportunity at the proposal stage.

Use **Manage dates** to edit, reorder, complete or remove entries. Stable IDs
keep each date linked to its own Calendar event when labels or ordering change.
Dates on the same day remain separate entries. Existing primary review dates,
funding phases and project milestones remain available alongside these dates.

### Calendar connection

Choose a writable calendar in **Workspace settings** and enable creation of
Calendar events for new deadlines. Saving a record then sends each named date
to its own event. The existing connection and access checks apply. Date-only
entries are all-day events; exact cutoffs retain their timestamp. Destination
access and connection settings must be verified for the current user/workspace.

Select **Calendar connection** from the date section to inspect linked events
and their synchronization status. Moving a generated event in Calendar updates
the correct named date in Workspace. Changing or removing one date leaves the
other dates' identities intact. A restricted record uses the existing generic
Calendar title policy; private notes are not copied into generated reminders.

Synchronization currently runs while Workspace is open and visible, on saved
changes, return to the app and periodic checks. Newly saved records take priority
after the current record finishes; saves made during an active pass are retained. Calendar conflicts remain
visible and require choosing which version to retain. This release adds no
unattended synchronization job or meeting-invitation workflow.

Named dates also appear in **Deadlines**, the **Overview** queue, and linked
stakeholders' map deadline filters. Choose **Dates & milestones** in the deadline
type filter to see only these entries. Completing a date does not complete the
whole customer, proposal or project. JSON export/import preserves named dates.
CSV templates support `date1Label` / `date1At` through the third named date, or a
`scheduledDates` JSON cell for a larger list. Use the installed template and
[agent import guide](AGENT_IMPORT.md) for precise formats.

## Stakeholder mindmap

The mindmap draws people and organisations as nodes and their saved relationships
as labelled connections. A person's organisation provides a **Works at** link.
Other relationship types come from the normal relationship records; sharing a
city or category alone does not create a connection.

Choose **Full network** for all accessible stakeholders or create a named
selection such as **Example suppliers** or **Example research group**. A named mindmap selects existing people and
organisations and can include direct connections or two steps of neighbours.
It saves membership and depth as a view; it does not invent relationship records
or change permissions. Rename/edit its membership through the same view controls.

Use the graph controls to zoom, pan and fit the network. Select a stakeholder to
open the normal detail sidebar. Hover or keyboard-focus nodes and connections
for summaries; use the detail sidebar for the full editable record. Search and
filters narrow the graph, and neighbourhood focus helps inspect a stakeholder's
immediate connections. The list alongside the graph also provides a way to find
and select a contact.

Summary labels sit above their values, overriding Nextcloud's global
definition-list positioning so status, owner, importance and relationship facts
cannot overlap. Long names and contact details wrap. **Browse names**, zoom
controls and editors respond to the available content width, including an open
record sidebar. Hover summaries provide context; the record sidebar remains
the full editable source.

Choose **Add connection** to select the two stakeholders and describe their
relationship. The saved connection is the same record used by the rest of
Relations. Node positions are view adjustments; they do not change business
addresses or geographical map locations. Dragged positions survive ordinary
record refreshes. They remain temporary to this view: reopening the view or
changing the graph topology starts a new layout. Hover summaries appear away
from their target card and close when a drag begins.

The graph and its counts only use records available to the current workspace
user. Connections whose endpoints are unavailable are omitted. Each underlying
file, Deck board and Calendar still has its own access rules.

## References

- [Nextcloud Calendar integration interfaces](https://docs.nextcloud.com/server/stable/developer_manual/digging_deeper/groupware/calendar.html)
- [Nextcloud Contacts user guide](https://docs.nextcloud.com/server/stable/user_manual/en/groupware/contacts.html)
- [Connected-work guide](CONNECTED_WORK.md)
- [Integration mappings and limits](INTEGRATIONS.md)
