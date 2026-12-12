# Funding, Gantt and Priorities

Native Nextcloud Workspace guide · 0.1.8 candidate · 12 December 2026

Workspace keeps organisations, people, funding routes and the work they support in one permission-aware workspace. **Funding and Opportunities** contains **Overview**, **Opportunities**, **Applications**, **Gantt** and **Priorities**. Geographic exploration belongs to the main **Map**, whose independent layers can independently show Funding, Stakeholders and Products. Products and ideas have their own portfolio and scoring settings.

This document describes the current workflow and release boundaries. The interactive app runs inside Nextcloud; current page flows are in the [UX guide](UX_SIMPLIFICATION.md).

## Start with the decision

| Question | View | Useful action |
| --- | --- | --- |
| What have we applied for, received or still need to do? | Funding Overview / Applications | Distinguish preparation, submissions, decisions, payments and later obligations. |
| Where are the relevant funding organisations or regions? | Main Map, Funding layer | Filter the register, open a record and inspect its geography and eligibility. |
| What is approaching, and when would we do the work? | Gantt | Compare application phases with planned work, projects and follow-ups. |
| Which funding application deserves attention? | Funding Priorities | Answer five questions, inspect the calculation and record the next action. Products and ideas are compared on their own page. |

Create a funding record once. Its amounts, dates, source evidence, documents and connections remain attached to that record across the views. A priority assessment is a separate linked initiative so the team can revise its decision without rewriting the funder's programme information.

## Full opportunity page

Opening an opportunity outside Map shows its full page: funding information, requested/awarded/received money, application rounds, partner requirements, per-opportunity Gantt, document workspace and related mail. Map keeps its sidebar and offers **Open full page**. Use **Edit dates** to open Dates & milestones; primary timing and detailed phases are together. Expand or collapse all phases, preserve uncertain date wording, and keep precise cutoff times with their declared time zone.

## Overview and application history

The funding Overview brings preparation, pending answers, awards and next obligations together. **Applications** tracks separate proposal rounds within each funding record. Draft, submitted, awarded, rejected and withdrawn states remain distinct. Record a submission only after it happened; an award requires human confirmation, and payments represent actual money received. Keep requested, awarded, received, rejected/withdrawn and outstanding amounts distinct and grouped by currency. Archived programmes can retain financial history.

Submission and award do not finish the work. Application-specific dates, reports, payment claims, deliverables and linked tasks remain available after those decisions. Funding document workspaces provide supporting/background/proposal folders and version-aware checklists; several rounds share the opportunity's folder, so use round-specific names and requirements. See [funding applications](FUNDING_APPLICATIONS.md) and [document workspaces](document-workspaces-api.md).

## Map: location with meaning

Open the main **Map** and select its **Funding** layer. Drag to pan, use the zoom controls, and choose **Fit results** to frame the matching records. Nearby markers form selectable groups; opportunities sharing an office remain individually accessible in the result list. Records without coordinates stay in that list. Funding has no separate map tab.

Use the common country, category and date/year/custom-period filters, with further relevant options under **Filter map**. Detailed programme scope, instrument, certainty, stage and eligibility filters are also available in Funding's Opportunities view. Search matches saved record details. Select a result or marker to open its details, source links, phases and connected work.

### Product locations

The Products category uses locations from explicitly linked sites or stakeholders, including saved direct links, backlinks and relationship endpoints. A product marker represents a linked location; it does not assert that the product itself is installed there. Tags, matching names and unrelated funding do not supply coordinates. Unlocated products remain in Browse records. Product stage and the saved product schedule can narrow this layer independently of funding stage.

### A point does not establish eligibility

| Location basis | Meaning |
| --- | --- |
| Funding organisation location | The administrator or funding organisation is located here. |
| Eligible area | The saved location represents an explicitly described eligible area. |
| Project delivery location | The activity or project would take place here. |
| Country / region reference point | A representative position helps browse a geographical scope. It is not an office address. |
| Location meaning to confirm | The coordinates need further explanation or verification. |

`country` describes the plotted reference. `fundingCountry` and `eligibilityArea` preserve the programme's scope. A regional fund may be administered elsewhere; a programme with an office in one city may accept applications from several countries. Keep establishment, partner and access requirements in the eligibility details.

Precision is recorded separately as exact, city, region or unknown. City and regional points are browsing aids. Location notes and source links explain their derivation. The bundled Natural Earth map works without an external tile or geocoding service; this release does not automatically geocode new addresses. [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/)

### Keep the money's basis

The main amount range represents the amount recorded for the applicant or organisation. A programme's overall or reference budget belongs in its separate reference fields. Preserve the original amount text and basis when a source describes a loan, equity investment, contract, tax benefit, service, prize or non-cash support.

Unknown amounts remain unknown. Currency codes stay attached to amounts; the app does not combine currencies or infer an exchange rate. A large consortium budget is not automatically treated as income to the organisation. Funding rate and own contribution are separate fields.

## Gantt: saved dates and work periods

Open **Funding → Gantt** to see application phases, planned work and connected dated records. Choose **Months**, **Weeks** or **Days**, select a year and filter confirmed dates or planning estimates. The initial year is the one containing the most dated entries.

| Chart element | Interpretation |
| --- | --- |
| Solid diamond | A saved confirmed date. |
| Outlined diamond | A provisional or planned single date. |
| Planned-work bar | An explicit saved start and end date. |
| Dashed month-window bar | An estimated whole-month window; its drawn edges are not application deadlines. |
| Awaiting an exact date | Rolling programmes, portals and other records with no usable exact date. |

Select a chart row to open its record. Edit dates in the validated record form. The chart is read-only: dragging a bar does not silently change a deadline. An accessible schedule list provides the same dated entries, including cutoff times and timezones.

**Include connected work** follows canonical work-to-work links to projects, tasks, agreements, documents, opportunities and initiatives. **Include all workspace work** expands the schedule to accessible work records throughout the workspace. A shared organisation alone does not pull all its unrelated work into a funding schedule. Connections provide context; they are not inferred scheduling dependencies or a critical-path calculation.

Rendering is bounded to one selected year and 100 dated rows per page. Crossing-year bars are clipped for display without changing their saved dates. Undated entries remain visible in their own expandable list.

### Reuse from Nextcloud Deck

Nextcloud documents a Gantt view in Deck. Relations bundles **Frappe Gantt 1.2.2**, the same chart library used by Deck, and presents the funding record model through it. The library is MIT licensed; its attribution is included in the bundled dependency notices. Relations does not embed or copy Deck's complete board interface. The optional card connection opens actual Deck records. [Nextcloud announcement](https://nextcloud.com/blog/nextcloud-deck-kanban-board-gantt-chart-app-for-teams/) · [Deck dependency declaration](https://github.com/nextcloud/deck/blob/main/package.json) · [Frappe Gantt source](https://github.com/frappe/gantt) · [Integration details](GANTT_INTEGRATION.md)

## Priorities: five questions and a visible calculation

Open **Funding → Priorities**, then **Assess funding**, or choose **Assess application** on a funding record. This comparison contains funding assessments only. The guided flow covers the item, value and effort, access and strategic direction, then a review of the calculation. Products, ideas and themes use the separate [Products & ideas](PRODUCT_ROADMAP.md) workflow and its customisable rubric.

| Question | What the answer captures | Default weight |
| --- | --- | ---: |
| How valuable would this be for us? | Value to the organisation; money is optional supporting detail. | 25% |
| How easy is it for us to do? | Delivery feasibility and effort. | 15% |
| Can we apply, with the right partners? | Funding eligibility, access and partner readiness. | 20% |
| Is this directly in our pathway? | Strategic fit. | 30% |
| How sure are we about these answers? | Strength of the evidence behind the assessment. | 10% |

Each answer uses labelled choices from 0 to 5 or **We don't know yet**. Record an optional monetary estimate, its currency and basis, estimated person-days, supporting evidence, a due/review date and a next action. A linked customer, funding record or project keeps the supporting context accessible.

The score is calculated from the saved ratings:

```text
Points for one criterion = rating / 5 × criterion weight
Total score             = sum of criterion points, rounded to a whole point
```

For illustration, ratings of 4 for value, 3 for ease, 2 for customer/access evidence, 5 for fit and 3 for confidence produce **73/100** with the default weights. This is a team decision rubric, not a financial return forecast or a funding success probability.

Unknown answers with a positive weight produce a range. With the customer/access answer unknown in that example, the result is **65–85**, not a fabricated complete score. The lower bound uses the known contributions; the upper bound adds the unassessed weight. A disabled criterion with weight zero cannot change the score.

Choose **How scores work** to inspect the funding rubric. Under **Adjust funding scoring weights**, workspace managers can edit the five whole-number percentages, which must total 100. Funding assessments then use those updated weights. Raw ratings are retained, and the derived score is recalculated rather than stored as an independent fact. Product scoring remains separate: if products still inherit the legacy weights, the server captures their previous configuration before a funding-weight change so their rankings are preserved.

Saved assessments appear automatically in the overview. The numbered shortlist includes active, completed assessments without known blockers. Incomplete assessments, parked/completed work and blocked items remain visible. Explicit infeasibility, no strategic fit, ineligible linked funding or no established funding access are shown as blockers; a high total does not remove them. Source-register relevance/access ratings remain source evidence until the team performs its own assessment.

## Connect documents, Calendar and Deck

### Files and other records

Use the record's actions to add a follow-up or document, or connect existing organisations, people, projects and other work. **Documents & checklist** opens the record's configured document workspace; the first valid upload, copy or explicit information save creates its folder and three categories. Existing files can also be linked through the native picker. Access to a Relations document does not grant access to the underlying Nextcloud file; both permissions apply. Uploads are limited to 25 MiB, subject to a smaller server limit. [Files integration guide](INTEGRATIONS.md#files-choose-upload-and-link)

### Calendar

Select a writable calendar in Relations settings and enable deadline creation. The destination belongs to the current user and workspace. Confirmed funding phases with exact dates produce events; provisional, planned, rolling, awaiting and portal entries do not become official application events. Explicit funding reviews, application obligations, initiative dates and additional named dates can also appear, with separate stable identities.

A confirmed cutoff with a time and timezone preserves its exact instant. Date-only entries remain all-day events. Literal source timezone information is preserved instead of silently assuming a different seasonal offset. Conditional phases are labelled as conditional, with their full conditions retained in Relations.

Phase IDs keep the same event identity when phases are reordered or dates change. Supported one-sided Calendar changes update the corresponding source date; simultaneous source and Calendar edits require a directional decision. Updates use CalDAV ETags. Restricted records use generic generated titles. Generated reminders contain minimal metadata and a source link, without copying private notes or adding invitation recipients.

Synchronization runs while Relations is open and visible, after relevant saved changes, return to the app and periodic checks. Existing events can be explicitly imported as connected tasks, retaining their documented identity, duration and timezone. There is no unattended integration job; a headless client must implement the installed protocol rather than acknowledge unperformed writes. [Integration behaviour](INTEGRATIONS.md#when-synchronization-runs) · [Agent contract](../AGENTS.md)

### Deck

Funding and other business records connect to Deck through linked follow-up tasks. Open a task's **Connections**, choose a board/list and create or link a card. Task title, description, dates, completion, labels and permitted user assignments can move in both directions. Importing an existing card is explicit and reuses an existing accessible linked task where possible; it does not duplicate the whole funding profile in Deck.

The optional automatic-link setting creates cards only for eligible tasks owned by the current user in the configured destination; restricted tasks are excluded. It is not whole-board mirroring. Deck's own permissions apply, and conflicts/partial writes remain visible. Synchronizing a task does not replace programme amounts, application rounds or source phases, and record links are not scheduling dependencies. [Deck API](https://deck.readthedocs.io/en/latest/API/) · [Current integration behaviour](INTEGRATIONS.md#deck-connected-tasks-in-both-directions)

## Import and preserve the source

The interface accepts **CSV, TSV and JSON**. Choose the record kind, map columns, inspect row errors and duplicate candidates, and review the native preview before committing. Import creates new records; it does not overwrite existing records. Use the installed full template for structured phase, application and named-date columns, and preserve source identity where available. The smaller directory CSV export is not a full business-data backup; use JSON for full record interchange and normal Nextcloud backups for actual files and service state. [Import guide](CSV_IMPORT.md) · [Agent templates](AGENT_IMPORT.md)

The uploaded Excel register used for review testing was extracted and converted before calling these APIs. **General XLSX upload is not implemented in the import dialog.** That conversion is separate from the CSV/TSV/JSON feature.

Retain the source file, sheet, row and external reference; original amount/date wording; the date of the source check; phase-specific source links; and location evidence. Unknown values stay blank or explicitly unknown. Source summaries and derived overview sheets should not create duplicate programme records.

Each native import batch is atomic and bounded to 1,000 records and a 2 MiB request body. Larger registers need multiple reviewed batches. Cross-record source IDs are remapped within a batch. JSON exports contain readable business records; they do not replace a full Nextcloud backup of files, users, configuration and audit history.

## Model and API

Funding and initiatives use the existing record API under `/index.php/apps/vansor_relations/api/v1`. Nextcloud session authentication, CSRF, workspace membership, record visibility and revision conflict checks apply to both kinds. No separate funding database or alternate authentication is introduced.

| Area | Canonical fields |
| --- | --- |
| Funding identity | `kind: funding`, `name`, optional `organizationId`, `relatedIds`, `level`, `fundingType`, `stage` |
| Money | `amountMin`, `amountMax`, `currency`, `amountBasis`, `amountBasisText`, `amountText`, `referenceMin`, `referenceMax`, `amountProjectBudget`, `fundingRate`, `ownContribution` |
| Geography and access | `latitude`, `longitude`, `city`, `country`, `fundingCountry`, `locationBasis`, `precision`, `locationNotes`, `locationSourceUrl`, `eligibilityArea`, `eligibilityStatus`, requirements and partner notes |
| Timing | `startAt`, `endAt`, `deadlineAt`, `deadlineStatus`, `deadlineText`, `deadlines`, `windowStartMonth`, `windowEndMonth`, `nextReviewAt`, `scheduledDates` |
| Application history | `applications`: stable round identities, requested amount/currency, submitted state/evidence, decisions, awards, actual payments and later dates; see the application contract for nested fields. |
| Provenance | `sourceFile`, `sourceSheet`, `sourceRow`, `sourceReference`, `sourceUrl`, `sourceCheckedAt`, `sourceDetails`, `sourceData`, source ratings and uncertainty notes |
| Initiative | `kind: initiative`, `initiativeType`, `relatedId`, optional `relatedIds`, `stage`, five rating fields, `valueAmount`, `currency`, `valueBasis`, `effortDays`, dates and evidence/decision notes |
| Funding scoring | Workspace setting `priorityWeights`: `valueScore`, `easeScore`, `demandScore`, `fitScore`, `confidenceScore`. Products use their independent `productPriorityRubric` configuration. |

Illustrative phase structure:

```json
{
  "id": "full-application",
  "name": "Full application",
  "dueAt": "2027-06-10",
  "dateStatus": "confirmed",
  "dateText": "Original source wording",
  "time": "17:00",
  "timezone": "Europe/Stockholm",
  "condition": "Only if invited after the first phase",
  "sourceUrl": "https://example.invalid/programme",
  "sourceReference": "External phase reference",
  "done": false
}
```

A nonempty `deadlines` array is authoritative. The scalar `deadlineAt`/`deadlineStatus` pair is the simple-call fallback; a phase-only record does not need a duplicate scalar date. Supported certainty values are `confirmed`, `provisional`, `planned`, `window`, `rolling`, `awaiting`, `portal` and `unknown`. Canonical cutoff times require both a valid clock time and timezone; unresolvable source wording belongs in `dateText`.

Limits include 200 phases per funding record, 128 KiB of record details, 80 scalar custom fields and 100 `relatedIds`. Ratings are nullable integers from 0 to 5. Coordinates must be supplied as a pair. Numeric ranges cannot run backwards. Months use `YYYY-MM`; exact new funding dates use `YYYY-MM-DD`.

| Endpoint | Purpose |
| --- | --- |
| `GET /records?kind=funding` or `kind=initiative` | Read accessible records with pagination. |
| `POST /records` | Create a canonical record. |
| `PUT /records/{id}` | Save a complete edited record with its current revision. |
| `POST /import/preview`, `POST /import/commit` | Validate, then create a bounded batch with explicit confirmation. |
| `PUT /settings` | Managers update the shared `priorityWeights`. |
| `/integrations/records/{id}/calendar/*` | Exchange/reconcile remote events, then plan and acknowledge actual conditional CalDAV operations. |
| `/integrations/records/{id}/deck/*` | Plan/connect a card and exchange/preview/commit supported changes. Use the installed contract's exact tokens and request shapes. |

See the [shared scalar schema](../shared/detail-schema.json), [funding validation](../nextcloud/vansor_relations/lib/Domain/FundingFields.php), [deadline conversion](../nextcloud/vansor_relations/lib/Domain/DeadlineEvents.php), [priority calculation](../web/lib/funding/priorities.js) and [full API contract](API_CONTRACT.md).

## Verification and release plan

Verify funding and connector behavior on a disposable Nextcloud instance before release. Cover both-direction task/card changes, multiple funding Calendar dates, imports, conflicts, reconnect identity and automatic Deck eligibility. Record the exact source revision and runtime in the release evidence; local service checks do not replace authenticated HTTP acceptance of authorization, CSRF or conditional request headers.

The chart's data adapter also has focused tests for date uncertainty, related-work scope, month windows, safe labels and rendering bounds. Final browser acceptance is recorded separately in [VERIFICATION.md](VERIFICATION.md); backend checks alone do not establish browser or Docker acceptance.

| Workstream | Current boundary | Release follow-through |
| --- | --- | --- |
| Record model and import | Implemented and exercised through native APIs. | Preserve source reconciliation and migration tests. |
| Map, Gantt and guided priorities | Implemented in the Nextcloud interface. | Record visual, keyboard and interaction acceptance on the final build. |
| Calendar and Deck | Native services/persistence exercised; browser/client checks and synchronization limits are recorded separately. | Recheck optional-app absence, real HTTP exchanges and supported version combinations. |
| Distribution | Development package; publication is a separate step. | Complete signing, install/upgrade acceptance and the official App Store release process. |

Potential later work includes a general XLSX importer, unattended synchronization and scheduling dependencies. These are future extensions, not capabilities implied by the present views. Supported mapped Deck/Calendar changes already work in both directions under the documented connection and conflict policies. [Release process](RELEASE.md) · [Gantt integration notes](GANTT_INTEGRATION.md)

## References

- [Nextcloud: Deck kanban and Gantt overview](https://nextcloud.com/blog/nextcloud-deck-kanban-board-gantt-chart-app-for-teams/)
- [Nextcloud Deck source repository](https://github.com/nextcloud/deck)
- [Deck dependency declaration](https://github.com/nextcloud/deck/blob/main/package.json)
- [Frappe Gantt source](https://github.com/frappe/gantt) and [MIT licence](https://github.com/frappe/gantt/blob/master/license.txt)
- [Deck REST API](https://deck.readthedocs.io/en/latest/API/)
- [RFC 5545, event date and duration semantics](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1)
- [Natural Earth data terms](https://www.naturalearthdata.com/about/terms-of-use/)
