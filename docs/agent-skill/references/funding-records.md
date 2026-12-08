# Funding record and lifecycle contract

Read for opportunity/application data, all dates and financial status. Use the separate funding-discovery, proposal-writing and finance-budgets playbooks for the work itself.

## Fields and financial meaning

One `kind: funding` record is an opportunity or programme. Its `data.applications` array holds individual proposals/rounds. Retain stable nested IDs through edits and reordering; a new round gets a new ID. Document workspaces belong to the funding record, not automatically to each application round.

| Meaning | Existing fields |
| --- | --- |
| Programme and instrument | `name`; `data.level`, `programmeType`, `fundingType`, `organizationId` |
| Eligibility and requirements | `eligibilityStatus`, `eligibilityArea`, `eligibilityNotes`, `localEstablishment`, `partnerRequirements`, `requirements`, `accessRoute` |
| Advertised opportunity amounts | `amountMin`, `amountMax`, `currency`, `amountBasis`, `amountBasisText`, `amountText`, `amountProjectBudget`, `fundingRate`, `ownContribution`, `referenceMin`, `referenceMax` |
| Evidence | `sourceUrl`, `sourceReference`, `sourceCheckedAt`, `sourceNotes`, `sourceDetails`, `sourceUncertainty`, plus separate linked source documents |
| Geography | `latitude`, `longitude`, `city`, `country`, `fundingCountry`, `locationBasis`, `precision`, `locationSourceUrl`, `locationNotes` |
| Preparation stage | `data.stage`: `researching`, `eligible`, `preparing`, `submitted`, `awarded`, `rejected`, `withdrawn`, `closed` |
| Programme phases | `data.deadlines[]`: `id`, `name`, `dueAt`, `dateStatus`, `dateText`, `time`, `timezone`, `condition`, `sourceUrl`, `sourceReference`, `done` |
| A proposal/round | `data.applications[]`: `id`, `name`, `status`, `reference`, `currency`, `requestedAmount`, `submittedAt`, `decisionExpectedAt`, `decisionAt`, `awardedAmount`, `notes`, `sourceUrl`, `scheduledDates`, `payments` |
| Actual receipts | Within an application: `payments[]` with `id`, `amount`, `receivedAt`, `reference`, `notes` |
| Connections and material | `data.relatedIds`, `documentChecklist`, related task/document/project/relationship records |
| Partner requirements | `data.partnerNeeds[]`, retaining the existing narrative `partnerRequirements`; each need has a stable ID, role/title, required count, capability tags, organisation types, countries and official source |
| Partner choices and work | `data.partnerAssignments[]`: canonical stakeholder and need IDs, suggested/shortlisted/confirmed/declined status, reasons/evidence, responsibilities/deliverables, effort/budget assumptions and linked canonical task IDs |
| Email matching | `mailAddresses`, `mailDomains`, `mailTrackingEnabled`, `mailIncludeContactAddresses` |

These are fields under `data` unless stated otherwise. The detailed contract supplies types and allowed values. Unknown money is `null`/omitted, not zero. Each application uses its own uppercase currency; its receipts use that currency. Record the amount **we request** in `requestedAmount`, not the fund's total budget or advertised ceiling. Advertised grant, loan, equity, project-budget and other amount bases are not interchangeable. Do not add mixed currencies or unlike periods without a separately evidenced calculation.

Application `status` is `draft`, `submitted`, `awarded`, `rejected` or `withdrawn`. A draft is not counted as applied. Only record `submittedAt`/submitted status after human submission evidence. A human confirms an award decision; email matching must never set an award automatically. An award is not money received: create payment entries only from actual receipt evidence. A partial payment leaves the balance outstanding. Preserve historical applications and financial data when a programme closes.

## Establish the opportunity and round

Read the current official call, eligibility rules, instructions, templates, FAQs and amendments. Record URLs, retrieval/check date, call/round identifier, document version and relevant page/section references. Resolve contradictory dates and identify whether a location represents an administrator, eligibility region or delivery location. A map marker does not establish the applicant’s eligibility.

Compare the call with the **actual supplied organisation and product facts**: legal applicant, registration country, company size, relevant product, maturity, customer/partner evidence, eligible costs, consortium, co-financing, support ceilings and prior support where the call requires it. Record unknowns and evidence requests. Do not invent company facts, customer commitments, TRL or eligibility. Retain a human decision task when eligibility or strategic fit remains unresolved.

Create or reuse the correct funding record; search by official identifier/source URL before creating. Create a draft application round with a stable ID, requested amount/currency when known and expected-decision information. Link the relevant products, projects, organisations and people by their real record IDs.

## Dates, obligations and reminders

Record programme phases in `deadlines`: opening, outline/EOI, invitation/full proposal, interview, resubmission or another official stage when applicable. Retain `condition` for conditional steps. Allowed certainty values are `confirmed`, `provisional`, `rolling`, `unknown`, `planned`, `window`, `awaiting`, `portal`. Unknown/rolling/awaiting/portal entries have no fabricated `dueAt`; keep the source wording in `dateText`.

Use `applications[].scheduledDates` for the named round's internal review, partner input, signature, submission preparation, follow-up, reporting, deliverables and payment-related obligations. Each entry is `{id,label,dueAt,category,notes,completed}`. Categories are `meeting`, `proposal`, `follow-up`, `decision`, `delivery`, `review`, `other`. Keep the expected decision in `decisionExpectedAt`; do not duplicate it as another date unless it is a distinct action.

Use an ISO date for all-day obligations. Precise scheduled dates require an explicit offset or `Z`; programme cutoff `time` requires its IANA `timezone`. Keep the source timezone and distinguish internal deadlines from the official cutoff. An award or submission does not complete reporting, agreement or payment work. Complete each obligation separately. Review changed rules and deadlines again before handoff.

Funding's **Deadline reminders** uses the shared `fundingReminders` setting, default `{enabled:true,daysBefore:7}`. A manager can change the lead time to an integer from 1 to 365 days or disable the managed reminder. Read the saved setting; do not silently override team policy. Generated Calendar events for actual funding dates receive a `DISPLAY` reminder, never an `EMAIL` action. Unknown/provisional programme dates do not become exact events just to create a reminder. Completed dates have no managed reminder. Calendar must be connected and synchronization must succeed before the alarm exists there; future delivery is handled by the Calendar client/server, not an always-running Relations agent. Read `connectors.md` for update and preservation semantics.

## After submission and decision

With submission evidence, record `submittedAt`, `reference`, `sourceUrl` and `status: submitted`; retain the receipt and exact submitted document versions. Do not replace them with a later draft. Keep clarification, interview, agreement, reporting, delivery, claim and payment dates active.

Record human-confirmed decisions with `decisionAt`, `awardedAmount` and status. Rejection, withdrawal or an award does not erase the proposal, evidence or financial history. Record actual receipts in `payments`, including partial payments. Update connected tasks and add next obligations. Review status and sources when a deadline or decision changes.

## Reconcile a funding portfolio

Group reports by currency and explicit time period. Count submitted applications separately from draft opportunities. Report requested, awarded, actually received and remaining awarded balance as distinct measures; awaiting decision requires a submitted application without a human-confirmed decision. Rejected/withdrawn requests are history, not receivables. Do not sum a programme ceiling, estimated partner costs, product TAM and grants requested as one amount.

If the human confirms an award, preserve the original requested amount and submission date, record the evidenced awarded amount/decision date, then create the actual agreement, reporting, claim and payment obligations. An expected payment date is not a payment entry. Preserve source evidence and the exact submitted package across later edits.
