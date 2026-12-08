# Funding applications and actual receipts

One funding record describes an opportunity or programme. Its `data.applications` array records separate proposals, rounds or submissions. This prevents a second submission from overwriting the first decision or mixing advertised grant limits with money actually requested or received.

## Explicit decisions and amounts

Each application has a stable `id`, a required `name`, and an explicit `status`: `draft`, `submitted`, `awarded`, `rejected` or `withdrawn`. Dates for submission, an expected decision and the actual decision can be supplied separately. Unknown historical dates stay blank. A decision is saved by an authorised user; email matching and Calendar synchronisation never change it.

`requestedAmount` and `awardedAmount` are optional finite numbers from 0 to 1,000,000,000,000. Null means unknown; zero is a known value. A three-letter uppercase currency code is required whenever either amount or any payment exists. Each payment needs a stable ID, an actual amount and `receivedAt`; a reference and notes are optional. Payment amounts use their application's currency. There is no currency conversion.

The financial summary uses these applications:

| Measure | Calculation |
| --- | --- |
| Applied for | Known requested amounts of applications with a submission date or submitted, awarded, rejected or withdrawn status. Each application counts once. |
| Awarded | Known award amounts of applications explicitly marked awarded. |
| Received | Actual receipt entries, regardless of a later application status change. |
| Awaiting decision | Known requested amounts of applications currently submitted. |
| Not awarded | Known requested amounts of applications explicitly rejected. |
| Award still to receive | For each awarded application with a known award, the greater of zero and award minus receipts. |

Amounts are grouped by currency, with counts of unknown amounts displayed independently. No cross-currency total is produced. Financial history includes archived or cancelled opportunities unless records are deleted or explicitly filtered out by the caller. Normal record access checks apply before records reach the summary.

Legacy funding stages such as submitted or awarded remain visible. If an opportunity has such a stage and no application rows, it is classified as **history to complete**, not **not applied**. Its advertised maximum is never counted as a request, award or receipt. A draft opportunity remains visible without any application rows.

## Deadlines remain independent

Every application can have up to 100 named dates using the existing canonical scheduled-date structure: `id`, `label`, `dueAt`, `category`, `notes` and `completed`. These support proposal reviews, reporting, agreements, project deliverables and other obligations after an award. Dates appear in the shared deadlines overview, funding filters, related stakeholder map filters and Gantt.

An award or submission does not complete named dates or programme phases. Users mark each obligation complete independently. An expected-decision date becomes completed when its application is awarded, rejected or withdrawn. Marking the whole record completed or done still completes its obligations; archived and cancelled records leave active deadline views.

When the existing Calendar integration is configured, expected-decision and named application dates use stable keys:

```text
application:<application-id>:decision
application:<application-id>:date:<date-id>
```

Editing a label, reordering applications or reordering dates preserves event identity. A Calendar date moved by the user pulls back into the corresponding nested field; it cannot change the award decision, amounts or another round's date. Private record labels remain redacted in outbound Calendar events. Generated events never create invitations. Deck's next-date selection also considers unfinished application obligations.

## CSV and agent imports

Use the `applications` column in funding CSV templates, containing a quoted JSON array. The downloadable contract describes every nested field and limit. Both starter and full funding templates contain a clearly fictional draft example. Application IDs are scoped to their funding record; named-date and receipt IDs are scoped to the application. Retain them when editing a saved record.

```json
[
  {
    "id": "round-2027",
    "name": "2027 demonstration proposal",
    "status": "submitted",
    "reference": "EXAMPLE-001",
    "currency": "EUR",
    "requestedAmount": 50000,
    "submittedAt": "2027-02-01",
    "decisionExpectedAt": "2027-04-15",
    "awardedAmount": null,
    "scheduledDates": [
      {
        "id": "follow-up",
        "label": "Check decision timetable",
        "dueAt": "2027-04-16",
        "category": "follow-up",
        "completed": false
      }
    ],
    "payments": []
  }
]
```

There are at most 50 applications per opportunity and 100 payments and named dates per application. The whole record remains bounded at 128 KiB after normalisation, so maximum entry counts do not guarantee that all maximum-length notes fit together. Import previews reject duplicate identities, invalid money, impossible dates and unsupported metadata. CSV remains create-only with user review; it does not overwrite existing records or activate transferred account and integration identities.

All record kinds also expose `mailAddresses`, `mailDomains`, `mailTrackingEnabled` and `mailIncludeContactAddresses` in full templates. Address and domain lists accept semicolons, pipes or commas; quote any comma-containing cell when using comma-delimited CSV. These import match rules only, never mailbox credentials or account IDs. The user chooses accessible Nextcloud Mail accounts in the application.
