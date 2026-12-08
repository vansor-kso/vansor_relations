# Simpler everyday use

Relations is organised around the job the user wants to do. Each page starts with its purpose and the controls needed for that job. Less frequent filters, settings and detailed context expand when requested; records and connections remain available through the same editors and Nextcloud sidebar.

This guide describes the interface and the source review performed for this iteration. It is not a browser acceptance report or an App Store release declaration. Completed runtime checks and their limits belong in [verification](https://github.com/vansor-kso/vansor_relations/blob/main/docs/VERIFICATION.md).

## Six main destinations

| Destination | User story and starting view | Optional detail |
| --- | --- | --- |
| **Overview** | “What should I work on next?” Three compact summaries cover Funding, Products & ideas, and Stakeholders. Next actions and upcoming dates follow immediately. | **More detail** contains application finances, product priorities, document preparation, funding stages and relationship follow-ups. |
| **Map** | “Where are our stakeholders and funding opportunities?” Select Stakeholders, Funding or both; open a marker for the underlying record. | **Filter map**, **Browse records**, **Map legend** and **Map options** open when needed. |
| **Stakeholders** | “Find a person or organisation and agree a next step.” Start in the combined **Address book**. | Switch locally to **Mindmap**. Directory filters, display options and bulk actions expand separately. |
| **Funding** | “See what is in preparation, what we applied for and what was received.” Start in **Overview** with status, finances and upcoming obligations. | **Opportunities**, **Applications**, **Gantt** and **Priorities** serve browsing, application tracking, planning and comparison. Geographic exploration stays on the main Map. |
| **Products & ideas** | “Choose what to build next, then put it on the roadmap.” Start with an overview of the top assessed products and ideas to explore. | **Priorities** compares records; **Roadmap** shows saved work periods and dates. Type is easy to filter; further filters and scoring settings expand on demand. |
| **Work** | “Carry out the work and keep its dates and records together.” Start with Tasks. | One **Show** selector opens Tasks, Deadlines, Projects, Opportunities, Documents, Agreements, Activity, Connections or Deck & Calendar. |

**Settings** stays in the navigation footer. **More tools** contains Network health and Feedback. Older direct links to people, organisations and individual work views remain valid. Historical funding-map links resolve to the main Map. There is no second global row repeating all main destinations. The top search appears on record views; Settings, Network health, Feedback and Deck & Calendar use their own page controls.

## Overview: orient, choose, act

The default page has three portfolio summaries and two working panels. **Next actions** keeps the existing bounded queue of up to six suggestions, balanced across overdue tasks, funding, products and important stakeholder follow-ups. **Coming up** shows four dates and links to the full Deadlines view. Past dates and estimates remain available in the date selector; an estimate is not presented as a confirmed obligation.

Responsibility defaults to **Everyone** and the upcoming period to **Next 30 days**. **My work** uses record ownership and task assignments. Search narrows the subjects while accessible related records can still supply assessment, contact and follow-up evidence. Portfolio counts cover all dates, and the scope remains stated below the cards.

The former large finance, product and document blocks no longer push next actions below the main working area. They sit together under the closed **More detail** disclosure. Document readiness checks mount when that disclosure is opened. Its document list uses the same scoped records as the overview, including tasks assigned to the current user. A checklist-only workspace still exposes this detail rather than showing an empty-workspace message.

Application finances retain accessible archived history and separate currencies. Product rankings and assessment gaps use the same configured product rubric as Products & ideas. The funding assessment rubric stays separate. No aggregate displayed on this page is an independently editable business record.

## Map: select categories, filter, open

The map is a primary destination and combines stakeholder locations with funding locations. Independent category checkboxes permit either category, both or neither. **Browse records** provides a list and a route to records without coordinates. Numbered markers open the matching records; individual markers open the common record sidebar.

**Filter map** starts closed. Stakeholder type, relationship, tag, country, funding stage and deadline period appear in context. **More filters** holds importance, owner, funding instrument and the visible-area option. Active criteria remain visible through the filter summary; clearing filters also removes inherited criteria. A year or inclusive custom date range can match recorded funding, customer and connected-work dates.

Map regions, fitting markers, optional legend, custom SVG symbols and colours remain available. A funding-only empty map offers **Add funding**. Marker geography does not establish eligibility, a commercial relationship or a confirmed application date.

## Stakeholders: find, open, connect

The address book starts with **Show**, **Relationship** and relevant **Tag** filters. Its default columns are **Stakeholder**, **Contact details**, **Relationship** and **Next step**. Email and phone share a column. **Add stakeholder** offers Person or Organisation, with **Import CSV** alongside it.

- **More filters** exposes importance, owner, records needing attention, country, industry and status. An active count makes additional filtering visible.
- Inherited map-area or deadline filters are shown explicitly. **Clear map filters** removes them without clearing directory choices.
- **Display options** contains sorting, page size and optional columns. Opening a stakeholder remains the route to all its details.
- **Select records** reveals checkboxes and permitted export/bulk-update actions. Ordinary browsing does not show bulk controls.
- **Next step** shows the next dated open task; “No scheduled task” does not imply that there are no undated tasks.

The **Mindmap** offers **Full network** and saved named selections such as Example suppliers or Example research group. A named mindmap chooses existing people and organisations, optionally including one or two connections away. Its membership does not create relationships or change record permissions. Filters, the name list and legend/help are optional.

Hover or keyboard focus shows a summary; selecting a card opens the same record as the address book. Preview facts put each label above its value, explicitly overriding Nextcloud's global definition-list positioning. Long names, owner names, focus text and contact details can wrap. The name list and editors now respond to available content width, including an open sidebar, rather than relying only on browser width. Pan, zoom, temporary card positioning and directed relationship creation remain available.

## Funding: browse, apply, follow through

**Overview** shows opportunities, preparation, pending answers, awards and application finances. Financial totals distinguish requested, awarded, actually received and outstanding amounts. Next deadlines and preparation records lead directly to their details and documents. The Funding section contains no second map.

**Opportunities** starts with Country and When. More filters exposes scope, instrument, certainty, stage, eligibility, quick views and sorting. Active year/range filters remain visible and filter chips can be removed separately. Its bounded table places opportunity, available funding, next date and next action together; narrow content widths use labelled rows.

**Applications** is the register of actual proposal rounds. Drafts, submitted applications, decisions and payments remain distinct. The next action follows the state: mark as applied, record a decision or record a payment. Application dates remain actionable after submission and an award. Displayed totals state their scope; list filters do not silently redefine the financial ledger. Document readiness refers to the opportunity's connected files and checklist.

**Gantt** starts with chart year and scale. Connected work is included by default; unrelated workspace work is not. Planning options exposes date certainty and wider work scope. The schedule list and **Awaiting an exact date** queue are optional. Confirmed dates, estimates and undated records remain distinct. The accessible schedule list wraps to a vertical layout at narrow content widths, including beside an open record sidebar.

**Priorities** supports deciding which funding to pursue. Scoring explanations, weights, per-row context and funding still to assess are optional detail. Scores retain missing-answer ranges, evidence and blockers. Money retains its currency and basis; unlike amounts are not combined into a single score automatically.

## Products & ideas: compare choices, then plan

The type selector separates **Products**, **Ideas** and **Themes**. Stage and product-line filters are optional and applied consistently to the local views.

- **Overview** surfaces up to three active, fully assessed, unblocked products and a short list of ideas. Incomplete assessments and blockers stay explicit. A product does not become a top recommendation merely because one unanswered criterion was treated as zero.
- **Priorities** offers explicit sorting, TRL/current and target maturity, commercial potential, delivery/fit and the next step. Long content wraps within bounded columns; narrow content widths use labelled stacked rows.
- **Roadmap** shows saved periods, decision/delivery dates and named milestones. Undated items remain available for scheduling. Selecting a bar or diamond opens its source record; the date list provides a non-graphical route.

Scoring guidance distinguishes the priority score from TRL and commercial likelihood. Advanced product scoring settings show the defaults and allow authorised workspace managers to change the rubric. Other users can inspect how the shared score is calculated. Missing active answers remain explicit; changing a rubric recalculates the product views and the main Overview from the source answers. Agent/import instructions define the corresponding answer fields and must be kept aligned with this configuration.

## Work: one selector, one task per page

| View | Everyday flow | Optional detail retained |
| --- | --- | --- |
| **Tasks** | Filter Open, Overdue, Completed or All; open a task or mark it complete. | Full notes, links and Deck connection stay in the task record. |
| **Deadlines** | Choose When and Responsibility; open the dated record or complete supported work. | Type and completed dates are under More filters; Calendar connection explains setup. |
| **Projects** | Review delivery status, the next step, milestones and end date. | Project context holds reference, budget and longer description. |
| **Opportunities** | Start with a compact list and update a stage. | Choose Board by stage for the draggable board; expand Pipeline totals for separate currency totals. |
| **Documents** | Find the record, its related work and review/expiry date; open it for the file. | Type and owner columns are optional. Files retain their own access rules. |
| **Agreements** | Find the commitment and renewal/end date. | Type and owner columns are optional; automatic renewal and notice information remain visible where applicable. |
| **Activity** | Read the conversation or decision and its outcome. | Expand Notes & actions for longer context. |
| **Connections** | Follow a source stakeholder through its relationship to the target. | Open either stakeholder or the connection itself for full details. |
| **Deck & Calendar** | Choose Deck boards or Calendar events, browse accessible items and import connected work. | Connection settings, sync state and sharing explanations remain available. |

## Record details and supporting tools

A record opens in Nextcloud's sidebar with **Summary**, **Work**, **Emails** and relevant **Connections**. Contact information, stakeholder actions, linked dates and work stay close to the record. Longer field lists, activity history and management actions expand on demand. Labels and values stack in narrow detail lists; names, owner names, tags and linked-record text wrap within the sidebar.

The editor starts with **Essentials**, with **Dates & milestones** available for supported records. **More options** opens detailed context, connections and ownership/access. Additional information and metadata are collapsible; required fields remain in the main form, and validation can reveal the section needing attention.

**Import** has four steps: choose a file, map/transfer fields, review the exact records, and import. Optional agent templates are available without obscuring ordinary upload. Duplicate choices and validation remain explicit. Mapping, duplicate and preview tables wrap long text and scroll within their own container. Import creates new records; it does not silently overwrite existing records or transfer file contents.

**Network health** starts with four action queues: missing locations, relationships to reconnect, missing follow-ups and unverified details. Further checks, duplicates, coverage/totals and audit history expand separately. **Feedback** starts with open issues and ideas; release information is optional. Feedback rows wrap at narrow content widths.

**Settings** groups connection setup, branding, data exchange, workspace/team access and advanced configuration. Company branding is workspace configuration; it does not add another primary navigation section. Native Files, Mail, Deck and Calendar access remain independently enforced.

## Source review and browser acceptance

Review the following source surfaces for page purpose, progressive disclosure, long text and narrow content widths. Runtime behaviour must be checked in real Nextcloud; source review cannot establish a working external mailbox, a successful Deck/Calendar round trip or live file permissions.

Validate the supported layouts on the exact build being released. Check the Work views, product views with an open sidebar, funding views, map filters, settings, network health and feedback. Keep connector, form, keyboard and responsive-layout acceptance separate; record the executed scope in the current release evidence.

| Surface | Expected behaviour | Acceptance checklist |
| --- | --- | --- |
| Overview and expanded details | Finance/product/document blocks moved behind one closed disclosure; working queue is immediately below three summaries. Product rubric wired into the common model. | Default disclosure closed; all three subjects visible; My work/search/horizon correct; expand and open a product, application and document checklist. |
| Main Map, filters, results, empty state | Existing progressive controls and category layers retained. Funding-only empty state now creates funding. | Toggle either/both/no layers; year and custom period; cluster/unlocated list; funding-only empty state; select a marker. |
| Address book, optional columns/bulk controls | Fixed columns, wrapping and labelled narrow rows retained. | Long name/email with default and optional columns; sidebar open; filters and Clear map filters; selection hidden until requested. |
| Full/named Mindmap, preview, connections editor | Added the missing content-width container and narrow-editor rules; bounded zoom controls. Existing label/value reset retained. | Full network and saved selection; hover node and connection; keyboard focus; Browse names with sidebar; new/edit named mindmap and connection form. |
| Funding Overview / Opportunities / Applications | Financial scope, state actions, wrapping tables and optional filters reviewed; no Funding map introduced. | Wide and narrow tables; financial currencies; current/archived applications; open a draft, pending and awarded round. |
| Funding Gantt / Priorities | Schedule rows now adapt to available content width; comparison detail remains optional. | Gantt bar, date-list row and undated item; narrow sidebar layout; criteria explanation and assessment action. |
| Products Overview / Priorities / Roadmap | Top products, separate idea/type views, bounded comparison table and chart/list paths reviewed. Scoring editor is maintained with the rubric implementation. | Product and idea filters; priority sort; top-three/range consistency after custom metrics; roadmap/date list; long table content and sidebar. |
| Work: Tasks / Deadlines / Projects / Opportunities | Compact defaults, optional detail and content-width layouts retained. | Task state, owner/date labels, advanced date filters, project context, opportunity list/board with long names. |
| Work: Documents / Agreements / Activity / Connections | Bounded tables, optional columns/context and narrow relationship layout retained. | Optional columns, long file/title/relationship text, contact/date context and sidebar actions. |
| Record summary / editor / import | Long owner names, linked text and tags wrap; import table text now wraps. Existing validation/advanced sections retained. | Open long-text record; expand details; edit essentials/dates/access; CSV mapping and review with long headers/values. |
| Network health / Feedback | Disclosure-based reports retained; feedback gains content-width wrapping. | Expand reports/audit; long feedback body and Resolve/Reopen button beside sidebar. |
| Settings / connectors / agent guide | Reviewed in parallel with this source audit; runtime results are recorded separately and capability limits must remain explicit. | Company SVG/image controls; Mail state; Deck and Calendar round trips; actual folder/file/checklist operation; guide download. |

Model regressions should check that custom product criteria change Overview ranking and attention without changing funding assessments. Include permission scope, ownership, search context, invalid or completed dates, archived financial history and a bounded balanced queue. Compile changed Vue scripts and templates, then record the final build and native browser results for the current release.

Related guides: [stakeholders](STAKEHOLDER_WORKSPACE.md), [funding and priorities](FUNDING_PRIORITIES.md), [connected work](CONNECTED_WORK.md), [CSV import](https://github.com/vansor-kso/vansor_relations/blob/main/docs/CSV_IMPORT.md), and [agent operating guide](AGENTS.md).
