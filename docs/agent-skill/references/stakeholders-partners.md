# Stakeholders, relationships and consortium planning

Read when maintaining contacts, matching partners, building mindmaps or allocating consortium work.

## Contents

- [Profiles and mindmaps](#profiles-and-mindmaps)
- [Find partners early](#find-partners-early)
- [Allocate responsibilities](#allocate-responsibilities)
- [Structured partner fields](#structured-partner-fields)
- [Assess and hand off](#assess-and-hand-off)

## Profiles and mindmaps

First search the existing address book by verified name, email, website or registration identifier. Resolve duplicates before creating records; matching a name alone is not sufficient. Keep a person and their employing organisation as separate records.

| Record or purpose | Fields to maintain |
| --- | --- |
| Organisation | Top-level `name`, `roles`, `tags`, `ownerId`, `status`, `priority`, access fields. Details: `organizationType`, `industry`, `website`, `email`, `phone`, `legalName`, `registrationId`, `vatNumber`, `region`, `technologies`, `sourceUrl`, `verifiedAt`; optional employee/revenue/founding facts with their evidence. |
| Person | `firstName`, `lastName`, `jobTitle`, `organizationId`, `email`, `secondaryEmail`, `phone`, `mobile`, `department`, `seniority`, `decisionRole`, `preferredChannel`, `language`, `timezone`, `linkedInUrl`, `consentNotes`, `doNotContact`. |
| Relationship context | Organisation `partnershipFocus`, `valueProposition`, `decisionProcess`, `relationshipHealth`; common `description`, `relatedIds`, named dates and email rules. Keep factual notes distinct from assessments. |
| Partner capability profile (organisation or person) | `expertiseTags`, `sectors`, `services`, `facilities`, `operatingCountries`, `fundingExperience`, `partnerRoles`, `capacityNotes`, `collaborationInterests`, `partnershipConstraints`, `capabilityEvidence`, `capabilityVerifiedAt`. Use the schema's list/text/date types; source each material claim and leave unknown capacity or funding experience unknown. |
| Reconnect / next work | Stakeholder `nextReviewAt`; a linked task with an owner/assignee and actual `dueAt`; a completed interaction only after the actual contact. Contact frequency or the workspace `staleDays` setting does not itself create tasks. |
| Tags | Top-level `tags: ["Example group", "Research", "Partner", "Contact"]`. Roles describe relationship type; tags provide additional grouping. Do not store tags in `data.tags`. |
| Explicit connection | `kind: relationship`, `sourceId`, `targetId`, `relationshipType`, optional `strength`, `influence`, `startAt`, `endAt`, `rationale`, `evidenceUrl`, `ownershipPercent`. Both endpoints must exist and be accessible. |

The mindmap reuses the address book. A person's `organizationId` creates a derived Works at edge; change that association on the person. A separate relationship record represents an explicitly recorded connection and can carry evidence. A named mindmap groups existing stakeholders and does not create people, organisations or proof of a relationship.

Create a named submap, for example Example research group, as `kind: view`, top-level `name: "Example research group"`, and `data: {"viewType":"stakeholder-mindmap","relatedIds":["existing-stakeholder-id"],"filters":{"mindmapDepth":1}}`. Keep 1–100 unique existing stakeholder IDs as starting members. `mindmapDepth` is 0 for selected members only, 1 for direct connections or 2 for two steps. The full map continues to show the accessible network. Use normal revisioned record writes to rename/edit a saved submap. Pan, zoom and node positions are local presentation; moving a card does not alter geography or create a connection.

The details drawer is also the access point for linked tasks, documents, dates and matched email. Do not duplicate those records per view. A restricted record remains restricted in map, directory, mindmap and summaries.

The capability profile describes what the stakeholder can contribute and under what conditions. Record verified technical strengths, relevant sectors, services/facilities, operating countries, previous project experience, useful consortium roles, current capacity and interests. Distinguish organisation facts from one person's personal skills. `operatingCountries` is not proof of legal registration or funding eligibility. `capabilityVerifiedAt` means the cited facts were checked on that date, not that every claim is certified. Sensitive commercial constraints belong only in appropriately restricted records/files. Top-level `tags` and exact matching `expertiseTags` drive automatic suggestions with separate explanations; the remaining richer fields support deliberate human/agent assessment beyond those suggestions.

## Find partners early

Partner discovery is an early preparation step, before drafting a complete consortium proposal or assuming the budget can be delivered. Read the actual call for required partner counts, legal types, countries, independent entities, coordinator eligibility, expertise, facilities, end users and required commitment documents. Distinguish mandatory conditions from helpful capabilities. Preserve whether an official count includes the coordinator or refers to additional partners; if the wording is ambiguous, record that uncertainty rather than choosing an interpretation to satisfy the counter. Do not turn an optional recommendation into an eligibility rule, infer independence from different names, or treat a person's location as their organisation's legal establishment.

Record one structured `partnerNeeds` entry per required role or capability. Keep official wording and ambiguities in `description`, with `sourceUrl` and the page/section reference in the description or legacy `partnerRequirements`. Stable need IDs survive edits. Preserve old free-text requirements during conversion. For different proposal rounds, include the round ID in the need title/description and use unambiguous IDs; the partner collection belongs to the funding record, not automatically to one application round.

1. Read all **accessible** organisation and person records with pagination, including rich profiles, top-level tags, linked organisations/sites, existing relationships, documents and evidence where permitted. Do not assume the first page or visible suggestions cover the entire network. If the record cap, permissions or missing evidence limit coverage, say so.
2. Use the interface's shared-tag suggestions to find obvious starting points. Exact tags are compared without case differences; displayed matches are explanations, not eligibility scores. No shared tag is not proof of a poor match.
3. Assess candidates beyond tags using verified expertise, services, facilities, country/legal type, relevant projects, available capacity, interests and constraints. For each requirement, record suitable candidates, actual supporting evidence, gaps and questions for the human. Public research can help verify a candidate within the assigned task, but never invent commitments, access to facilities, staff availability or prior awards.
4. Link existing stakeholder IDs in `partnerAssignments`. Use `suggested` or `shortlisted` while researching. Set `confirmed` only from a real human-confirmed agreement with evidence recorded; it is not an automatic consequence of a tag match or saved plan. A declined candidate remains in the history. Check `doNotContact`, confidentiality and other constraints before even preparing an outreach draft.
5. If no suitable existing stakeholder is found, record the gap and a human decision task. An authorised research task may add a new evidence-backed stakeholder, clearly marked unverified where appropriate. It must not manufacture a partner to fill a counter.

The app's coverage count is a count of **distinct confirmed stakeholder records per need**, compared with `minimumCount`. A person and their employing organisation are two records but not automatically two eligible independent consortium members. The human/agent must check legal independence and programme rules separately. Covering every required role does not certify consortium eligibility, capacity, commitment documents or overall submission readiness.

## Allocate responsibilities

For each assignment, write a specific role, proposed work plan and deliverables. Explain who contributes what, dependencies, inputs needed from the applicant, acceptance evidence and unresolved assumptions. Keep estimated partner budget/effort separate from the application's total requested grant and actual receipts. Use `null` or leave money unknown until justified; do not turn a partner cost estimate into awarded funding.

Create real `task` records for actionable work, with owners/assignees, `startAt`, `dueAt`, completion and `relatedId`/`relatedIds` linking the funding and stakeholder. Then place their server IDs in the assignment's `taskIds`. A prose work plan does not create tasks, Calendar events or Deck cards. Existing task/Calendar/Deck workflows supply dates and synchronization; do not maintain a second schedule inside an assignment. Store detailed work-package tables, partner budgets, evidence matrices and outreach drafts in the funding document workspace and link them through its checklist where required.

Leave a short partner handoff for the human: requirement, suggested organisation/person, reasons and evidence, missing information, proposed responsibilities/budget, actual next dates and any prepared draft. **The human sends all outreach and confirms commitments.** Never use a Mail connector, `mailto:` composer, SMTP, Calendar invitation or external automation to bypass this rule. Keep partner confirmation, signature and declaration tasks open until their actual evidence exists.

## Structured partner fields

Use the installed schema/import dictionary for the exact CSV column names. API values below belong under a funding record's `data`; record updates still require the complete editable record and current revision.

| Collection | Fields and limits |
| --- | --- |
| `partnerNeeds[]` (up to 50) | Stable `id` (64 characters); required `title` (180); `description` (4,000); `tags`, `organizationTypes`, `countries` (each at most 30 strings of 100 characters); `minimumCount` (integer 1–100, default 1); `required` (boolean, default true); `sourceUrl` (safe URL, 2,048 characters). Preserve server-normalised IDs after the first write. |
| `partnerAssignments[]` (up to 200) | Stable `id`; required `needId` from this funding's needs; required `stakeholderId` referring to an accessible organisation/person. Exactly one assignment for each need/stakeholder pair; the same stakeholder may have assignments for different needs. |
| Assignment assessment | `status`: `suggested` (default), `shortlisted`, `confirmed`, `declined`; `role` (180); `matchReason`, `evidence`, `notes` (each 8,000). Evidence should identify the actual source, check date and remaining uncertainty. |
| Assignment plan | `workPlan`, `deliverables` (each 8,000); `budgetAmount` (0–1,000,000,000,000 or null), uppercase three-letter `currency` required if budget is supplied; `effortDays` (0–100,000 or null); `taskIds` (up to 100 accessible task IDs). These are estimates, not financial ledger entries. |

Deleting a need requires deliberately handling its assignments in the same revisioned update. Do not silently drop partner history or reassign work to another need. Link IDs are permission checked, including imported references; do not broaden visibility to make a partner association succeed. The whole-record 128 KiB limit still applies even when individual collection/field limits are larger. Store substantial supporting plans and evidence in Files.

For example, after resolving real stakeholder/task IDs, a need can use `id: "pilot-operator"`, title `"Document workflow pilot partner"`, tags `["Document workflows", "User research"]`, `minimumCount: 1`, `required: true`, and the actual official source URL. Its assignment references that `needId` and the existing stakeholder, uses `status: "shortlisted"`, explains the evidence in `matchReason`/`evidence`, describes the planned pilot in `workPlan`, and references actual work records in `taskIds`. A screenshot, generated plan or shared tag must not advance this to `confirmed` by itself.

## Assess and hand off

Create a comparison file with one row per need/candidate: canonical stakeholder ID, exact capability evidence, legal/country eligibility evidence, capacity status, prior relationship, relevant product/project, conflicts, intellectual-property/data constraints, estimated contribution, missing facts, decision owner and next action. Use evidence from accessible documents as well as tags; a missing field is a research gap, not a negative fact.

Check existing partnership agreements and confidentiality before reusing a CV, project description or technical specification in another proposal. Record proposed work packages, tasks, dependencies, deliverables, measurable acceptance criteria, effort and budget assumptions. Only the human can commit a partner, approve its budget/signature, or send an invitation. Keep a draft outreach file in the correct restricted folder if requested; never create a scheduled email or external notification as a workaround.

For absent capabilities, produce a bounded public research shortlist and a human decision task. An authorized autonomous discovery run may create evidence-backed suggested contacts in scope, but it does not make those people partners. Preserve declines and do-not-contact constraints in subsequent matching runs.
