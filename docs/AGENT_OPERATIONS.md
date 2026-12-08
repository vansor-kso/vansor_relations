# Agent operations for the Relations workspace

**Release:** 0.1.0 · agent contract 5 · Nextcloud 35 target.

Relations now distributes a portable `vansor-relations-operator` skill. It covers the business workflow and the exact application fields, rather than asking agents to infer how the app works from its screens. The skill is designed for Hermes, Claude, Codex and other agents that can read the Agent Skills format and use authorized tools.

## What changed

The previous 71,207-byte root guide has become a short shared `AGENTS.md` plus a task router, focused references, practical templates and deterministic Python checks. Agents load the part relevant to their task. The source checkout also includes a small `CLAUDE.md` import adapter.

The complete portable package is mirrored in `docs/agent-skill/` and inside the native app at `nextcloud/vansor_relations/docs/agent-skill/`. Both mirrors contain the same public content. Private business data, credentials and actual company profiles are not bundled.

## Obtain the skill from Nextcloud

Open **Relations → Settings → Agent access & guide → Download agent skill ZIP**. The same disclosure contains the short AGENTS download, the machine-readable skill index and the installed API capabilities.

An authenticated external agent can use these routes, relative to the installed `apiBase`:

| Request | Purpose |
| --- | --- |
| `GET /agents/capabilities` | Read the installed version, supported operations and generated discovery paths |
| `GET /agents/guide` | Download the short shared operating rules |
| `GET /agents/resources` | Obtain the exact file list, content hashes, sizes and installation-specific URLs |
| `GET /agents/resource?path=SKILL.md` | Read the task router; other files must be exact manifest members |
| `GET /agents/skill` | Download the complete portable ZIP |

Resource and ZIP downloads are authenticated, served as attachments and checked against the package manifest. The hashes verify byte consistency; they are not an App Store signature or a guarantee about the business content of a future proposal.

## Coverage

| Area | Work the skill directs |
| --- | --- |
| Whole workspace | Maintain canonical records so Overview, Map, Gantt and filtered views stay consistent |
| Stakeholders | Rich organisation/person profiles, source evidence, relationships, sites, mindmaps and meaningful tags |
| Partners | Extract required roles early, search all accessible profiles, explain matches beyond tags, plan contributions and retain human commitments |
| Products and technology | Product/idea distinction, TRL evidence, architecture, development work, customer evidence, market assumptions and the saved scoring rubric |
| Entrepreneurship | Customer problem, user/buyer, market segmentation, competition, pricing, unit economics, commercialisation and financing needs |
| Funding discovery | Search current official sources, identify call/round, verify rules, avoid duplicates and maintain a source register |
| Application tracking | Requested amount, submission evidence, expected decision, human-confirmed award, actual receipts and later obligations |
| Proposal preparation | Current template and criteria, requirements/evidence matrices, technical narrative, impact, delivery, budget, risks and required annexes |
| Files and documents | Access preflight, actual official downloads, lazy folders, upload/copy, current file IDs/ETags, checklists and rendered-output checks |
| Project delivery | Work packages, owners, effort, dependencies, acceptance criteria, risk/change control, reporting and closeout |
| Connected apps | Exact Deck/Calendar coordination, reminders, record-checked Mail query plans, viewer-authorized public OCS reads and permission boundaries |
| Continuation | Bounded tasks, multi-agent coordination, checkpoints, recovery after timeouts and concrete human handoffs |

## Practical assets

The package includes supporting CSV templates for funding sources, evidence, requirements, budget lines, work packages and risks; a proposal outline; a review report; and JSON templates for verified company facts, a future runner profile and run state. Illustrative CSV rows are clearly marked `EXAMPLE-REMOVE` and must be replaced with actual evidence.

These supporting tables are stored as Files artifacts. They are **not** new record fields or automatically importable Relations CSVs. The package separately includes the real app import contract and import instructions for creating supported records. Existing records use full revisioned API updates; CSV import is create-only.

Two standard-library Python helpers support repeated checks:

- `budget_audit.py` recomputes entered arithmetic, reports missing/invalid evidence and groups totals by currency, partner and work package. It does not certify cost eligibility or inspect a workbook's formulas.
- `intake_plan.py` compares candidate source identities with a complete record snapshot and reports existing matches, new candidates, ambiguous cases or incomplete coverage. It makes no network requests or app writes.

## The funding workflow

1. Read the actual company, product and application facts; obtain the current official call and forms.
2. Check eligibility and identify required partners early, using evidence beyond shared tags.
3. Turn instructions into a requirements matrix, correct amount fields, programme phases, round dates and assigned tasks.
4. Obtain and verify programme documents; use the configured funding folder and category IDs returned by the app.
5. Prepare the required technical/commercial narrative, work packages, responsibilities, budget, risk plan and annexes using the current programme templates.
6. Reconcile amounts, effort, dates, claims and partner plans; render and inspect the outputs; record real checks against current file versions.
7. Deliver the final package, unresolved questions, exact cutoff/timezone and portal steps to the responsible human.
8. After real submission/decision/payment evidence, update the application history and keep clarification, contract, reporting, delivery and payment tasks active.

The skill distinguishes a complete document checklist from eligibility, numerical correctness, signed commitments, human approval and actual submission. A green document indicator never substitutes for the broader review.

## Access and autonomy

The installation instructions for Hermes, Claude and Codex are in the package's platform adapter reference. Installing the skill gives an agent instructions; an authorized execution environment must separately provide:

- The actual Nextcloud instance and selected workspace.
- An operator-authorized account/app password or supported authenticated session, kept in secure configuration.
- Appropriate access to records, company/partner files, output folders and any Mail/Deck/Calendar resources needed.
- Browsing/download tools and approved document-generation tools for the assigned work.
- A real scheduler and a bounded authorized profile if recurring monitoring is later enabled.

The future runner template is disabled by default. It records source scope, allowed internal changes, limits, checkpoints and local/workspace reporting. Saving it does not schedule a job. No background funding researcher, production credential or external account has been created by this release.

**Agents never send email.** No sending, replying, forwarding, scheduled email, SMTP or invitation workaround is allowed. Humans send outreach, confirm partner commitments and awards, sign declarations and make the final funding submission. The app exposes no email-send endpoint. Operators must also restrict unrelated tools in their agent host; Markdown instructions cannot revoke external permissions.

## Example requests for an authorized agent

> Use the Relations operator skill to review the current funding portfolio. Check official sources for changed deadlines and requirements, update existing records without duplicating them, obtain current programme documents, and report partner gaps and the next human decisions.

> Prepare the selected application round using the official template. Assess our existing partners, draft work packages and a reconciled budget, assemble the required documents and leave a reviewable package for human submission.

> Review our products and ideas using the saved scoring settings. Keep unknown evidence visible, explain the leading product options and create the specific research or delivery tasks needed next.

These requests are examples. They should be executed against a concrete selected workspace and the user's actual authorization, not a fictional instance or hidden credentials.

## Maintenance and recovery

Regenerate both mirrors and the ZIP from the canonical skill using `scripts/package-agent-skill.py --source ...`; use `--check` to verify every byte. Native resource delivery rejects unlisted or inconsistent files. Keep skill references and the import contract synchronized when the app changes.

A source backup contains the application and skill definitions. It does not contain production Nextcloud records, Files data, Mail accounts, secrets or native Calendar/Deck databases. Back up those through the Nextcloud installation's existing procedure. The skill's settings/recovery reference explains the separation.
