# Official sources and design decisions

Skill architecture and research methods checked 2026-12-07; Nextcloud Settings, Groups/Teams and app-update sources checked 2026-12-08. Reopen current official documentation when an API, runtime, financial rule or programme requirement matters. Source dates are not a promise that a call remains open. Application field/connector details come from this app's native code and contracts, not third-party CRM conventions.

## Portable skill architecture

| Primary source | How this package uses it |
| --- | --- |
| [Agent Skills specification](https://agentskills.io/specification) | `SKILL.md` with name/description; optional scripts, references and assets; task-focused progressive loading |
| [OpenAI: Build skills](https://learn.chatgpt.com/docs/build-skills) | Accurate trigger metadata, explicit skill invocation, current local discovery and optional OpenAI UI metadata |
| [OpenAI: AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) | Short shared repository context; respect instruction discovery and the default 32 KiB project-document limit |
| [Anthropic: Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | Short router, direct links to focused references, contents for long references and realistic task evaluations |
| [Claude Code: Skills](https://code.claude.com/docs/en/skills) | Per-project/personal skill installation and explicit invocation; tool pre-approval is not a security sandbox |
| [Claude Code: Memory](https://code.claude.com/docs/en/memory) | Current project instruction support and `@AGENTS.md` compatibility import |
| [Hermes: Creating skills](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/developer-guide/creating-skills.md) | Portable structure, progressive detail and small self-contained helpers |
| [Hermes: Skills](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/skills.md) | Skill discovery and external-directory support |
| [Hermes: Cron](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/cron.md) | Explicit future runner/skill/workdir configuration, local delivery and honest retry/checkpoint behavior |

The short root guide plus a shallow, directly indexed reference folder is an implementation decision based on those sources. It preserves full domain coverage while loading only relevant instructions. It is not a guarantee of identical behavior across models or runtimes.

## Proposal and engineering methods

| Primary source | Appropriate use and limit |
| --- | --- |
| [European Commission: Horizon Europe application example](https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/horizon/temp-form/af/af_he-ria-ia_en.pdf) | Example of administrative/narrative parts and evaluation structure; the actual current call's portal template controls |
| [REA: Dos and don'ts when applying](https://rea.ec.europa.eu/dos-and-donts-when-applying-funding_en) | Current instructions, credible resources and evaluator-oriented preparation; not a universal rulebook for every programme |
| [European Commission: Annotated Grant Agreement](https://ec.europa.eu/info/funding-tenders/opportunities/docs/2021-2027/common/guidance/aga_en.pdf) | Where applicable, check the actual agreement/action/cost model and current version; do not copy a generic rate into another scheme |
| [NASA: Systems Engineering Handbook appendix](https://www.nasa.gov/reference/system-engineering-handbook-appendix/) | Reference for requirements, verification/validation, risk and maturity concepts; does not impose NASA requirements on a European funding call |
| [US SBA: Write your business plan](https://www.sba.gov/business-guide/plan-your-business/write-your-business-plan) | General business-planning coverage; does not establish company facts or European financial/legal rules |

The playbooks provide preparation and review procedures. They do not claim a professional credential, legal opinion, award probability or guaranteed successful application. Material facts, eligibility and costs must be grounded in the live call and actual supplied evidence.

## Nextcloud access

- [REST APIs](https://docs.nextcloud.com/server/stable/developer_manual/digging_deeper/rest_apis.html): authenticated API context.
- [Client login flow](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/LoginFlow/index.html): authorized client access/app-password handling.
- [WebDAV basics](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html): Files operations and path/version handling.

For this app, use its installed capabilities, resource manifest and actual route-generated paths. The operating guide explicitly distinguishes private Mail reads through public OCS query plans, app-driven connector coordination and a separately configured agent runner. A downloaded skill does not connect any account automatically.

Mail's account/folder/envelope contracts are defined in the [Mail 5.13.5 public OpenAPI specification](https://github.com/nextcloud/mail/blob/v5.13.5/openapi.json), [account controller](https://github.com/nextcloud/mail/blob/v5.13.5/lib/Controller/AccountApiController.php), and [mailbox/message controller](https://github.com/nextcloud/mail/blob/v5.13.5/lib/Controller/MailboxesApiController.php). Check the installed version and use these public interfaces rather than internal database access.

Groups and Teams integration uses the documented [CirclesManager public API](https://github.com/nextcloud/circles#documentation), [Teams API documentation](https://nextcloud.github.io/circles/), and Nextcloud 35 public collaborator search. Its behaviour was checked against the official Nextcloud 35.0.3 runtime and bundled Teams 35.0.0 sources. Native [sharing/autocompletion restrictions](https://docs.nextcloud.com/server/stable/admin_manual/configuration_files/file_sharing_configuration.html) remain in force. The app keeps its grants in its own table and does not reuse the Files share table for business records.

The [Nextcloud Apps management guide](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html) describes per-app updates and app availability for selected groups. Relations reads the local server's public App Store OCS catalogue and opens its native app-specific update screen. It does not alter the server update channel or install another app. Calendar destination creation follows authenticated CalDAV; Deck board/list creation follows [Deck 1.19.2 public controller routes](https://github.com/nextcloud/deck/tree/v1.19.2/lib/Controller). Native Mail account setup follows the [Mail 5.13.5 router](https://github.com/nextcloud/mail/blob/v5.13.5/src/router.js); account reconnection remains inside Mail.
