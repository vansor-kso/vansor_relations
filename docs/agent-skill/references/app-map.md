# Whole-app mental model

Read at first use or when a task spans sections. Pages reuse canonical records; update the underlying facts once.

## Canonical destinations

| UI section | Canonical records and sources |
| --- | --- |
| Overview | Derived funding, product, stakeholder, task/date and live document summaries |
| Map | Funding coordinates; stakeholder sites; explicit linked product locations; common category/date filters |
| Stakeholders | organization, person, site, relationship, named view |
| Funding | funding records with applications, partner plans and preparation; initiative:funding assessments |
| Products & ideas | initiative:product, initiative:idea, initiative:theme; configured score rubric |
| Work | task, project, opportunity, agreement, document, interaction, relationship; derived deadlines/Gantt |
| Settings | User/workspace permissions, connection settings, Files roots, rubric, branding and reminders |
| Optional tools | Network health and feedback; no separate source of funding truth |

## Product-first workflow

For authorized work across the portfolio, follow **products → funding →
applications → stakeholders**. Each stage hands verified records and open
questions to the next; it does not automatically create data in the next section.

1. **Products: establish what the work should develop.** Read the relevant existing
   `initiative` records (`product`, `idea` or `theme`), their evidence, TRL, customer
   problem, commercial assumptions, current scoring rubric and next development
   step. Keep broad directions distinct from a product's individual features.
   Preserve unknown answers and recorded blockers. Hand off the actual initiative
   IDs, proposed outcome and evidence gaps. Use
   [Products and technologies](products-technologies.md).
2. **Funding: match those outcomes to real opportunities.** Search the existing
   funding records before researching current official sources. Establish the
   programme/call/round, applicant eligibility, relevant product IDs, requested
   work, costs, own contribution, partner requirements and actual dates. Link the
   matching initiative through supported record references. Keep speculative or
   unannounced opportunities at the appropriate research level; do not turn every
   match into an application. Check consortium feasibility against the existing
   stakeholder directory at this stage. Use
   [Funding discovery](funding-discovery.md) and
   [Funding records](funding-records.md).
3. **Applications: prepare an actual in-scope proposal.** When the authorized task
   includes drafting a proposal, create or reuse its stable `applications[]` entry
   under the existing funding record, initially `draft`. Prepare the current call
   templates, requirements matrix, proposal, budget and annexes in that record's
   permitted document workspace. Add sourced requested amounts and real internal
   dates/tasks, retaining the programme cutoff separately. Report unresolved facts,
   signatures and partner commitments. Hand off reviewable files and the open
   human submission action; never submit, send email, invent a receipt or mark an
   award. Use [Proposal writing](proposal-writing.md),
   [Finance and budgets](finance-budgets.md) and
   [Documents and evidence](documents-evidence.md).
4. **Stakeholders: complete the partner and responsibility plan.** Reuse verified,
   accessible organisation/person records to fill the application's `partnerNeeds`
   and `partnerAssignments`, with proposed roles, evidence, work, deliverables and
   linked tasks. Suggestions remain distinct from human-confirmed commitments.
   Create real stakeholder, site or relationship records only when the user's
   task explicitly authorizes that record work. If the user reserves stakeholder
   creation for themselves, leave proposed additions in a supporting file and use
   only existing IDs in saved links. Do not send outreach or add access. Use
   [Stakeholders and partners](stakeholders-partners.md).

Partner feasibility is checked early; the final stage reconciles the detailed
plan rather than delaying consortium work until the proposal is finished. Revisit
earlier stages if a call's rules or a capability gap changes the scope. Read current
records before revision-checked writes, retain nested IDs and file versions, and
finish with the linked initiative IDs, funding IDs, application IDs, existing
stakeholder IDs, tasks and exact document versions. This sequence is operating
guidance, not an unattended runner or permission to populate a live workspace.

## Overview

The simplified default Overview contains three portfolio summaries, Next actions and Upcoming dates. **More detail** opens financial totals, product recommendations, document preparation and other breakdowns. Collapsing those details changes presentation only.

| Display | Source an agent must maintain | Verification after writing |
| --- | --- | --- |
| Funding amounts and decisions | Funding `applications[]`: requested amount/currency, submission evidence/status, expected decision, confirmed award, payments | Re-read each changed application. Draft requests are not applied amounts; awards are not receipts; currencies stay separate. Historical financial records can remain in totals even when active-work views exclude them. |
| Products and ideas | Initiative type/stage, actual rubric answers, owner, next step and dates | Recompute with current workspace product rubric. Top three uses assessed, active, unblocked **products**; ideas, themes and incomplete/blocked items have their own queues. |
| Stakeholder summary and follow-ups | Organisations/people, ownership, verification, actual interactions, next review and linked open tasks | Verify the contact and its links. A research note is not a completed meeting or a reply. |
| Next actions and upcoming dates | Open tasks, real dates, completion flags and the linked source records | Check under the same search / My work filters and user permissions as the viewer. Do not edit an Overview count or invent a date to improve it. |
| Document progress | Live Files inventory plus each record's checklist and current file-version reviews | Re-read the document manifest. A filename, old review or unavailable listing does not prove readiness. |

Refresh records after a successful mutation. Changes made by another client appear on a subsequent load/refresh; no claim of instantaneous cross-client push is implied. The visible app caps its loaded records at 10,000 and shows a notice; an agent must paginate the API and report incomplete scope.

## Main Map

People and organisations do not store their own coordinates: create one or more `site` records with **exactly one** of `organizationId` or `personId`. A site can contain `address`, `postalCode`, `city`, `state`, `country`, `region`, `timezone`, `latitude`, `longitude`, `locationType`, `precision`, `verifiedAt`, `accessNotes`, and `visitingHours`. Supply both coordinates or neither. Latitude is −90–90, longitude −180–180. Precision is `exact`, `city`, `region` or `unknown`. A city centre is a city-level estimate, not the stakeholder's street address. Cite the source in a linked document, interaction or configured source field; `site.sourceUrl` is not a supported field.

Funding instead uses its own `latitude`, `longitude`, `city`, `country`, `fundingCountry`, `locationBasis`, `precision`, `locationSourceUrl`, `locationNotes`. `locationBasis` is `unknown`, `administrator`, `eligibility`, `delivery` or `representative`. A funder's office is not proof of where applicants qualify. Unlocated records remain accessible in the list; do not generate arbitrary coordinates.

Use the main Map's independent **Stakeholders**, **Funding** and **Products** layers, then the common date/year/custom-period filters. Funding has no separate geographic-map tab. Stakeholder deadline filters use their own dates and permitted linked work; therefore link tasks and proposals using real IDs. Layer choices, pan, zoom and map bounds are views, not mutations of the records.

`mapIcon` on organisations, people or sites accepts: `defence`, `dual-use`, `customer`, `satellite`, `data`, `climate`, `radar`, `navigation`, `maritime`, `aviation`, `research`, `university`, `government`, `investor`, `supplier`, `partner`, `manufacturing`, `software`, `hardware`, `energy`. `mapColor` accepts `red`, `green`, `yellow`, `black`, `white`, `blue`, `purple`, `orange`. These are fixed marker IDs, not arbitrary SVG markup. A company's uploaded branding logo is a different setting.

## End-to-end consistency

A complete proposal task can touch funding (call/round), stakeholders (actual partner IDs), products (technology and commercial evidence), project/tasks (responsibility and schedule), Files (versioned artifacts), Calendar (named dates) and Deck (work cards). Link those records; do not maintain independent duplicates for every tab.

There is no standalone technology, proposal, risk or budget database. The structured core fields belong in records; detailed engineering, budget, risk and requirements tables belong in linked files. Mail returns record-checked query plans that an authorized client executes through Mail's public API; message matches stay private and are not an approval engine. Deck/Calendar are connected native apps with their own permissions and explicit synchronization state.

Re-read affected sources after writing, then verify the relevant filtered views. Report any inaccessible scope, unlocated items, undated obligations or unassessed score criteria instead of manufacturing completeness. A nice chart or green document count does not establish an eligible, accurate, approved proposal.

Products are plotted only through accessible, explicit links to sites or
stakeholders, including saved backlinks and relationship endpoints. A linked
location does not establish that the product is installed there. Shared tags,
funding records and projects do not infer coordinates. Unlocated products remain
in the results list. Existing saved two-layer views retain their original
selection; enable Products explicitly.
