# Work, dates and derived Gantt views

Read for tasks, project schedules, delivery obligations or any deadline change. For work-package planning and execution use project-delivery as well.

Use Work → Assigned to to see your own open tasks, those assigned to a particular member or tasks with no assignee. Filter by deadline, then select Assign, Schedule or Done. An unassigned task can still have a record owner. A timed deadline is overdue once its instant has passed. An all-day deadline remains open through its local date.

Work's selector groups Tasks, Deadlines, Projects, Opportunities, Documents, Agreements, Activity, Connections, and Deck & Calendar. Use the record kind appropriate to the business fact:

| Work record | Fields to fill and keep current |
| --- | --- |
| Task | `relatedId` / `relatedIds`, `description`, `startAt`, `dueAt`, `endAt`, `assigneeId` / `assigneeIds`, `category`, `estimatedMinutes`, `outcome`, `completedAt`; top-level status/owner/tags. A deadline alone is not proof of completion. |
| Project | `projectCode`, `description`, `startAt`, `endAt`, `budget`, `currency`, `deliveryStatus`, `nextStep`, `milestones` and related IDs. Milestones use stable `id`, `name`, `dueAt`, `done`. |
| Commercial opportunity | `organizationId`, `stage`, `amount`, `currency`, `probability`, `expectedCloseAt`, `productOrService`, `nextStep`, `lossReason`, evidence and related work. Stages are `lead`, `qualified`, `discovery`, `proposal`, `negotiation`, `won`, `lost`. This is not a funding application. |
| Agreement | `organizationId`, `agreementType`, `agreementNumber`, `signedAt`, `startAt`, `endAt`, `renewalAt`, `noticeDays`, `autoRenew`, amount/currency, obligations and `documentId`. Keep cancellation and renewal obligations active. |
| Document reference | Accessible local `fileId` and/or safe HTTP(S) `url`, `documentType`, `version`, `confidentiality`, `expiresAt`, related IDs. A linked file ID is server-local and still subject to Files permissions. |
| Activity / interaction | `occurredAt`, `channel`, `completed`, `summary`, `outcome`, `nextStep`, `actionItems`, related IDs. Channel is `meeting`, `call`, `email`, `visit` or `note`; a note is not a completed contact. |
| Connection | A `relationship` record as described under Stakeholders; no duplicate link database. |

Use ISO dates (`YYYY-MM-DD`) for all-day deadlines. Supported timed dates require an explicit offset or `Z`. Never use a timezone-free timestamp or invent a day for a vague month. Stable IDs are required when editing nested `scheduledDates`, milestones, funding phases, applications or payments. Preserve existing IDs through renaming/reordering; replacing IDs can create new Calendar identities.

**Named dates** are supported on organisations, people, opportunities, projects, agreements, documents, funding and initiatives. Each is `{id,label,dueAt,category,notes,completed}`, with category `meeting`, `proposal`, `follow-up`, `decision`, `delivery`, `review` or `other`. Use linked task records for independently assigned work, not an unsupported assignee field on a named date.

**Gantt and deadline views are derived.** Funding Gantt reads funding phases, planned periods, application dates and optionally related work. Products Roadmap reads the selected products' planned periods, decision dates and named dates. Work → Deadlines covers dated obligations across record kinds, including project milestones, agreement notice dates and document expiry. Related-work selection follows explicit links; sharing an organisation does not automatically make every task part of the same funding plan. The chart is read-only: change source records to change the chart. Undated items remain in Not scheduled yet / unknown lists; do not assign arbitrary duration. A chart window is not a due date or a dependency engine.

For an update to be complete, re-read the changed record, check its links, preserve other obligations, and inspect the derived view with relevant date/year/filter scope. An award or submission does not complete reporting, agreement, delivery or payment work. Archiving or cancelling a record removes it from active schedule views; do so only when that is the intended lifecycle.

## Operational completion

A task is complete only when its acceptance evidence exists; a Calendar or Deck synchronization success proves only that the connector state was synchronized. Keep human decisions and signatures open until the responsible person acts. Use canonical task assignee IDs from the workspace, not a person's contact email as a Nextcloud user ID.

Dependencies and critical-path calculations may be maintained in the project work-package file. The app's read-only Gantt is not a dependency scheduler: if analysis changes a date, explicitly update the correct source task/milestone and synchronize its connected event/card. Never overwrite an official external deadline just because a planned task slips.
