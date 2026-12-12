# Overview and intuitive navigation

**Current interface.** The main navigation has **Overview, Map, Stakeholders, Funding and Opportunities, Products & ideas, and Work**. Each page starts with its everyday job; detailed filters, scoring settings and portfolio context expand when needed. The [UX simplification guide](UX_SIMPLIFICATION.md) covers every main page and supporting view.

Overview answers “What should I work on next?” without requiring the user to scan every portfolio report. Its initial view contains three compact portfolio summaries, next actions and four upcoming dates. Larger finance, product and document blocks are available under the closed **More detail** disclosure.

## Navigation

Opening Workspace without a saved route starts on Overview. Map is a main destination, with stakeholder, funding and product layers. Stakeholders uses Overview, Address book and Mindmap views; Funding and Products & ideas have their own focused local views; Work uses one selector. Settings stays in the navigation footer. Existing directory, Gantt, priority and record links remain valid; historical funding-map links resolve to the main Map. Standard Nextcloud navigation, theme, buttons, dialogs and sidebar remain in use.

Overview combines three portfolios with a short work queue. It is calculated from the accessible records; it does not create duplicate database records or change their access. The existing app-wide search filters its subjects while the full accessible context still provides completed interactions, linked assessments and open follow-ups.

## What Overview contains

| Area | Behaviour |
| --- | --- |
| Funding | A compact portfolio summary and direct route to the funding workflow. Detailed application finances and stage breakdowns expand under More detail. |
| Products & ideas | Product, idea and theme counts, incomplete assessments and direct routes to the portfolio. Current rankings use the configured product rubric; funding assessments remain part of Funding. |
| Stakeholders | Separate people/organisation counts, contact-history gaps, missing next steps and owners. Existing follow-ups can be opened instead of creating duplicates. |
| Next actions | Six distinct records per page, balancing overdue tasks, upcoming funding decisions, product assessment gaps and important stakeholder follow-ups. Previous/Next reaches the complete derived queue. |
| Coming up | Four dated entries per page, Previous/Next controls and a route to the full Deadlines view. The selector can show upcoming work, past dates or estimates; every row opens its original record. |
| More detail | Application finances, assessed product choices, document preparation, funding stages and relationship follow-ups. Document checks load when this disclosure opens. |
| Responsibility | Everyone means the current user's accessible records. My work uses ownership, or task assignment with ownership as the fallback. |
| Period | Next 30 days, next 90 days or next year. This affects upcoming work; portfolio counts still include all dates. |

Funding shortcuts preserve the selected owner. Links labelled **All products** and **Full network** explicitly return to those complete accessible portfolios. No amount is added across currencies, funding instruments, consortium budgets or product assumptions.

The queue is a transparent suggestion list based on saved facts. An unrecorded interaction does not establish a weak relationship. Completed external meetings, calls, email and visits establish contact history; notes, future interactions and cancelled records do not. Do-not-contact stakeholders receive no outreach prompt. Financial history remains available even when a programme is archived, and later application obligations stay distinct from whether the initial application has been submitted or awarded.

## Full record pages

Funding and product selections open full pages with their saved details, schedule, documents, mail and connected records. Map selections retain the normal sidebar, with an explicit **Open full page** action. Returning from a full page retains the underlying view, filters and page. Record links include the page mode so a direct link can reopen that presentation.

## Products & ideas

The dedicated page separates products, ideas and themes from funding application assessments. Its **Overview** surfaces up to three active, assessed, unblocked products and a short list of ideas. **Priorities** compares records with explicit sorting; **Roadmap** shows saved work periods and dates. Type is easy to filter, with stage and product line under optional filters. Long comparison rows become labelled cards when content width is narrow.

Direct links, backlinks and explicit relationship endpoints provide connected context. A connected organisation is not automatically described as a committed customer. Missing or inaccessible records are not exposed through these connections.

**Add product or idea** starts a guided assessment that can be saved before optional answers are known. **Advanced scoring settings** shows factory defaults and the current team rubric; managers can change question labels, rating descriptions, enabled criteria and weights, and add custom criteria. The same saved rubric drives product scores and assessment gaps on the main Overview. Unknown active answers remain a range, and TRL, TAM and commercial likelihood stay separate from the priority score. See [Products & ideas](PRODUCT_ROADMAP.md).

## Focused funding workflow

Funding starts with its **Overview** of preparation, submitted applications, decisions, receipts and upcoming obligations. **Opportunities**, **Applications**, **Gantt** and **Priorities** serve browsing, tracking, scheduling and funding assessment respectively. There is no map inside Funding; choose the Funding layer on the main Map for geographic exploration.

Opportunity controls start with Country and When. More filters exposes scope, instrument, certainty, stage, eligibility, quick views and sorting. The application register keeps drafts, submissions, decisions and payments distinct. Requested, awarded, actually received and outstanding money are separate; currencies are never silently combined. Application reporting and delivery dates remain actionable after submission and an award. See [Funding, Gantt and Priorities](FUNDING_PRIORITIES.md) and [funding applications](FUNDING_APPLICATIONS.md).

## Research behind the choices

These are design adaptations, not integrations with the products below. The application does not send its records to these services.

| Primary source | Observed pattern | App implementation |
| --- | --- | --- |
| [Attio dashboards](https://attio.com/help/reference/managing-your-data/dashboard-and-reports/dashboards) | Group related reports in a dashboard and respect underlying record access. | Three portfolios and accessible-record aggregation. |
| [Instrumentl tracker](https://help.instrumentl.com/en/articles/105641-tracker-view) | Keep funding stage, tasks, deadlines and responsibility together. | Funding stages, upcoming work and direct record actions. |
| [Productboard prioritisation](https://support.productboard.com/hc/en-us/articles/7400189831955-Model-common-prioritization-frameworks-in-Productboard) | Compare value and effort using an explicit decision framework. | Configurable product rubric, visible missing answers, evidence and next action. |
| [HubSpot associations](https://knowledge.hubspot.com/records/associate-records) | Connect records across types and preserve relationship context. | Existing explicit links and backlinks on product cards and dated work. |
| [Nextcloud components](https://docs.nextcloud.com/server/stable/developer_manual/design/components.html) | Use native components, a clear main action, labelled inputs and compact filters. | Native shell, contextual creation, progressive filters and readable record details. |

Research was consulted on 7 December 2026. No funding terms were revalidated as part of this design iteration; imported source certainty retains its original meaning.

## Further candidates

The following remain design candidates, not implemented promises: user-configurable shared dashboards, a value/effort matrix for larger product portfolios, unattended reminders, and richer funding-to-product coverage analysis. Each needs its own behaviour, permissions and verification scope. Existing indexed Mail reads and mapped Deck/Calendar connections have the separate limits documented in [Integrations](INTEGRATIONS.md) and [Mail tracking](MAIL_TRACKING.md).

## Verification and release

Use the source repository’s current verification and release evidence for the exact build. Overview checks cover custom product rubrics, scope, ownership, search context and financial history. Source review does not establish connector transactions, responsive-layout behavior or a particular production configuration. Official signing and App Store publication are separate release steps.