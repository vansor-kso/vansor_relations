# Prepare and import research, products and linked work

Workspace accepts UTF-8 CSV, TSV and JSON. Use **Import CSV** from the relevant page or **Settings → Import & export**. Choose a starter template, fill it yourself or give the field contract and instructions to an agent, then review the mapped information before saving.

The Map, Overview, Gantt, Priorities and Mindmap are views of the same records. **Import each item once.** A product added as an initiative appears in Products & ideas; its dates and connections supply the other relevant views.

## Choose the right template

The import dialog offers **Download starter CSV** for everyday use. **Detailed templates & agent instructions** contains all-column templates, a spreadsheet field dictionary, a machine-readable JSON contract, a reusable agent instruction file and a self-contained linked example.

| Information | `kind` | Main fields |
| --- | --- | --- |
| Organisation or customer | `organization` | Name, roles, contact details, industry, technologies, location, map icon/colour, connections, named dates |
| Person | `person` | Name, organisation, job title, contact details, location, icon/colour, named dates |
| Additional office or facility | `site` | Organisation **or** person, address, latitude/longitude, precision, icon/colour |
| Funding opportunity | `funding` | Instrument, amounts, currency, eligibility, map coordinates, source, application stage and deadline phases |
| Product, idea or theme | `initiative` | `initiativeType`, product line, topic, technology, offering type, TRL/target TRL, value, market, effort, scores, roadmap dates and connections |
| Task | `task` | Related item, title, due/start/end dates and category |
| Activity | `interaction` | Related items, date, channel, summary and outcome |
| Sales opportunity | `opportunity` | Organisation, sales stage, amount, currency, probability and expected close |
| Project | `project` | Related items, dates, delivery status, budget and milestones |
| Agreement | `agreement` | Organisation, type, dates, renewal, notice period and document |
| Link/document reference | `document` | Related items, document type, safe web URL and review date |
| Connection | `relationship` | Source, target, type and rationale |
| Saved view | `view` | View type, filters and bounds |
| Feedback | `feedback` | Screen, severity and description |

Every kind has a starter and full template in [import-templates](import-templates). Templates needing linked organisations include fictional support rows, so there are no unresolved “replace with ID” placeholders. Replace the examples before a real import. The [linked example](import-templates/linked-example.csv) demonstrates a research organisation, its contact, a product, a funding route, a task, a document and a relationship.

## Instructions for an agent

Give an analyst or coding agent these two files:

- [Agent instructions](import-templates/agent-instructions.md)
- [Import contract](import-templates/import-contract.json)

The [field dictionary](import-templates/field-dictionary.csv) lists every supported column, type, permitted value, range and applicable record kind. It is generated from the same field declarations as the app and includes advanced fields from the native validation schema. The live dialog downloads match the installed app version. Its contract and dictionary also include the current workspace’s custom field definitions, their applicable kinds and required answers. The saved example kit contains no workspace-specific configuration.

An example request is:

> Research these stakeholders and products. Use the attached Workspace import contract. Return one CSV UTF-8 file with canonical kinds, unique source IDs, evidence links, accurate coordinates and all supported information. Keep unknown dates, TRL, financial estimates and priority answers blank. Label estimates and their basis. Link the records by source ID and use the named-date fields for several deadlines. Do not invent purchase commitments or eligibility. I will review the file in Nextcloud before importing.

An Excel workbook is useful for preparation, but `.xlsx` is **not** accepted directly. Save the finished sheet as **CSV UTF-8**; use separate files for sheets with different column layouts, or a mixed-kind CSV with a `kind` column.

## Scalar values and missing information

Use exact column names from the contract. Capitalisation and common aliases are accepted, but canonical names give the clearest review. Decimal numbers have no currency symbols or thousands separators. Supply money and currency separately, for example `valueAmount=250000` and `currency=EUR`.

Leave unknown optional cells blank. `0` is a genuine zero; `false` is a genuine negative answer. Product TRL is a whole number from 1 to 9, while the five priority ratings are whole numbers from 0 to 5. TRL is technical maturity and does not substitute for customer demand or revenue likelihood. Use `trlEvidence`, `customerEvidence`, `valueBasis`, `revenueHorizon`, `tamBasis` and source links to explain estimates.

For products, `technologies` is text, for example `RF sensing; analytics`. For organisations, `technologies` is a list of labels separated by semicolons or pipes. `offeringType` supports `hardware`, `software`, `hybrid`, `service` or `other`. Do not put hardware or software in a boolean column unless you intentionally want a custom value.

Roles, tags and multiple-reference fields use semicolons or pipes. The import review keeps unfamiliar columns as visible custom values by default; it does not silently discard them. Advanced `customFields` JSON accepts up to 80 named scalar values. A value cannot be supplied both in that object and in a separate custom column.

## Locations and marker styling

Use latitude and longitude together. Organisations and people with address or coordinate columns create a separate linked location record; those generated locations count towards the batch limit. Multiple locations should be separate `site` rows. No address is sent to a geocoder during import. The agent should supply researched coordinates and appropriate precision.

`mapIcon` accepts:

`defence`, `dual-use`, `customer`, `satellite`, `data`, `climate`, `radar`, `navigation`, `maritime`, `aviation`, `research`, `university`, `government`, `investor`, `supplier`, `partner`, `manufacturing`, `software`, `hardware`, `energy`.

`mapColor` accepts `red`, `green`, `yellow`, `black`, `white`, `blue`, `purple` or `orange`. Leave the fields blank for the app's automatic styling. These are approved icon names; CSV cannot inject arbitrary SVG markup or executable content.

## Several dates on one item

For a spreadsheet, the easiest columns are:

| Date | Name | Date/time | Optional fields |
| --- | --- | --- | --- |
| First | `date1Label` | `date1At` | `date1Category`, `date1Notes` |
| Second | `date2Label` | `date2At` | `date2Category`, `date2Notes` |
| Third | `date3Label` | `date3At` | `date3Category`, `date3Notes` |

Both name and date are required for an included date. Categories are `meeting`, `proposal`, `follow-up`, `decision`, `delivery`, `review` or `other`. The default is `other`. `deadline1Title`/`deadline1Date` and corresponding 2/3 variants are accepted aliases.

For more dates, the `scheduledDates` cell contains a JSON array, supporting up to 100 dates on one organisation, person, opportunity, project, agreement, document, funding record or initiative:

```json
[
  {"id":"workshop","label":"Customer workshop","dueAt":"2027-01-20T10:00:00+01:00","category":"meeting","completed":false},
  {"id":"proposal","label":"Proposal submission","dueAt":"2027-02-15","category":"proposal","notes":"Submit the final package.","completed":false}
]
```

CSV quoting doubles the inner quotation marks. Spreadsheet software handles this when saving CSV; the example files demonstrate the exact encoding. JSON objects can omit `id`; the server assigns a stable identity. If provided, IDs must be unique within the date list and contain up to 64 letters, digits, hyphens or underscores. Friendly date columns append to JSON dates; they do not overwrite them.

Use `YYYY-MM-DD` for all-day dates. Precise times require a zone offset or `Z`, such as `2027-01-20T10:00:00+01:00`. Ambiguous local times and impossible calendar dates are rejected. Named dates participate in the existing Calendar integration when it is configured and the user has permission. Import cannot grant Calendar access or choose a destination on another user's behalf.

Do not repeat the same primary deadline as an extra named date unless you intend two distinct entries.

### Funding application phases

Use `deadlines` JSON for the actual funding process, including uncertainty, source evidence and conditional stages:

```json
[
  {"id":"outline","name":"Outline","dueAt":"2027-03-01","dateStatus":"provisional","done":false},
  {"id":"full","name":"Full proposal","dateStatus":"awaiting","dateText":"Date announced after invitation","condition":"Only if invited","done":false}
]
```

A confirmed phase requires a date. Dated phases use `confirmed`, `provisional`, `planned` or `window`; unknown, rolling or awaiting phases keep their wording without an invented cutoff. Exact phase times also support `time` (`HH:mm`) with an IANA `timezone`. Up to 200 phases are allowed. Use named dates for your internal workshops or reviews and phases for the funding route's deadlines.

### Project milestones

Projects support `milestones` JSON with up to 200 entries:

```json
[{"id":"prototype","name":"Prototype review","dueAt":"2027-04-01","done":false}]
```

## Connect records safely

### Funding applications and actual receipts

For `funding` records, use the `applications` JSON column for up to 50 submissions or rounds. Each application has a stable `id`, a `name`, an explicit `status` (`draft`, `submitted`, `awarded`, `rejected` or `withdrawn`), its `currency`, `requestedAmount`, `awardedAmount`, `submittedAt`, `decisionExpectedAt` and `decisionAt`. Leave unknown amounts blank/null. The opportunity's funding range is not evidence that your organisation applied for or received that amount.

Each application can also contain `reference`, `sourceUrl`, `notes`, up to 100 `scheduledDates`, and up to 100 `payments`. A payment is `{ "id": "payment-1", "amount": 25000, "receivedAt": "2027-03-15", "reference": "First instalment" }`; every receipt uses the application's currency. Named dates use the same `id`, `label`, `dueAt`, `category`, `notes` and `completed` structure described above. Keep reporting, contract and claim deadlines open after submission or an award. Use sourced, confirmed application decisions; correspondence never changes a decision automatically.

### Email rules and tags

All record kinds accept `mailAddresses` and `mailDomains` as lists separated with semicolons or pipes. Commas also work inside a properly quoted CSV cell. Use exact addresses, such as `contact@example.org`, and exact domains, such as `example.org` or `*@example.org`. Each list permits 30 distinct values. Subdomains need separate rules. Primary and secondary contact emails are included by default; `mailIncludeContactAddresses=false` opts out. `mailTrackingEnabled=false` pauses matching without deleting the stored rules.

The import contains matching rules only. Do not include passwords, mailbox tokens, account IDs or message content. Each user sees only their own connected Nextcloud Mail messages when opening the saved record. Use `tags=EXAMPLE GROUP;RESEARCH;PARTNER;CONTACT` to assign searchable labels. Imported tag capitalization does not change filtering behavior.

### Cross-record references

Give each row a short, unique `id`, such as `partner-a`, `product-a` or `proposal-a`. References can use these IDs even when the target row is later in the file. `relatedIds=partner-a;product-a` creates canonical connections; it does not imply a purchase commitment. Use a `relationship` row when you need an explicitly typed connection such as “Partner of”, “Works at” or “Funds”.

Links to existing records accept an accessible server ID or an exact unique name/email. Ambiguous names, references to excluded rows and invalid reference types are reported before import. Owners, assignment IDs, previous grants and Deck/Calendar bindings are not transferred. Select real users and destinations in Nextcloud after importing. Imported Nextcloud file IDs do not silently grant file access; use safe document URLs or connect a local file through the app.

## Review, save and export

The four steps are **Upload → Map columns → Review → Import**. The browser builds the proposed records, then Nextcloud validates their fields, references and access. Review shows source lines, generated locations, possible duplicates and errors. Download the mapped preview or rejected-row report when useful.

Import is **create-only**. Duplicates default to skip. The user can explicitly create a separate record or skip it; skipped rows can resolve links to one unambiguous existing record. Source IDs are remapped to new server identities and are not persistent upsert keys. An imported file does not overwrite previous records. Use normal record editing for changes.

The **JSON export** is the full-fidelity business-record transfer format. The existing CSV export uses contact-oriented columns and does not contain every roadmap field, phase or connection. The native Nextcloud export includes readable records of all kinds in those limited columns; the standalone review CSV includes only organisations, people and locations. Use the new per-kind templates for agent additions, and JSON for complete graph transfers. Neither is a replacement for a Nextcloud backup of files, accounts, settings and audit history.

Limits: **2 MiB**, **1,000 source rows**, **1,000 resulting records** including generated locations, **128 columns**, and **50,000 characters per CSV cell**. Split larger batches. Structured data also obeys its field limits and the server's 128 KiB per-record bound. Unknown account/grant metadata is ignored by default; this file format never grants extra access.

## Keeping templates current

Run `node scripts/generate-import-kit.mjs` after changing the field contract. The generator updates all starter/full CSVs, the linked example, dictionary, JSON contract and agent instructions from current declarations. The import-kit tests parse and plan every template, then pass the records through the same review record validation rules. Native preview remains authoritative in the installed Nextcloud instance.

## Funding partner requirements and stakeholder capabilities

Funding full templates include `partnerNeeds` and `partnerAssignments` JSON columns. Define stable role IDs and sourced capability/country/type requirements early. Assign existing organisation/person source IDs, preserve suggested/shortlisted/confirmed/declined status, and include match evidence, work plans, deliverables and optional budget/effort estimates. `taskIds` link canonical tasks for deadlines/owners and existing Deck/Calendar workflows. Import remaps record references while preserving nested need IDs. These estimates do not change funding applied/awarded/received totals.

Organisation and person full templates include expertiseTags, sectors, partnerRoles and operatingCountries lists, and services, facilities, fundingExperience, capacityNotes, collaborationInterests, partnershipConstraints, capabilityEvidence and capabilityVerifiedAt. Tags and expertise help suggestions; agents should assess all accessible evidence even without shared tags. Keep unknown claims blank and preserve contact restrictions.

Agents may prepare outreach drafts, but humans send all email. There is no mail-send operation in Workspace. See [Funding partners](FUNDING_PARTNERS.md) and the installed AGENTS.md for the complete workflow and limits.

## Document preparation states (contract 7)

Every record kind accepts a `documentChecklist` JSON array. Each requirement keeps
its stable ID, category, label, required flag, expected filename and notes.
`workflowState` is `untouched` (white/not started), `underway` (yellow/in progress),
`done` (green/done), or `blocked` (red/blocked). A missing state defaults to
`untouched`; an explicit invalid value is rejected. This is declared preparation
progress. It does not certify a file, review, human approval or submission.

Imports preserve the preparation state but clear file IDs and review evidence.
Reconnect actual accessible files and review their current versions after import.
Document roots, folder bindings and migration journals are not imported. See
[document workspaces](DOCUMENT_WORKSPACES.md) for Files and checklist behavior.
