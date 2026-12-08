# Portable agent skill design — alpha16

Research date: 2026-12-07. The public source catalogue is in `docs/agent-skill/references/sources.md`; runtime-specific commands and caveats are in `references/platform-adapters.md`.

## Architecture decision

Use one portable `vansor-relations-operator` skill with a short `SKILL.md` task router and shallow `references`, `assets` and `scripts` directories. Keep permanent rules in a small root `AGENTS.md`, with `CLAUDE.md` importing that shared entry. Every detailed reference is linked directly from the router with its read condition.

This follows the common Agent Skills structure, Anthropic's progressive-loading/direct-reference guidance and Hermes's self-contained helper approach. OpenAI documents a default 32 KiB project-instruction limit; the previous root guide was 71,207 bytes. Moving detailed procedures into task-selected files removes that dependency on loading one oversized instruction file.

Deeply nested agent manuals were considered. They would make full task coverage harder to discover and increase the chance that an agent reads only an intermediate index. The selected structure retains full coverage while keeping entry context small. Nested project instructions remain appropriate for genuinely different coding scopes; they are not used to hide funding safety or application contract details.

## What is concrete

- Exact current native field/route contracts and explicit revision/ETag rules.
- Domain playbooks for stakeholders, technologies/products, entrepreneurship, funding, proposals, finance, project work and risk.
- A separate recurring-run procedure with explicit scope, authority, checkpoints and failure recovery.
- Practical supporting templates and a current machine-readable import dictionary.
- Offline deterministic budget and funding-intake checks.
- Authenticated resource discovery and ZIP delivery from the installed Nextcloud app.
- Deterministic mirrored packaging with exact file manifests and SHA-256 integrity checks.

## Deliberate capability boundaries

The skill can guide an appropriately connected agent; it does not create access, an MCP server, an unattended daemon or a background connector engine. Mail remains indexed private reads, and full bodies/attachments require a separately authorized supported path. No code or guide claims that external model tools are sandboxed by a YAML field.

Human outbound communication, partner commitments, award confirmation, signatures and final submission remain explicit. Real company facts and private run data are not included in the distributable package. Programme-specific rules must be verified from current official material; generic guidance does not establish a grant rate, legal eligibility or a valid template for every funder.

## Verification approach

Static checks cover frontmatter, local links, JSON/CSV consistency, public package membership and exact source/native mirrors. Deterministic tests cover arithmetic/currencies, conservative funding identity, incomplete source coverage and safe package delivery. Fresh-agent tasks exercise navigation and realistic decisions using offline raw inputs, including funding history preservation, changed cutoffs, missing evidence, product scoring and budget reconciliation. Native controller tests check actual resource bytes, route/authentication attributes, headers and archive membership in the disposable Nextcloud installation.

Detailed results and limits are recorded in the alpha16 verification report. The evaluation does not claim that every target model/runtime was executed, that production HTTP authentication was exercised, or that a real funding call was submitted.
