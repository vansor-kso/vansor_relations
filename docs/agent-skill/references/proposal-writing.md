# Evidence-led proposal preparation and review

Use this playbook to prepare a complete, reviewable application package. It does not certify professional qualifications, eligibility or an award. Use the actual programme's current form and requirements; this playbook supplies a working process and coverage checks.

## Contents

- [Start from the actual application](#start-from-the-actual-application)
- [Build the evidence and requirements base](#build-the-evidence-and-requirements-base)
- [Develop the proposal argument](#develop-the-proposal-argument)
- [Technical plan and validation](#technical-plan-and-validation)
- [Partners and delivery](#partners-and-delivery)
- [Commercial, financial and responsible delivery](#commercial-financial-and-responsible-delivery)
- [Write and produce the package](#write-and-produce-the-package)
- [Review gates](#review-gates)
- [Human handoff and subsequent work](#human-handoff-and-subsequent-work)
- [Sources](#sources)

## Start from the actual application

Read the current funding record, selected application round, source documents, related initiatives/projects/stakeholders, partner needs/assignments and document manifest. Verify the workspace and available access. Do not assume that a previous proposal or company description is current.

Confirm what is being prepared: concept note, full proposal, partner annex, pitch, budget, response to evaluators, reporting package or another specified stage. Identify the legal applicant and accountable human owner without inventing authority to sign or submit.

Obtain the call-specific template, evaluator criteria, portal questions, required annexes, permitted formats and exact limits. Horizon Europe's generic form separates portal-generated information from its uploaded narrative and warns that individual call templates can differ. This is a programme example, not a format to impose elsewhere. [S1]

Make a section plan against the actual rubric. Record each criterion's official wording, weight/threshold when published, required evidence and destination. Treat estimated internal review scores as estimates, never evaluator results.

Use [proposal-outline.md](../assets/proposal-outline.md) only as a drafting scaffold. Map its content into the official headings; omit inapplicable optional modules with a reason. Do not add a generic annex if the call prohibits it.

## Build the evidence and requirements base

Maintain [requirements-matrix.csv](../assets/requirements-matrix.csv) and [evidence-register.csv](../assets/evidence-register.csv) as versioned supporting files, not invented API fields.

The CSV assets contain clearly labelled illustrative rows. Remove every `EXAMPLE-REMOVE` row and replace it with actual facts before handoff. Preserve headers and stable local identifiers, use UTF-8 CSV with proper quoting, and leave unknown values empty with an explicit issue. File-level IDs organize evidence; only actual server IDs may link live records. In a requirements matrix, use `pending`, `pass`, `fail`, `blocked` or `not_applicable` as supporting-file review labels, with evidence/reason; these do not introduce new API statuses.

For each requirement record:

- The official source/version and section, actual requirement and why it applies.
- Mandatory versus optional status, responsible owner and exact artifact/portal location.
- A check that can actually pass or fail, not “looks professional”.
- Current result, evidence/file version, checker/date and any unresolved issue.
- A justified `not_applicable` result where appropriate; never silently drop a requirement.

For each material claim, distinguish observed/supplied evidence, independently verified fact, forecast, hypothesis and unknown. Trace numbers, TRL, customer commitments, IP ownership, staff credentials, facility access and prior project outcomes to a source. The presence of a company name in a document does not establish that it owns the stated capability.

Assess source recency and permission. Resolve contradictions in a claim ledger; keep uncertain statements qualified. Never invent references, testimonials, test results, certifications, signatures, partner approvals or revenue to strengthen a draft.

If essential evidence is missing, draft the surrounding material with explicit placeholders and create linked evidence-gathering tasks. Keep the affected section blocked. Do not send private materials to an external model, search engine or partner without authorization.

## Develop the proposal argument

Create a one-page argument before long-form drafting:

1. **Problem and beneficiary:** whose costly or consequential problem exists, in what setting, with what evidence?
2. **Gap:** why current alternatives do not meet the need; compare on evidenced criteria rather than broad claims of uniqueness.
3. **Proposed contribution:** what the project will deliver, where the boundaries are and which assumptions must hold.
4. **Objectives:** measurable outcomes with baseline, target, unit, test and decision point.
5. **Method:** why this approach could achieve the objectives and how alternatives/uncertainty will be tested.
6. **Capability:** why the actual team and proposed partners can perform the work, with gaps acknowledged.
7. **Adoption and value:** who will use or buy the result, how adoption happens and what evidence supports the route.
8. **Funding rationale:** which eligible activities the instrument enables and why the requested support fits its purpose.

Keep the chain explicit: requirement → objective → task/work package → output → acceptance evidence → expected outcome. An output such as a prototype is not automatically an outcome such as operational adoption.

Use a project logic model when helpful, but label assumptions and external influences. Avoid promising impact beyond the project's control. Identify what will be learned if a technical hypothesis fails.

## Technical plan and validation

Describe the actual system or service with enough detail to assess feasibility, novelty and risk. Tailor depth to the programme, stage and permitted space.

| Area | Questions the draft must answer where applicable |
| --- | --- |
| Scope and architecture | What components, users, external systems and interfaces are included? What is excluded? |
| Inputs and data | Which sensors, data, licences, coverage, quality limits and access permissions are required? |
| Methodology | What hypotheses, models, algorithms, experiments or engineering decisions will be tested? |
| Baseline and comparison | Against what current approach and under what comparable conditions will improvement be measured? |
| Performance | Which metrics, units, thresholds and operational constraints define success? |
| Verification | How will each technical requirement be checked: analysis, inspection, demonstration or test? |
| Validation | How will the intended user/context establish that the result solves the actual need? |
| Integration | What interfaces, dependencies, configuration versions and integration stages must align? |
| Maturity | What evidence supports present TRL and the proposed maturity increase under the applicable definitions? |
| Reproducibility | Which datasets, configurations, protocols and records permit results to be checked? |

NASA's systems-engineering handbook is a useful primary source for the distinction between meeting requirements and meeting intended user needs. Its methods inform this working checklist; its agency requirements are not automatically obligations for a funding application. [S3]

Specify experiment design, sample selection, test environment, uncertainty, calibration and failure criteria when material. For software/data products, address test separation, data leakage, representative performance, integration and operational monitoring where relevant. For hardware, include build/test iterations, procurement lead times, interfaces and maintainability as applicable.

Tie each claimed maturity level to an actual artifact and environment; readiness is not awarded because a product sounds advanced. Separate component maturity from end-to-end system maturity and technical readiness from market readiness.

Record technical risks as cause → event → consequence, with owner, mitigation, trigger and contingency. Define the likelihood/impact scales before rating. Do not invent a universal acceptable-risk threshold. Use [risk-register.csv](../assets/risk-register.csv).

## Partners and delivery

Resolve mandatory partner needs early, using [funding-discovery.md](funding-discovery.md). Explain why each partner is needed and what evidence supports its contribution. A planned work package does not confirm the partner's commitment.

Write work packages with objectives, tasks, dependencies, lead/contributors, outputs, measurable acceptance, start/end assumptions and resources. Use [work-packages.csv](../assets/work-packages.csv) as a file, with links to real task/stakeholder records once those exist.

Define the difference between deliverables, decision milestones, routine tasks and external dependencies. A milestone should state the decision or evidence that permits subsequent work. Name who accepts each result; do not assign an unavailable person as if they have agreed.

Reconcile partner plans with `partnerAssignments.workPlan`, `deliverables`, estimated `budgetAmount`/`effortDays` and canonical `taskIds`. Keep detail in files and dates/owners on actual task records. Do not duplicate an independent schedule inside the assignment.

Describe project governance proportionately: accountable owner, technical and financial responsibilities, decision rights, review cadence, change control, escalation and quality checks. Include coordination effort in the resource plan when required and justified.

See [project-delivery.md](project-delivery.md) for dependency planning, change handling and post-award execution. The app's Gantt is derived from source dates; it does not calculate resource feasibility or a critical path.

## Commercial, financial and responsible delivery

Use [venture-strategy.md](venture-strategy.md) for customer/problem evidence, business model, competition, route to market, market sizing and commercialization scenarios. Do not substitute a large global market number for evidence of a reachable customer segment.

Use [finance-budgets.md](finance-budgets.md) for quantities/rates, cost eligibility, co-financing, cash flow and reconciliation. The budget must reflect actual planned work, timing and partner roles. A maximum possible award is not the justified requested amount.

Assess the following only where relevant to the actual call/project, and record applicability:

- Ownership of background IP, proposed foreground/results, access rights, exploitation and publication arrangements.
- Third-party licences, data rights, software dependencies and any proposed freedom-to-operate analysis.
- Personal data, consent/legal basis, security controls, retention and sharing constraints.
- Research ethics, safety, testing permissions and required approvals.
- Dual-use/security, export or other restricted-information considerations requiring a responsible human decision.
- Environmental or social effects, accessibility, inclusion and other evaluation requirements actually imposed by the programme.
- Open science, dissemination, communications, branding or reporting obligations in the relevant instructions.

Do not claim legal clearance, patentability, regulatory approval, security certification or agreement between partners without evidence. If a legal or specialist decision is required, prepare the evidence and precise question; do not conceal uncertainty under boilerplate.

## Write and produce the package

Write to the evaluator's requested question and explain evidence before adjectives. Use short paragraphs, consistent terminology, concrete numbers with units and traceable assumptions. Preserve the distinction between current capability and proposed work.

Give each section a clear purpose, claim, supporting evidence and connection to the project plan. Put limitations beside the claim they qualify. Avoid unsupported superlatives, copied stock narratives and repeated text that consumes the permitted space.

Use tables/diagrams for architecture, interfaces, work allocation, budget or evidence when they improve comprehension. Inspect them after export; a diagram that clips, has tiny labels or contradicts the narrative weakens the package.

Keep editable source files and the required final exports. Preserve the official template styles and placeholders until filled appropriately. Check whether instructions, coloured guidance, comments, tracked changes or hidden content must be removed from the submitted version.

Use round-prefixed filenames and an artifact inventory. Store official material/requirements under `background`, actual company/partner evidence under `supporting`, and drafts/budgets/slides/exports under `proposal`. Do not label an unsent or unsigned draft as final evidence.

## Review gates

Use [review-report.md](../assets/review-report.md) for actual results. Run distinct factual, technical, commercial, financial, compliance and presentation reviews; a single proofread does not replace them.

| Gate | Required check | Failure handling |
| --- | --- | --- |
| Authority | Current call, round, amendment set and template are identified | Recheck and reopen affected requirements |
| Eligibility | Applicant and consortium conditions have evidence | Keep explicit blockers; no invented eligibility |
| Completeness | Every applicable requirement and portal field has a destination/result | Add missing artifacts or tasks |
| Factual | Material claims resolve to current evidence and permissions | Qualify, remove or request evidence |
| Technical | Objectives, methods, tests, maturity and risks agree | Revise the plan or expose the uncertainty |
| Delivery | Roles, capacity, dependencies, dates and acceptance are consistent | Resolve overloads and missing commitments |
| Financial | Budget formulas, terms, totals and narrative reconcile | Correct workbook and linked scalar amounts |
| Evaluation | Each actual criterion is answered with evidence | Revise weak sections; no promised score |
| Presentation | Required export opens and obeys actual layout/size limits | Repair and render again |
| Handoff | Human decisions, submission steps and artifact versions are explicit | Keep the submission task open |

Check totals across portal data, narrative, workbook, WP tables, partner allocations and application amount. Check the same dates, applicant names, acronyms and maturity claims everywhere. Review annex references and whether each cited file actually exists.

Open/render the generated formats that will be handed over. Inspect pagination, cropped tables, fonts, figure legends, links, headers, blank pages, units and confidential comments. Record what was actually checked and what could not be checked.

Read the latest manifest before marking document reviews. Link and review the exact current file IDs/ETags. `workspace.progress.readyToSubmit` covers the current required document reviews only; it does not certify eligibility, calculations, partner consent or portal readiness.

## Human handoff and subsequent work

Deliver the editable files, required exports, artifact inventory, source/requirement/evidence matrices, budget checks and review report. State unresolved facts, residual risks, unsigned items, human decisions, exact cutoff/zone and the remaining portal steps.

Keep `applications[].status` as `draft` until actual human submission evidence exists. Do not click submit, attest, accept binding terms, sign, send email or issue invitations. A human performs the final submission and all outbound communication.

After the human submits, record the actual submission reference/date and preserve the submitted artifact versions. Add follow-up tasks and actual scheduled obligations without completing them automatically.

Track clarification requests and revisions as new controlled versions. A matched email may alert the user and inform a draft; it cannot confirm an award or change financial history automatically. Human confirmation and actual receipt evidence remain separate.

On award, transition to [project-delivery.md](project-delivery.md), retaining application history and the signed agreement's own obligations. On rejection or withdrawal, preserve decision evidence, feedback and reusable work without misrepresenting it as a new submission.

## Sources

- **[S1] European Commission:** [Horizon Europe standard application example](https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/horizon/temp-form/af/af_he-ria-ia_en.pdf), checked 2026-12-07. It establishes the generic-example/call-template distinction, not universal format rules.
- **[S2] European Research Executive Agency:** [Dos and don'ts when applying for funding](https://rea.ec.europa.eu/dos-and-donts-when-applying-funding_en). Use current evaluation instructions and a credible work/resource plan; actual call conditions control.
- **[S3] NASA:** [Systems Engineering Handbook appendix](https://www.nasa.gov/reference/system-engineering-handbook-appendix/), checked 2026-12-07. Primary reference for requirements, verification/validation and risk concepts; adapt methods without importing NASA-specific obligations.

**Completion means:** a traceable, internally consistent package and honest human handoff. It never means guaranteed funding, completed legal review or permission to submit.
