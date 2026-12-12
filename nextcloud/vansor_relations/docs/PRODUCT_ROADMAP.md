# Products & ideas

Use **Products & ideas** to keep current products, future ideas and strategic themes in one portfolio, compare what to do next, and plan the work. Funding application assessments remain in Funding.

## Start with the essentials

Choose **Add product or idea**. A name is enough to use **Save for later**; optional estimates and unanswered ratings remain unknown. Continue through four steps when you are ready:

1. **The idea:** name, type and useful outcome. Product line and current TRL are available here. Open **Technology & target readiness** for the offering type, topic, technologies, target TRL and evidence. Use the connection picker to link customers, partners, funding, projects or other work already in the workspace.
2. **Value & effort:** potential value, currency and what the amount represents; answer active value/ease questions from your team’s scoring settings. Commercial likelihood, estimate period, development budget, TAM and a detailed effort estimate are optional.
3. **Demand & direction:** answer the other active scoring questions, including custom team criteria. The factory questions cover customer evidence, strategic fit and evidence strength. Add supporting customer commitments and strategic reasoning when available.
4. **Review:** inspect the calculated score, choose the next action and stage, and add dates. Required workspace custom fields, if configured, must also be completed.

An optional field with an invalid value still needs correction before saving. Validation returns to its step and opens the section containing it. Changing an item's type preserves information already entered.

## Compare priorities

The **Priorities** view shows each item's stage, technical readiness, commercial estimate, ease, strategic fit, priority score and next step. Select a product name to open its full record; choose **Review** or **Assess** to update the guided assessment.

The **Overview** shows up to three active, fully assessed products and three active ideas. Unknown answers and recorded blockers exclude a product from the Top 3; the app never fills empty product places with incomplete assessments. Ideas to evaluate can show incomplete score ranges and recorded blockers so they remain available for review. The workspace Overview uses the same saved rubric. These are current derived scores, not historical snapshots.

Open **Advanced scoring settings** below the filters to inspect or customize the rubric. It starts collapsed to keep the everyday decision view simple. The factory defaults are:

| Question | Default weight |
| --- | ---: |
| Value to the organisation | 25% |
| Ease of delivery | 15% |
| Customer evidence | 20% |
| Strategic fit | 30% |
| Evidence strength | 10% |

Each known answer is rated from 0 to 5. Its contribution is `rating / 5 × weight`; sum the contributions and round once for the displayed score out of 100. Unanswered active questions produce a possible score range, with an answered-question count; an unknown answer is not treated as zero. A disabled or 0%-weight criterion contributes neither points nor an incomplete answer. Parked and completed work stays visible after active work. A score supports a team decision and does not establish feasibility, an award probability or a revenue forecast.

The visible **Show** filter separates products, ideas and themes. **Sort by** in Priorities includes highest/lowest priority, name, TRL and next decision date. **More filters** contains stage and product line. The same selection carries into the Roadmap view. At narrower widths the comparison becomes labelled cards so values do not overlap.

### Customize the score

Workspace managers can edit the label, assessment question, enabled state, percentage and six 0–5 rating descriptions for each criterion. Higher ratings must always represent a better result. Keep the five built-in identities; disable a criterion rather than deleting it. **Add a criterion** creates a stable custom identifier. Up to seven custom criteria can be added, for a maximum of twelve definitions. New custom criteria start at 0% so the manager can intentionally redistribute the total.

Only enabled percentages count toward the required total of 100%. The editor displays the running total and rejects invalid settings. Changes remain a local draft until **Save scoring settings**; **Discard changes** returns to the current saved rubric. **Restore defaults** replaces the draft with the factory configuration in the table above, and also requires saving. Factory defaults are always visible in their own disclosure, separately from current team settings.

Built-in ease and fit keep their original decision meaning: an active ease rating of 0 flags **Not currently feasible**, and an active fit rating of 0 flags **Outside our pathway**. The editor explains these rules. Disable the relevant built-in criterion and use a custom criterion if its meaning should be different. Custom criteria do not introduce hidden blocker rules.

An explicitly linked funding opportunity marked ineligible keeps its existing **Not eligible for linked funding** blocker, independently of scoring weights. Review that funding connection before committing.

Renaming, disabling, reordering or removing a custom definition does not erase stored answers. The displayed score recalculates with the current saved rubric. Teams should re-review old answers when a question’s meaning changes; the app does not invent replacement answers or treat labels as evidence. Restoring a removed custom criterion through the settings API with its original stable key reuses its answers. Adding a new criterion in the UI generates a new identity.

### Legacy scores and funding stay distinct

`settings.productPriorityRubric` is initially `null` or absent. In that state, products use the original five questions and the workspace’s existing `priorityWeights`, preserving earlier scores. The editor identifies this as the current inherited configuration; it may differ from the factory defaults.

Saving product scoring creates an explicit version-1 rubric used by products, ideas and themes. Funding continues to use `priorityWeights` and its funding-specific access/eligibility question. If a manager changes funding weights before a product rubric has been saved, the server first captures the previous product percentages as an explicit product rubric. A funding-weight edit therefore does not silently alter product rankings. An API request that explicitly sets both fields is an intentional change to both configurations. Funding’s Priorities page only compares funding assessments.

## Record technical readiness

**Current TRL** and **Target TRL** are optional whole-number levels from 1 to 9. A target cannot be below the current level. Store the evidence behind the assessment in **TRL evidence**.

The labels follow the European Commission's nine-level technology readiness scale, from observed basic principles through laboratory and relevant-environment validation to a proven operational system. [European Commission: Technology readiness level](https://ec.europa.eu/regional_policy/policy/evaluations/experimentation/how-to-design/survey-question-repository/technology-readiness-level_en).

TRL measures technical maturity. It stays separate from the configurable priority score, customer evidence and commercial likelihood. Raising the TRL does not silently increase the priority score.

## Keep commercial estimates clear

| Field | What to record |
| --- | --- |
| Potential commercial value | An estimate of value to your organisation, with a currency and a clear basis: for example, revenue, margin, savings or grant value. |
| Estimate period | The period to which that estimate applies, such as the first year after launch. |
| Commercial likelihood | An optional team estimate from 0–100% for that stated outcome. This is separate from the priority score. |
| Development budget | An optional cost estimate in the same currency as the potential value. |
| Effort | Estimated person-days; independent of the monetary cost estimate. |
| Total addressable market (TAM) | A separate market-size estimate with its own currency, geographic/segment scope, period, assumptions and source. |

TAM is not company revenue. A percentage is not a confirmed outcome. The app preserves these distinctions and does not multiply the values into an automatic forecast or add unlike currencies and periods together. Unknown amounts, TRLs and ratings remain visibly unknown. Customer links provide context; the **Customer evidence / commitment** notes record what is actually evidenced.

## Full product pages and diagrams

Open a product, idea or theme to see its current and target TRL, commercial assumptions, weighted score contributions and connected records. Diagrams use the saved assessment and workspace rubric. Unknown answers remain unknown; a zero value is preserved. Connection groups contain only accessible explicit links to funding, stakeholders, delivery work or other products. **Edit connections** and **Review assessment** change their canonical source records.

## Plan the roadmap

Switch to **Roadmap** to see interactive stage cards and saved product dates. Selecting a stage filters both the cards and timeline. Editors can move an item to another stage with its stage selector. **Edit dates** and **Add dates** open Dates & milestones. The timeline uses the existing Frappe Gantt engine; bars themselves do not drag-edit saved dates. The chart uses:

- **Planned work starts / ends** for a work period.
- **Decision / delivery date** for the next important single date.
- **Dates & milestones** for several named events, such as a design review, customer demonstration, proposal submission or delivery.

Choose a year and month/week scale. Bars represent planned periods; diamonds represent individual dates. Select a chart item to open its product. **Show date list** provides the same dates as a readable list. Long-running work is included in each intersecting year; chart dates are clipped for display without changing saved dates.

Products with no schedule stay in **Not scheduled yet**. Use **Add dates** to plan them when there is enough information. No arbitrary start, finish or duration is assigned to an undated idea.

Each named date keeps a stable identifier and uses the existing Calendar integration. With deadline creation enabled and a writable destination selected in Workspace settings, it has its own connected Calendar event; updates synchronise while Workspace is open. Adding a product date does not itself configure or grant Calendar access. Work linked to the product continues to use its existing Deck and Calendar connections.

## Prepare a spreadsheet or agent import

Choose **Import CSV** in Products & ideas to start an initiative import. Download the matching product/initiative template before preparing an Excel sheet or asking an agent to prepare one. Use the exact column names, UTF-8 CSV, ISO dates, declared currencies and stable source IDs. Several named dates and connections have structured import formats.

Review column mapping, row validation and duplicate decisions before committing the import. The import review identifies invalid values; it does not invent TRL, market evidence, geolocation or commercial estimates.

### Scoring fields for agents and import

Read `GET /bootstrap` or `GET /settings` before preparing scores. Managers can update the product rubric through `PUT /settings` with only `productPriorityRubric`; ordinary agents should use the current rubric rather than change the team’s decision policy.

The rubric is `{version:1, criteria:[...]}`. Each criterion has `key`, `label` (maximum 80 characters), `question` (maximum 240), `enabled` (boolean), `weight` (whole percentage 0–100), and `options` (exactly six nonempty rating descriptions, each at most 80 characters). The five built-in stable keys are `valueScore`, `easeScore`, `demandScore`, `fitScore`, `confidenceScore`. Custom keys match `custom_[A-Za-z0-9][A-Za-z0-9_-]{0,55}`. Unknown fields, repeated keys, missing built-ins and enabled totals other than 100 are rejected.

Built-in answers remain in the original `data.valueScore` / `easeScore` / `demandScore` / `fitScore` / `confidenceScore` fields. Custom answers live in `data.priorityRatings`, an object with at most 32 stable custom-key entries. Each answer is an integer 0–5 or `null` for unknown. Retired criteria can retain answers there, but do not influence current scores. Whole-record size limits still apply.

The full initiative CSV template includes the `priorityRatings` JSON-object column. For example, if the installed rubric has a `custom_reuse` criterion, the cell may contain `{"custom_reuse":4,"custom_market":null}`; normal CSV quoting escapes the internal double quotes. Preserve actual rubric keys across spreadsheet preparation and API updates. Importing record answers does not create, rename or enable scoring definitions. Keep unknown answers unknown, and put supporting evidence in `evidenceNotes`, linked documents and the relevant product evidence fields.

Priority, answered counts, ranges and shortlist positions are calculated views. Do not send invented `score`, `rank` or `priorityTotal` data fields. Preserve money, currency, amount basis, current/target TRL, dates, stage, related records and next action separately so Overview and Roadmap remain accurate.

See the [agent and spreadsheet import guide](AGENT_IMPORT.md) for all record types, supported columns, multi-date formats and reusable source-ID linking.
