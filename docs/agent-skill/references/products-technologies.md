# Products, ideas, technologies and prioritisation

Read for the portfolio, roadmap, TRL or commercial decisions. A score summarizes the configured rubric and available evidence; it does not replace a feasibility or investment decision.

## Product-led funding and partner work

Start funding discovery from the actual active broad product, idea or theme records. Read their intended outcomes, maturity, customer evidence, implementation gaps and saved rubric before researching opportunities. Treat priorities as planning evidence rather than automatic approval. Do not rank every feature of one product as a separate business direction.

For each candidate call, connect the relevant existing initiative, verify eligibility and the application round, record the missing capabilities, and prepare the actual proposal and budget using the current call templates. Use the stakeholder directory to identify evidence-backed partners and suppliers, distinguish proposed from confirmed relationships, and link preparation tasks and documents. Re-read all saved records and native file manifests. Never submit the application, send mail, assign new access, or claim a partner or award is confirmed without human evidence.

## App fields and score contract

Use `kind: initiative` with `initiativeType: product`, `idea` or `theme`. The stage is `idea`, `evaluating`, `planned`, `in-progress`, `completed` or `parked`. Keep a speculative idea distinct from an existing product. The Products page can filter those types and sort by priority, stage or other available comparisons. Funding assessments belong to `initiativeType: funding` and appear under Funding priorities instead.

| Purpose | Fields and meaning |
| --- | --- |
| Identity and outcome | Top-level `name`, owner, access, tags; `initiativeType`, `stage`, `description`, `productLine`, `topic`, `technologies`, `offeringType` (`hardware`, `software`, `hybrid`, `service`, `other`). Initiative `technologies` is text, while organisation `technologies` is a list. Follow the kind's contract. |
| Technical maturity | `trl`, `targetTrl`: optional integers 1–9; target cannot be below current. `trlEvidence` records what the assessment rests on. Missing maturity stays unknown. |
| Commercial potential | `valueAmount`, `currency`, `valueBasis`, `revenueProbability` (0–100), `revenueHorizon`, `customerEvidence`, `marketEvidenceUrl`. Record the stated outcome and period; this is not recognized revenue. |
| Market size | `tamAmount`, `tamCurrency`, `tamBasis` with segment, geography, period and evidence. TAM is not the company revenue estimate. |
| Delivery and fit | `developmentCost` in the value currency, `effortDays`, `strategicFitNotes`, `decisionNotes`, `evidenceNotes`. Do not infer ease from a monetary figure alone. |
| Connections | `relatedId` / `relatedIds` for actual customers, partners, funding, projects and work. A link does not prove a signed customer commitment. |
| Roadmap and next action | `startAt`, `endAt`, `dueAt` (next review/delivery), `scheduledDates`, `decisionNotes` and linked tasks. `startAt`/`endAt` are a planned range, not application submission evidence. |

**Product score settings.** Read `bootstrap.settings.productPriorityRubric` before rating or comparing products. Managers can edit it in **Products & ideas → Advanced scoring settings**, and all users can inspect the current rubric and factory defaults. Setting structure is:

```json
{
  "productPriorityRubric": {
    "version": 1,
    "criteria": [
      {
        "key": "custom_delivery_risk",
        "label": "Delivery confidence",
        "question": "How strong is the delivery evidence?",
        "enabled": true,
        "weight": 10,
        "options": ["No evidence", "Early assumption", "Some evidence", "Tested partly", "Tested well", "Demonstrated"]
      }
    ]
  }
}
```

This is a **single-criterion illustration, not a valid complete settings payload**: the saved array must retain all five built-in keys, and all enabled weights must sum to 100. Start from the GET settings result, change only authorized definitions, and send the complete `productPriorityRubric` value in a partial `PUT /settings` request. Do not send unrelated settings from a stale copy.

| Built-in stable key | Factory meaning | Factory weight |
| --- | --- | ---: |
| `valueScore` | Value to us | 25% |
| `easeScore` | Ease of delivery | 15% |
| `demandScore` | Customer evidence | 20% |
| `fitScore` | Strategic fit | 30% |
| `confidenceScore` | Evidence strength | 10% |

Criteria have an editable label, question, six anchors for ratings 0–5, integer percentage weight, and `enabled`. Five built-ins remain in the definition and can be disabled; up to seven custom criteria can be added (12 total). Custom keys must match `custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55}`. Preserve identities across renames. Do not repurpose an existing key for a different fact without reviewing its existing answers.

Built-in answers remain directly in `data.valueScore` etc. Custom answers live in `data.priorityRatings`, for example `{"custom_delivery_risk":3}`; at most 32 saved custom answers, including retained answers to retired criteria. Answers are whole numbers 0–5 or `null` for unknown. Only enabled, positive-weight criteria count. The score is `round(sum(rating / 5 × weight))`. An unknown weighted answer produces an explicit lower/upper range, not a fabricated zero. The active built-in ease/fit questions retain their zero-answer blockers; inspect these as well as the score. Scores express the workspace's chosen criteria, not an objective funding probability or return forecast.

A null product rubric preserves the prior workspace percentages until an explicit rubric is saved. Changing funding percentages captures those former product percentages first, so funding edits do not silently change product rankings. **Restore defaults** is an explicit product-rubric choice; it does not erase stored answers or change the funding rubric. TRL, money, TAM and probability are separate evidence and do not automatically become scores. Custom criteria need explicit answers; there is no arbitrary formula/script engine.

If adding a criterion makes existing records incomplete, leave the range visible and create reassessment work. Do not fill missing answers merely to restore a previous top-three shortlist. Confirm the same product order in Products and Overview using the same scope and saved rubric.

## Technical and commercial evidence packet

For each candidate, identify the customer problem, user/buyer, competing approach, measurable benefit, current architecture, hardware/software/data dependencies, interfaces, test environment, deployment constraints and source evidence. Record current TRL from demonstrated evidence and target TRL from the proposed work; use the relevant programme's TRL definitions. Separate component maturity from integrated system maturity.

Keep technical specifications, architecture diagrams, trade studies, verification plans, bills of materials, benchmark results, test reports and security/privacy/IP constraints in linked documents. Store engineering issues as linked tasks and use the project's actual dates for delivery. Do not upload proprietary specifications to an unapproved external model or tool.

For entrepreneurship decisions, read `venture-strategy.md`: connect market segmentation, customer discovery, value proposition, business model, pricing, unit economics and route to market. Distinguish TAM, obtainable market, revenue scenarios, cash needs and grants. Use explicit assumptions, sensitivity ranges and evidence dates. A funding fit does not by itself establish product demand.

## Compare fairly

Use the same rubric version and time horizon across comparisons. Review ease, customer evidence, fit, confidence and money assumptions independently. Unknown weighted answers stay unknown; do not reward unjustified confidence. Offer an evidence-gathering next step for uncertain products instead of a fabricated exact ranking. Preserve blocked/parked ideas with their reasons so Overview's top-three products are not mistaken for the full roadmap.

When a new funding call fits an existing product, link them by existing IDs and document the work the call would accelerate. Do not duplicate the product per proposal. Review changes in scope, target TRL, partner dependency, timing and budget with the human owner before altering an agreed roadmap.
