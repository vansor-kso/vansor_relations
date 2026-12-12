# Find the next step across your workspace

**VANSOR Workspace 0.1.7 candidate · 12 December 2026**

The main navigation has six destinations: **Overview**, **Map**, **Stakeholders**, **Funding and Opportunities**, **Products & ideas**, and **Work**. Each view reads the same saved records. Opening a record from a summary, map or table takes you to its details, dates, documents and connected work.

## Overview: decide what needs attention

Start here to review funding, products and relationships together. Choose **Everyone** or **My work**, then an upcoming period of 30, 90 or 365 days. The three portfolio cards show Funding, Products & ideas, and Stakeholders with links into the appropriate section.

Below the cards, **Next actions** and **Coming up** identify the next practical action with pagination. The date list can show upcoming dates, past dates or estimates. Open **More detail** for funding finances, product choices, document preparation, the funding pipeline and relationship follow-ups.

Portfolio counts cover all dates; the upcoming-period control narrows date-based work. **My work** uses ownership and assigned follow-ups. Funding financial history includes accessible archived opportunities. Search and access permissions still determine what you can see.

## Funding: move from opportunity to payment

Funding opens on **Overview**, with counts for opportunities, preparation, submitted rounds awaiting an answer and confirmed awards. Review the financial summary, next confirmed dates and preparation list, then open a record or choose the next view:

| View | Use it to |
| --- | --- |
| **Opportunities** | Compare funding routes, available amounts and next dates. Start with Country and When; expand More filters for instrument, certainty, stage and eligibility. |
| **Applications** | Track a round, mark an actual submission, record a decision and add actual payments. Keep later reporting and delivery dates open. |
| **Gantt** | Compare recorded application dates and preparation work on a timeline. Open the source record to change its details. |
| **Priorities** | Assess which funding routes to work on next. |

**Applied for**, **Awarded**, **Actually received**, **Awaiting an answer**, rejected amounts and outstanding awards are separate totals, grouped by currency. Unknown amounts stay visibly unknown. Advertised opportunity ranges do not become submitted or received amounts. In Applications, progress/year filters narrow the register; the currency choice also narrows its financial summary.

Use **Add funding** for a new opportunity and **Import CSV** for prepared records. Funding has no separate map: use the main **Map** and select its Funding layer.

## Products & ideas: choose what to build

The default **Overview** shows portfolio counts, **Top 3 products**, **Ideas to evaluate**, and **Before you decide**. The Top 3 contains active products with a complete assessment and no recorded blocker, ranked by priority. It can contain fewer than three products; missing answers are not invented to fill the spaces.

Use **Show** to select Products, Ideas, Themes or all of them. These are separate types within the same portfolio. **More filters** contains Stage and Product line. The selected filters and search apply to the overview, comparison and roadmap.

Choose **Priorities** to compare TRL, commercial potential, delivery effort, strategic fit, score and next step. **Sort by** offers highest/lowest priority, name, highest TRL or next decision date; inactive work stays after active work. A score range signals incomplete answers. **Assess** or **Review priority** opens the assessment; the score supports a decision and is not a revenue forecast.

Choose **Roadmap** to inspect saved work periods and dated milestones. Open the product or idea to maintain dates, current/target TRL, evidence and its next action. Use **Add product or idea** or **Import CSV** to expand the portfolio.

## Map: explore stakeholders, funding and products together

Use the **Stakeholders**, **Funding** and **Products** checkboxes under **Show on map** to choose any combination. Products use explicit linked site/stakeholder locations; unlocated products remain in Browse records. Drag to pan, use the zoom controls, jump to World/Europe/Nordic, or choose **Fit markers**. Selecting a marker opens the saved record. Selecting a numbered cluster reveals its records; **Browse records** provides a list alongside the map.

Open **Filter map** for stakeholder type/relationship, tag, country, funding stage and **Deadline period**. Choose a specific year such as 2027, or a custom From/Through period. **Include completed work** is optional. **More filters** contains importance, owner, funding instrument and the visible-map-area option. Active filters can be reviewed or cleared without changing the saved records.

Stakeholder symbols use their configured icons and colours. Funding uses purple investment symbols. The legend explains the display; a funder-office or reference-area location does not establish eligibility. Records without usable coordinates remain available in the results and **need a location** list when they match the chosen filters.

## Continue from the record

Use [Stakeholder mindmaps](STAKEHOLDER_MINDMAP.md) for the full network and named submaps such as Example suppliers or Example research group. Use [Agent operations](AGENT_OPERATIONS.md) to connect an authorised agent and prepare funding material for human review and submission. Files, Mail, Deck and Calendar retain their own access and connection requirements.

Implementation references: [navigation](../web/lib/navigation.js), [workspace Overview](../web/components/overview/OverviewView.vue), [Funding overview](../web/components/funding/FundingOverview.vue), [Products & ideas](../web/components/products/ProductsView.vue), and [combined Map](../web/components/MapView.vue).
