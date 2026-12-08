# Products, technologies and entrepreneurship decisions

Use this playbook to connect the product roadmap, stakeholder knowledge, funding choices and a credible business case. Its purpose is better evidenced decisions and proposal inputs, not an automatic claim that a product is commercially viable.

## Contents

- [Establish the actual company and product](#establish-the-actual-company-and-product)
- [Customer problem and evidence](#customer-problem-and-evidence)
- [Technology and readiness](#technology-and-readiness)
- [Market and competition](#market-and-competition)
- [Business model and unit economics](#business-model-and-unit-economics)
- [Choose the next investment](#choose-the-next-investment)
- [Maintain the roadmap and funding links](#maintain-the-roadmap-and-funding-links)
- [Prepare the business case](#prepare-the-business-case)
- [Sources](#sources)

## Establish the actual company and product

Read accessible organisation, initiative, stakeholder, funding, commercial-opportunity and project records with pagination. Identify which facts are current, which were user-supplied, which are external evidence and which remain assumptions.

Do not infer an organisation’s legal status, product capabilities, financial position, staff, customer relationships or strategy from its name or a prior generic description. Keep distinct product lines and technologies separate unless the actual portfolio establishes their relationship.

For each initiative capture the problem, intended user/customer, offering, current capability, proposed next outcome and decision owner. Distinguish an idea, product and theme with `data.initiativeType`; preserve the existing identifier as the concept evolves.

Use the supported initiative fields: `description`, `productLine`, `topic`, `technologies`, `offeringType`, `stage`, owner/tags and actual related record IDs. `technologies` is text on an initiative; other kinds may use a list. Follow the installed schema instead of assuming identical types.

An initial business dossier should separate:

- Verified organisation and team facts, including constraints and available capacity.
- Product/system scope and the technology/evidence on which it rests.
- Customer problem and market evidence.
- Business and financing assumptions with dates and sources.
- Risks, unanswered questions and proposed experiments.

Keep detailed market models, architecture, competitor comparisons and scenario work in files; store concise supported summaries in records. Do not invent extra structured API fields for a business-model canvas or economic model.

## Customer problem and evidence

Identify the user, economic buyer, beneficiary, budget owner, procurement gatekeepers and possible channel partner. These roles may belong to different people or organisations; a stakeholder relationship should reflect what is actually known.

For the target problem establish context, frequency, consequence/cost, current workaround, switching barriers and the measurable benefit needed to justify adoption. Avoid treating an agent's plausible problem statement as evidence from a customer.

Classify customer evidence without overstating it:

| Evidence | What it can support | What it does not establish alone |
| --- | --- | --- |
| Public source or desk research | A described need or market context | A specific buyer's commitment |
| Recorded interview | The participant's reported problem and preferences | Willingness to pay at the proposed price |
| Documented expression of interest | Interest under stated conditions | A binding sale or available budget |
| Letter of intent | The actual intent/conditions written in the document | Revenue unless the terms and events justify it |
| Pilot agreement | A defined trial commitment and obligations | Scaled adoption or repeatable economics |
| Contract/order | The actual agreed scope and conditions | Cash receipt or successful delivery |
| Paid use and repeat purchase | Evidence for the observed customer/cohort | The same conversion for all future markets |

Record `customerEvidence`, source links and actual stakeholder relationships. Retain the date, segment and limitations. Do not manufacture interviews, quotes, LOIs or partner endorsements.

Design the next smallest useful learning activity: clarify the buyer, test a performance requirement, validate workflow integration, obtain an authorized quote or assess procurement constraints. Create a real task and acceptance criterion. Human outreach remains human; agents may prepare questions and drafts but never send them.

## Technology and readiness

Describe the technology stack, key interfaces, hardware/software/data components, dependencies, suppliers, licences and what is owned versus externally provided. Identify which component constrains the product's next milestone.

For `trl` and `targetTrl`, use integers 1–9 only when supported by the applicable assessment definition and evidence. Record the basis in `trlEvidence`; target cannot be below current. Unknown readiness stays unknown.

Record the demonstrated environment, tested configuration, test dates and acceptance evidence. A component tested in a laboratory does not establish the maturity of the integrated service in its intended operating environment.

Distinguish technical readiness from market, manufacturing, operational and regulatory readiness. Only put supported TRL values in the TRL fields; explain other readiness in the evidence/decision notes and files.

Plan the evidence needed to reach the next decision point: prototype, integration, field trial, reliability test, security review, production repeatability, service deployment or another appropriate demonstration. Use [proposal-writing.md](proposal-writing.md) for technical-method coverage.

Check material data/IP rights, third-party access and restrictions before promising a capability. A freedom-to-operate plan is not a legal clearance; a patent search is not proof of patentability or absence of infringement.

## Market and competition

Define the customer segment, geography, use case, product unit and time horizon before estimating market size. Keep source date/currency and comparable definitions. Do not copy a broad industry report's headline into a product's reachable revenue forecast.

Use a transparent model, such as a count of plausible buyers/sites × a stated annual purchase assumption, and explain its limits. Triangulate with independent source types where available. Do not disguise an unsupported assumption as precise market research.

- **TAM:** total defined demand within the model's scope and assumptions.
- **SAM:** the portion serviceable by the actual offering, geography and constraints.
- **SOM:** a scenario for what the company could obtain over the stated horizon, supported by delivery/channel/customer assumptions.

TAM fields are `tamAmount`, `tamCurrency`, `tamBasis`; include segment, geography, period and evidence. Detailed SAM/SOM calculations belong in a file unless the installed schema provides a suitable configured field. TAM is not company revenue.

Compare direct alternatives, substitutes, in-house solutions and doing nothing. Assess relevant criteria: performance, reliability, integration, total customer cost, switching burden, data access, support and procurement fit. Cite evidence and mark unverified competitor claims.

Prepare the route to market: initial segment, buyer pathway, acquisition channel, pilot-to-contract steps, purchasing cycle, pricing hypothesis, sales/support responsibilities and expansion conditions. Do not assume a defence, public-sector, research or commercial buyer follows the same procurement path.

For programme applications, map the commercial argument to the programme's actual criteria. EIC guidance illustrates that technology, market, commercialization, team and financial evidence are considered together; its specific eligibility and format conditions must be checked for the current call. [S1]

## Business model and unit economics

Define what is sold and how value is captured: hardware sale, subscription, data/service access, licence, integration, project delivery or a mixed model. Separate one-time and recurring revenue, customer funding and grants.

Build the economics for the actual unit: device, customer, site, contract, data volume or service period. State whether taxes, installation, maintenance, returns, channel margin and support are included. Keep assumptions explicit and dated.

Useful scenario calculations, when inputs are known:

- Unit contribution = selling price minus defined variable cost per unit.
- Gross-margin view = revenue minus the defined cost of goods/services; explain the accounting scope used.
- Break-even volume = fixed costs divided by positive contribution per unit, only where the linear assumption is reasonable.
- Cash needs = time-phased outflows less evidenced/explicitly modelled inflows.
- Recurring-revenue scenarios = active paying units × price × period, with stated retention and acquisition assumptions.

For hardware, consider bill of materials, yield, manufacturing/test, certification, inventory, logistics, warranty and service where relevant. For software/data/services, consider implementation, compute/storage/data licences, delivery effort, support and renewal/churn assumptions. Do not import benchmark ratios without checking applicability.

Keep gross margin, contribution margin, profit and cash distinct. A profitable contract can still need working capital; a grant can support development without validating a repeatable customer business.

Use ranges and sensitivities for uncertain price, volume, delivery cost and timing. If a number is unknown, record the missing evidence and next experiment rather than fabricate a plausible single value.

Store supported `valueAmount`, `currency`, `valueBasis`, `revenueHorizon`, `revenueProbability`, `developmentCost` and `effortDays` with their basis. A stored probability is an explicit assumption requiring evidence/owner; it is not automatically produced by the product priority score.

Use [finance-budgets.md](finance-budgets.md) for financing and grant constraints. Compare debt, equity, grant, procurement and customer-funded development by their actual obligations and timing; do not rank them by headline proceeds alone.

## Choose the next investment

Read `bootstrap.settings.productPriorityRubric` before rating or comparing. Use the saved questions, anchors, enabled criteria and weights. Managers can change the rubric; an agent must not alter team strategy merely to make a preferred product rank first.

Factory built-ins are value 25%, ease 15%, customer evidence 20%, strategic fit 30% and evidence strength 10%. These are app defaults, not universal business rules. Existing workspace settings may differ.

Answer enabled criteria with supported whole-number ratings 0–5, or `null` for unknown. Built-ins use their existing `data.*Score` fields; custom answers use `data.priorityRatings`. Follow the installed rubric and preserve criterion identities.

The saved weighting produces a comparative score; unknown answers retain a range. TRL, TAM, money and probability do not automatically become scores. Examine active ease/fit zero blockers and evidence quality alongside the numerical rank.

Compare ideas with ideas and products with products when that scope is useful; preserve the distinction in filters and explain cross-stage comparisons. Keep the same scope/rubric when checking the top three in Products and Overview.

For each candidate, produce a short decision memo:

1. What decision is needed now and what is the proposed next milestone?
2. Which evidence supports value, customer demand, fit and delivery feasibility?
3. What resources, time and dependencies does the next step require?
4. Which uncertainties could reverse the decision, and how can they be tested?
5. What alternatives or opportunity costs are displaced?
6. What recommendation follows under the stated assumptions, and who makes the decision?

Do not optimize the portfolio around available grants alone. Describe how a funded project advances the actual product strategy, what unfinanced obligations it creates and what happens if funding is delayed or rejected. The human chooses strategic commitments.

## Maintain the roadmap and funding links

Use `startAt`, `endAt`, `dueAt`, `scheduledDates`, `decisionNotes` and related task records for an initiative's plan. Unknown duration remains unscheduled; do not create arbitrary dates to fill a Gantt bar.

Link actual customers/partners, relevant funding, projects and work through real accessible record IDs. A link identifies relevance; it does not establish customer commitment, an award or a dependency relationship by itself.

Prepare milestone tasks around learning and delivery outcomes, with owners and acceptance evidence. Update the roadmap from the source records after decisions; a diagram or slide is a derivative presentation.

When new evidence changes priority, preserve prior decision context and explain the change. Reassess affected answers rather than automatically changing all scores. A changed rubric can make old records incomplete; keep that visible until reviewed.

Record ownership, customer/partner constraints and capability evidence in stakeholder profiles so later partner discovery can assess actual suitability beyond tags. Do not conflate an organisation's general capability with its commitment or available capacity for this project.

## Prepare the business case

Produce only the artifacts the decision or programme needs: business-case narrative, market/source analysis, commercial model, economics scenarios, roadmap, partner plan, pitch and risk register. Use current official application templates where applicable.

Use [proposal-outline.md](../assets/proposal-outline.md) and [evidence-register.csv](../assets/evidence-register.csv) as starting artifacts. Keep claims consistent across narrative, slides, budgets and app fields. Inspect the final export and retain editable originals.

Conclude with the next decision, evidence gaps, resources needed, responsible human and next review date where known. Preserve an explicit difference between research findings, assumptions and management choices.

Agents can research, structure evidence, prepare professional drafts and maintain authorized records. They do not guarantee product success, fundraising, market access, regulatory clearance or investor approval.

## Sources

- **[S1] European Innovation Council:** [Tips for applicants — EIC Accelerator](https://eic.ec.europa.eu/tips-applicants-eic-accelerator_en), checked 2026-12-07. Supports the need to connect technical, market, commercialization, team and financial evidence. Recheck the current work programme and submission forms for specific requirements; this playbook imports no fixed EIC threshold or template length.
- **[S2] NASA:** [Systems Engineering Handbook appendix](https://www.nasa.gov/reference/system-engineering-handbook-appendix/), checked 2026-12-07. Useful context for technology assessment and evidence-based verification; use the funding programme's own maturity definitions where specified.

**Completion means:** the next product/venture decision has transparent evidence, economics, tradeoffs and executable follow-up. A high score or polished pitch alone is insufficient evidence of feasibility or customer demand.
