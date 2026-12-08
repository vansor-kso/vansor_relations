# Funding partners and deadline reminders

**Relations 0.1.0 · 8 December 2026**

## Start with the people needed for the call

Open a funding record and use **Partners → Find partners**. The planner keeps three steps in one dialog:

1. **Needs:** add the roles or capabilities the programme requires, the minimum number of partners, any organisation-type/country conditions and the source. Mark optional roles explicitly. Existing free-text partner requirements are preserved.
2. **Find partners:** review suggestions explained by shared funding/requirement tags or matching expertise tags. Browse/search the whole accessible stakeholder directory when there is no tag match. Link an existing organisation or person without creating a duplicate contact.
3. **Plan:** keep each candidate suggested, shortlisted, confirmed or declined. Add reasons/evidence, responsibilities, deliverables and optional effort/budget estimates. Connect actual tasks, or save the plan and open the task form.

A confirmed status is a deliberate recorded decision, not a result of a tag match. Coverage counts distinct confirmed stakeholder records against each required role's minimum. It does not certify the consortium's legal independence, eligibility or signed commitments. One person and their employing organisation must not be assumed to be two independent legal partners.

Tasks keep their normal owner, assignees, dates, status and Deck/Calendar connections. Writing prose in a work plan does not create a task or an event. When using **Save plan & add a task**, save the task in its normal form, then link it to the relevant partner assignment. A linked task's deadline appears through the existing Work/Gantt/Calendar flows; it is not copied into a second partner schedule.

Partner budget and effort are planning estimates. They do not change funding applied for, awards or receipts. Those financial facts remain in the application ledger.

## Give stakeholders a useful capability profile

In an organisation or person's Summary, open **Capabilities & partnering** to add or edit:

- Expertise tags and sectors.
- Services, facilities and assets.
- Countries of operation and relevant funding/project experience.
- Useful partner roles, current capacity and collaboration interests.
- Constraints, evidence and the date the evidence was checked.

Keep verified facts separate from assumptions. Operating in a country does not prove legal establishment there. Use contact restrictions where appropriate; the partner picker keeps **Do not contact** visible. The same profile is reused by the address book, record drawer and partner assessment.

## Early partner research by agents

The installed `AGENTS.md` now makes partner discovery an early funding step. An authorised agent can read accessible stakeholder profiles and evidence, assess candidates beyond shared tags, record reasons and gaps, connect canonical records, prepare work plans and create linked tasks. It can save detailed work packages, budgets, requirement matrices and draft outreach in the connected funding folder.

The app has no bundled AI model or unattended agent runner. A future agent needs an operator-authorised account and tools that can use the installed record/document APIs. The authenticated capability document and guide describe exact supported operations, pagination, revisions, field limits and connector exchanges.

**Humans send all email. Agents prepare drafts only.** An agent must not send, reply, forward, schedule delivery, create email alarms or use invitations/another tool to contact people. Relations has no mail-send endpoint. The operating guide cannot revoke unrelated tools given to an external agent; its operator must configure those tools accordingly. Humans also confirm partner commitments and perform final funding submission.

## Funding deadline reminders

Open **Funding → Deadline reminders**. A manager can:

- Keep the default: **7 days before**.
- Choose another lead time, from 1 to 365 days.
- Turn managed funding reminders off.

This is a workspace policy; each member still needs a permitted Calendar connection. It applies to generated events for actual funding dates, including confirmed programme cutoffs, named dates, application obligations and expected decisions. Separate linked tasks keep their independent Calendar behavior. Unknown/provisional programme cutoffs are not converted into invented events. Completed dates do not receive a managed reminder.

After synchronization, the event contains a `DISPLAY` alarm. Changing the lead time updates the managed alarm; disabling reminders or completing a date removes only the managed alarm. Other alarms created in Calendar are preserved. No email alarm or invitation is generated.

Relations must be open for its existing browser coordinator to synchronize, or an external client must execute the documented exchange protocol. Calendar clients/servers deliver the stored alarm according to their notification configuration. The app does not run an unattended reminder daemon or guarantee retrospective delivery of an already-past alarm.

## Import and continued work

Updated full CSV templates and the field dictionary include `partnerNeeds`, `partnerAssignments` and stakeholder capability fields. Structured cells use the documented JSON format; source IDs can link records within one import batch and are remapped to real server IDs. Need IDs stay local and stable within their funding record. Import remains create-only, so use revisioned record updates for existing items.

References for exact contracts: `AGENTS.md` (download in Settings), [capabilities](agent-capabilities.json), [import guide](AGENT_IMPORT.md), [verification](https://github.com/vansor-kso/vansor_relations/blob/main/docs/VERIFICATION.md).
