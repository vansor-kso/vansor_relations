# Funding economics, proposal budgets and financial history

Use this playbook for justified budgets, financing scenarios, application amounts and post-award tracking. It supplies calculation controls, not accounting, legal or tax certification. The actual call, agreement and verified company records determine the applicable rules.

## Contents

- [Keep the financial meanings separate](#keep-the-financial-meanings-separate)
- [Establish the applicable rules](#establish-the-applicable-rules)
- [Build a traceable budget](#build-a-traceable-budget)
- [Calculate and reconcile](#calculate-and-reconcile)
- [Cash flow and scenarios](#cash-flow-and-scenarios)
- [Maintain the application ledger](#maintain-the-application-ledger)
- [Reports, change control and review](#reports-change-control-and-review)
- [Sources](#sources)

## Keep the financial meanings separate

Read the current funding/application record, selected round, work plan, partner assignments, source rules and underlying financial evidence. Retrieve current record revisions before changing any values.

| Meaning | App representation | Control |
| --- | --- | --- |
| Advertised programme or opportunity amount | Funding `amountMin`, `amountMax`, `amountBasis` and explanatory amount fields | Record the source and what the amount describes |
| Applicant's proposed request | Application `requestedAmount` and `currency` | Derive from the justified request, not the programme's total envelope |
| Estimated partner cost/effort | `partnerAssignments.budgetAmount`, `currency`, `effortDays` | Planning estimates; do not sum them as received grants |
| Award decision | Application `awardedAmount`, `decisionAt`, awarded status | Human confirms the decision and evidence |
| Cash actually received | Application `payments[]` with amount, receipt date and reference | Requires actual receipt evidence; an award letter is insufficient |
| Delivery/project budget | Project `budget`, currency and linked budget file | Distinguish scope and baseline from the application's grant request |
| Product revenue potential | Initiative value/TAM/revenue fields with their basis/horizon | Forecast or market estimate, not grant income or booked revenue |
| Commercial sale pipeline | Commercial opportunity amount, stage and probability | Separate from grant applications and cash receipts |

Unknown money is `null` or omitted, not zero. Zero is a known value. Every amount has a currency, period and basis; do not total mixed currencies or compare monthly sales with a multi-year grant without explicit conversion.

Opportunity maximum, proposed request, award and payment are different stages. A partial award and partial receipt leave different balances. Do not silently clamp a discrepancy to zero; explain repayments, revisions, different scopes or missing evidence.

## Establish the applicable rules

Build a budget-rule sheet citing the actual call/agreement version and section for each material rule. Check which of the following apply before using them:

- Eligible applicant/partner roles and whose costs can be included.
- Eligible activities and cost-incurrence periods.
- Actual-cost, unit-cost, lump-sum, flat-rate or another specified funding model.
- Cost categories, contribution rates, ceilings, minimum project size and co-financing.
- Personnel calculation method and permitted evidence.
- Equipment purchase/depreciation, usage allocation and ownership conditions.
- Subcontracting, procurement, affiliated entities and contributions from third parties.
- Travel, services, consumables, cloud/data licences and other direct costs.
- Indirect-cost base/exclusions and rate, if applicable.
- Recoverable/nonrecoverable tax or VAT treatment where relevant.
- Currency conversion, rounding and reporting rules.
- Treatment of revenue, other support, cumulation, double funding and any relevant aid limits.
- Payment timing/conditions, retention, guarantees and possible recovery obligations.

No percentage, personnel rate, exchange rate, VAT treatment or payment schedule is universal. Record unknown rules as blockers for the affected calculation. A generic financial guide does not override the signed agreement or a specific call.

For relevant EU programmes, use the current Annotated Grant Agreement as explanatory guidance alongside the binding instrument. The retrieved edition was version 3.0 dated 2026-11-01; verify again at execution time. Its annotations span different programmes and options, so select only those that apply. [S1]

For other international, national and regional instruments, obtain their own current instructions. Do not transplant EU cost rules, reporting periods or overhead assumptions.

## Build a traceable budget

Start with work packages, responsibilities, schedule and actual resource needs. Use [budget-lines.csv](../assets/budget-lines.csv) as a neutral staging table, then produce a formula-based workbook and required official forms. The CSV is a supporting file, not a Relations import template.

Each line needs a stable identifier, round, partner, work package, cost category, description, quantity/unit, rate, currency, period, calculation basis, source and assumption status. Where a field is genuinely unknown, leave it empty in CSV and explicit in the review report.

Remove the supplied `EXAMPLE-REMOVE` row before using real data. Write UTF-8 CSV with quoted commas/newlines, decimal numbers without currency symbols or thousands separators, and three-letter currencies. `quantity_rate` means `quantity × unit_cost = line_total`; other cost methods need a documented basis. `contribution_rate` is an explicit decimal fraction from 0 to 1, never an assumed percentage. `co_financing` records a documented source/amount, not a universal residual formula. The app's `data.fundingRate` field uses a percentage from 0 to 100, while this supporting CSV uses a fraction: an evidenced 50% is `fundingRate: 50` and `contribution_rate: 0.5`. Convert units explicitly; do not copy the same number between those fields. Empty values mean unknown, and the absence of `rule_source` or `evidence_reference` is a review gap.

1. Decompose work into resource needs: effort, facilities, equipment, services, travel, data and other justified inputs.
2. Obtain verified payroll/rate evidence, quotes or documented estimates through authorized access. State which inputs are estimates and their date/uncertainty.
3. Allocate costs once to the responsible partner and work package. Check for overlap with other projects, grants or already funded work.
4. Separate the economic cost of the project from the subset eligible under the programme and from the requested contribution.
5. Apply the actual cost method and ceilings. Keep calculations transparent rather than placing an unexplained final number in each line.
6. Map line categories and totals into the required official budget form without changing its meaning.
7. Tie partner estimates back to role/effort plans; do not infer commitment from a completed cost table.

For personnel, verify the programme's actual unit (hours, days, person-months or another basis). Record conversion assumptions explicitly and avoid treating those units as interchangeable. Include realistic availability and avoid allocating one person's same time twice.

For equipment, distinguish acquisition cost, usage, depreciation and eligible portion. For software/cloud/data, explain consumption, service period, licences and the basis of the estimate. For subcontracting, identify the deliverable and apply the actual procurement/conflict rules.

Keep contingency and internal reserves visible in planning. Include them in a submitted budget only if the applicable rules permit that treatment. A risk reserve is not automatically an eligible cost category.

Do not expose personal salaries or confidential partner terms in a wider folder merely to simplify a shared budget. Use authorized summaries and access-controlled supporting evidence.

## Calculate and reconcile

Use decimal arithmetic for money and the precision required by the programme; retain unrounded calculation inputs where needed and document the presentation rounding policy. Recalculate the workbook rather than relying on stale displayed totals.

Simple relationships below are controls, not substitutes for the programme's calculation model:

- For a quantity/rate line, economic cost = quantity × applicable unit rate, plus only explicitly specified adjustments.
- Eligible cost = the portion allowed by the actual rules; it may differ from economic cost.
- Requested contribution = the permitted contribution calculation, constrained by applicable caps and requested scope.
- Financing gap = project cash needs minus evidenced committed financing and the explicitly modelled funding scenario.
- Outstanding award balance = human-confirmed award minus recorded receipts, subject to explained amendments/recoveries.

Lump-sum or unit-cost programmes may require a different relationship between payment and incurred expenditure. Do not claim that every programme reimburses each actual invoice or that a budget file establishes entitlement to payment.

Run these checks and record actual results:

| Check | Evidence/result |
| --- | --- |
| Line arithmetic | Quantity/rate/basis reproduce the line value within the documented rounding policy |
| Category totals | Lines sum to categories and the official form uses the same grouping |
| Partner totals | Each partner's lines match its role, effort and allocated budget |
| Work-package totals | Resources match tasks, durations and required outputs |
| Grand total | Category, partner, WP and time-period views reconcile |
| Contribution | Rates, caps, co-finance and instrument rules use sourced assumptions |
| Narrative alignment | Proposal, slides, portal values and request all use the same approved baseline |
| Duplication | No duplicate line, double-counted resource or unexplained overlap with other funding |
| Formula integrity | No broken links, errors, hidden manual overrides or stale calculations |
| Currency and period | Totals have a single defined currency and comparable period |

Retain an audit sheet with source/rule references, scenario assumptions, changes and unresolved issues. If a financial specialist has not reviewed the file, do not report that such a review occurred.

## Cash flow and scenarios

Build a monthly or otherwise appropriate cash schedule separately from the grant cost budget. Model when costs are paid and when receipts are realistically expected under the actual agreement. Award value is not opening cash.

Show base, delayed-payment and adverse-delivery scenarios when material. State which dates/amounts are contractual, estimated, conditional or unknown. Do not invent a payment date to make a chart look complete.

Include application/preparation effort, required own contribution, working capital, ineligible costs and timing differences where relevant. Identify the maximum cash shortfall, the month it occurs and what evidenced financing could cover it.

If the user requests expected-value analysis, separate probability assumptions from actual amounts and include sensitivity. The workspace priority score is not a calibrated award probability. Do not multiply a grant ceiling by a guessed success rate and present the result as expected revenue.

For multi-currency planning, retain original amounts and document exchange-rate source, date and conversion basis. Keep source-currency ledger entries unchanged; show reporting-currency scenarios as derived calculations.

For equity, debt, procurement and grants, explain the different obligations before comparing proceeds. Model dilution, repayment, interest, delivery margin or co-financing only from verified terms and explicit assumptions; seek human decisions on commitments.

## Maintain the application ledger

Use supported `applications[]` fields and preserve stable round IDs. Never replace the complete application history with a newly prepared budget.

1. **Draft:** record the justified planned request and currency when known. Do not count it as applied.
2. **Submitted:** update only after human submission evidence, with actual `submittedAt` and reference.
3. **Awaiting decision:** retain submitted status and the supported expected-decision information; unknown dates stay unknown.
4. **Awarded/rejected/withdrawn:** record the human-confirmed outcome and actual decision facts. Do not infer the decision from email matching.
5. **Received:** append stable-ID payment entries only from actual receipt evidence; use the application's currency.
6. **Changed or disputed:** preserve history and source documents; explain corrections rather than manufacturing a clean total.

Use full-record revisioned writes; refetch and reconcile on conflict. Never silently change visibility, user notes, unrelated applications, partner budgets or historic receipts while refreshing programme values.

Application status is not a project completion state. Keep reporting, deliverable, agreement, reimbursement and audit obligations as their own dates/tasks after award and after receipt.

## Reports, change control and review

Separate budget, forecast, actual eligible cost, amount claimed, amount awarded and cash received in reports. Define the reporting period, source currency and which amounts are provisional. A management forecast is not a certified financial statement.

On a changed scope, partner, rate or timetable, evaluate the consequences for cost eligibility, contribution and cash needs. Preserve the prior baseline and identify whether the agreement requires human approval or a formal amendment before action.

Store the editable workbook, required export, source evidence and review report in the correct document categories. Check actual file IDs and current versions after upload. Reopen checklist review if a budget or underlying requirement changes.

Leave a finance handoff containing the requested amount/currency, verified cost basis, co-financing assumptions, cash gap, unresolved rules, human decisions and actual review results. Reconcile the accepted scalar totals back into the app so overview and proposal agree.

Agents may prepare calculations, reports and revisioned metadata within their mandate. They do not make payments, accept financial commitments, certify accounts, confirm awards or submit reimbursement claims on the human's behalf.

## Sources

- **[S1] European Commission:** [EU Annotated Grant Agreement, current PDF](https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/aga_en.pdf), checked 2026-12-07; version 3.0 dated 2026-11-01 at that check. Explanatory guidance; binding agreement and applicable options control.
- **[S2] European Research Executive Agency:** [Dos and don'ts when applying for funding](https://rea.ec.europa.eu/dos-and-donts-when-applying-funding_en). Supports checking the call and aligning resources with planned work; no rates or universal accounting rules are imported here.

**Stop condition:** an unexplained material budget discrepancy or missing mandatory financial fact blocks a clean financial review. Continue authorized drafting with the issue visible; never fill it with a fabricated amount.
