# Platform adapters

Use this reference to install or invoke `vansor-relations-operator` in another agent runtime. Review the installed runtime's current documentation and `--help` before using command examples. Examples containing `/ABSOLUTE/PATH/TO/REPO` are templates; replace that placeholder with the real repository path.

## Contents

- [Keep one operating contract](#keep-one-operating-contract)
- [Establish capabilities before work](#establish-capabilities-before-work)
- [Codex](#codex)
- [Claude](#claude)
- [Hermes](#hermes)
- [Future scheduled operation](#future-scheduled-operation)
- [Other or locally hosted agents](#other-or-locally-hosted-agents)
- [Primary references](#primary-references)

## Keep one operating contract

| Resource | Role |
| --- | --- |
| Repository `AGENTS.md` | Short project entrypoint: permanent boundaries and a pointer to `docs/agent-skill/SKILL.md`. |
| Repository `CLAUDE.md` | Compatibility adapter importing the same root instructions with `@AGENTS.md`; avoid duplicating the full workflow. |
| `docs/agent-skill/SKILL.md` | Portable skill entrypoint, essential operating procedure and direct links to specialist references. |
| Skill `references/`, `scripts/`, `assets/` | Load task-relevant guidance and use the packaged validators and templates. Keep the complete folder together. |

Keep the canonical skill frontmatter portable: `name` and `description`. Put runtime-specific configuration outside that core. Do not copy every reference into project instructions or add recursive instruction trees merely to increase detail. The root entrypoint must remain useful when automatic skill discovery is unavailable.

Claude imports load with the importing file; they are not lazy references. Current Claude Code versions also support `AGENTS.md` directly, with version/settings-dependent discovery. Use the wrapper for compatibility and inspect the active instruction list if guidance loads twice. Codex discovers project instructions along its directory hierarchy; start the agent in the intended repository. [1][2][3][4]

## Establish capabilities before work

1. Read the root entrypoint and the skill; identify the installed app version and actual workspace.
2. Discover available tools and credentials without printing their values. Verify read access to a representative record and its accessible files.
3. Check web research, document generation, Nextcloud records, Files, Deck, Calendar and email observation independently. A connected account does not prove every feature works.
4. Confirm the real app API/CSV contract from the skill and deployed version. Do not invent endpoints, MCP server names, credential variables or tool scopes.
5. Distinguish available read access, authorized writes and unavailable features. Continue useful permitted preparation and report the specific blocked step.
6. Preserve record identifiers, provenance, checkpoints and reconciliation results. Do not infer completion from an agent's final sentence alone.

**Never send email autonomously. Humans submit applications.** Do not enable outgoing mail, auto-replies, partner invitations, funding submissions or signatures to make an automation easier. Draft messages as reviewable files. Do not let a schedule or another agent override these boundaries. Apply appropriate server/tool permissions in the host; Markdown instructions alone are not access controls.

## Codex

For standalone Codex, expose the complete skill folder at either:

- Project: `.agents/skills/vansor-relations-operator/SKILL.md`.
- Personal: `~/.agents/skills/vansor-relations-operator/SKILL.md`.

Copy the full `docs/agent-skill` directory to the selected destination, or use a maintained symlink to it. Avoid two independently edited copies. Codex supports skill-directory symlinks. Use the host's installation workflow for a managed ChatGPT skill rather than assuming a standalone filesystem path applies there. [1]

Invoke explicitly in Codex: `$vansor-relations-operator`. In ChatGPT Work, use the installed skill picker or `@vansor-relations-operator`. Verify the named skill is available in that surface. [1]

Example for a future, one-run capability check after installation:

```bash
codex exec --help
codex exec --cd /ABSOLUTE/PATH/TO/REPO \
  'Use the $vansor-relations-operator skill. Read AGENTS.md. Check available workspace capabilities read-only and report missing access. Do not send email or submit applications.'
```

Keep the prompt single-quoted in a shell so `$vansor-relations-operator` is passed literally. Do not add approval-bypass flags or expand filesystem/network access to hide a failed check. An authenticated model session does not itself authenticate Nextcloud. Select permissions and credentials for the actual runner, then test its effective access.

## Claude

### Claude Code

Expose the complete skill at `.claude/skills/vansor-relations-operator/SKILL.md` for the project, or `~/.claude/skills/vansor-relations-operator/SKILL.md` for the user. Invoke `/vansor-relations-operator` in a session started in the repository. Confirm that the root instructions and the correct skill version loaded. [3]

Use this repository-root wrapper when needed:

```markdown
@AGENTS.md
```

Keep the import outside a code block in the actual `CLAUDE.md`. On versions that load `AGENTS.md` directly, check the configured discovery behavior before adding another copy. [4]

Do not treat skill `allowed-tools` as a denylist: it provides temporary preapproval and does not remove other tools. Enforce the no-email boundary through the host's actual permissions and integration design, as well as these instructions. Do not assume a skill controls its own credentials or network. [3]

### Claude web application and API

For a web-app skill, package the complete skill directory as a ZIP and use that surface's custom-skill upload; do not upload only `SKILL.md`. For the Messages API, upload/register the skill through the Skills API, attach its returned identifier/version and provide the required code-execution tool. These are separate installations; a web upload does not install the API or Claude Code skill. [5]

Messages API skill code executes in a container without network access or runtime package installation. Use an authenticated external tool/orchestrator for Nextcloud and online research, returning only the data and files the agent is permitted to use. Do not place Nextcloud credentials in the ZIP or assume Python dependencies can be installed during that run. Claude Code uses its host's available network; web-app access depends on its settings. [5]

Current Cowork schedules run in the cloud. Local files, local connectors and browser/computer capabilities can still require the desktop application to be open. Check the actual surface and connected capability rather than imposing a universal “computer must be awake” rule. [6]

## Hermes

Place the complete skill at `~/.hermes/skills/vansor-relations-operator/SKILL.md`, or configure an existing shared skills directory using `skills.external_dirs` in the active profile. For example, an operator may point Hermes at `~/.agents/skills`. The skill becomes available through normal discovery and `/vansor-relations-operator`. [7]

Check `hermes skills --help` and inspect the installed entry before use. A shared external directory is writable if its filesystem permissions permit it; use a read-only mount/permissions when the deployed skill must not change. Check for a same-name skill shadowing the intended version. [7]

Hermes-specific `requires_tools`/`requires_toolsets` metadata controls discovery, not authorization. Environment declarations do not create credentials. A blueprint can suggest an automation; installation does not silently create its recurring job. Keep blueprint settings optional and separate from the portable core. [8]

## Future scheduled operation

**This reference does not create or activate schedules.** Before future activation, confirm the operator's authorized scope, cadence, timezone, workspace, credentials, output location and failure owner. Reuse an existing authorization where applicable. A skill installation alone is not authorization for a recurring job.

### Hermes template

Check `hermes cron create --help` against the installed version. The following example would create a job if executed; leave it as a template until a schedule has been requested and configured:

```bash
hermes cron create '0 9 * * 1-5' \
  'Use vansor-relations-operator. Read AGENTS.md. Research official funding sources, prepare evidence and a proposed update plan, and save a local run report. Do not send email, contact partners, or submit applications.' \
  --skill vansor-relations-operator \
  --workdir /ABSOLUTE/PATH/TO/REPO \
  --timezone Europe/Stockholm \
  --deliver local \
  --name vansor-funding-review
```

The gateway must run for Hermes scheduling. Jobs use fresh sessions; without `--workdir`, repository instructions are not loaded. `local` saves output locally; avoid `email`, `all` or an unverified origin that could send messages. [9]

Inspect `hermes cron status`, `hermes cron list` and `hermes cron runs` after an authorized trial. A three-failure streak normally produces a review nudge, not an automatic pause. Qualifying pre-model network failures retry after 5, 15 and 30 minutes; this is not a general retry guarantee. Unknown interrupted attempts are not automatically rerun. The execution ledger does not guarantee exactly-once external writes. [9]

Use `[CRON_FAILURE]` alone on the first response line when a Hermes agent run finishes but its required work failed. Pre-run scripts and agent execution have different timeout rules. `pause` stops future scheduling; `cancel` targets a running job. [9]

### Common operating contract

- Start every run by reading current instructions, capability state and the last durable checkpoint.
- Bound each run by its approved scope, record count, time and model/API cost. Do not create additional schedules or delegate broader authority to subagents.
- Use stable IDs, read-before-write checks and the app's supported concurrency mechanisms. Reconcile uncertain writes before retrying them.
- Save a run manifest with inputs, sources, created/updated IDs, verified files, pending actions, failures and next checkpoint. Separate proposed changes from committed changes.
- Keep outputs inside approved storage. Human review remains mandatory for sending email, partner commitments and application submission.
- For Codex/Claude or another runner, configure a separate scheduler only when requested. An invocation command is a single run, not a persistent service.

## Other or locally hosted agents

Provide the root instructions, this skill folder and an explicit task. If the runtime lacks skill discovery, instruct it to read `SKILL.md` and the selected direct references before acting. Supply verified tools or an authenticated client; do not rename imagined endpoints as an “MCP integration.”

Evaluate the actual model/runtime on representative read-only tasks and reversible writes before unattended operation: duplicate funding intake, multiple deadlines, partner matching without outreach, failed document upload, changed budget assumptions and unavailable email access. Preserve the same no-email and human-submission boundaries for delegated agents. A successful test of one provider does not certify every local model.

## Primary references

Reviewed 7 December 2026. Recheck runtime-specific behavior when upgrading. These sources document platform behavior; the operating boundaries above define how the skill handles authorization and review.

1. OpenAI, Build skills: https://learn.chatgpt.com/docs/build-skills (also reached through https://developers.openai.com/codex/skills).
2. OpenAI, AGENTS.md discovery: https://learn.chatgpt.com/docs/agent-configuration/agents-md.
3. Anthropic, Claude Code skills: https://code.claude.com/docs/en/skills.
4. Anthropic, project instructions and imports: https://code.claude.com/docs/en/memory.
5. Anthropic, Agent Skills and runtime constraints: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview.
6. Anthropic, Cowork surfaces and connected desktop capabilities: https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile.
7. Nous Research, Hermes Skills System: https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/skills.md.
8. Nous Research, authoring, requirements and blueprints: https://github.com/NousResearch/hermes-agent/blob/main/website/docs/developer-guide/creating-skills.md.
9. Nous Research, scheduling, delivery, workdir and failure handling: https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/cron.md.
10. Anthropic, progressive disclosure and authoring: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices.
