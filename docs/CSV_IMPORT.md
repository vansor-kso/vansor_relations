# Guided CSV, TSV and JSON imports

Open **Import records** from the directory or workspace settings. The wizard
creates records through the authenticated Nextcloud import API. It never updates
or overwrites an existing record.

## 1. Upload

Choose a UTF-8 `.csv`, `.tsv` or `.json` file. Spreadsheet exports with a UTF-8 BOM,
quoted commas, escaped quotes and multiline notes are supported. Comma, semicolon
and tab delimiters are detected automatically; the next step also offers a manual
choice. If a spreadsheet uses a legacy encoding, export it again as **CSV UTF-8**.

Files are limited to **2 MiB**, **1,000 source rows** and **128 columns**. The final
import must also fit **1,000 records and a 2 MiB JSON batch**. Separate location
records count toward this total, so 600 organisations each with an address would
create 1,200 records and must be split into smaller batches.

The upload step offers downloadable templates for every supported record kind.
Template examples are fictional. References marked `REPLACE WITH…` must be
replaced with accessible records in the workspace or valid source IDs from the
same file.

## 2. Map columns

Choose a default record kind. A mapped `kind` column can override that default on
individual rows, allowing an organisation, its people and its locations to be
imported together.

Suggestions recognise common headings without requiring exact letter case, for
example:

| Spreadsheet heading | Suggested field |
| --- | --- |
| Company / Company name | Name for an organisation spreadsheet |
| Full name / Contact name | Name |
| First name / Last name | Person fields; together they can supply the name |
| E-mail / Email address / Main email | Email |
| Telephone / Mobile / Phone number | Phone |
| Notes / Details / About | Description |
| Importance | Priority |
| Organisation / Company on a person spreadsheet | Linked organisation |
| Lat / Lng / Lon | Location coordinates |
| CVR / Registration number | Registration ID |
| Due date / Deadline | Follow-up due date |

Review every mapping. For each column you can select a recognised field, keep it
as a **custom value**, or explicitly **ignore** it. Unfamiliar columns default to
custom values so information is visible instead of silently discarded. Existing
workspace custom-field definitions supply their key and type. Mapping two columns
to the same target produces an error; rename one custom value or ignore a column.

Ownership, workspace, user-grant, assignment and audit metadata are ignored by
default and are never accepted as authority. Changing the delimiter or default
kind rebuilds suggestions, so review the mapping again afterward.

### Value formats

- Use `|` or `;` between roles, tags and list values, for example
  `Customer|Partner` or `Education;Research`.
- Use dates such as `2026-12-07`. Ambiguous dates such as `12/07/2026` are rejected
  instead of being interpreted in the wrong locale. ISO timestamps are accepted
  where the backend field permits them.
- Use decimal numbers without currency symbols or thousands separators. Decimal
  dots and decimal commas are accepted. In a comma-delimited file, a decimal comma
  must be inside a quoted field; semicolon files commonly avoid that ambiguity.
- Use `true`/`false`, `yes`/`no` or `1`/`0` for booleans.
- Select values are matched without requiring exact case, but must be an available
  option. Server validation still checks field length, ranges, emails, URLs,
  required fields and record-specific rules.

### Detailed information and custom values

The importer offers the same field definitions as the editor: legal and registry
details, contact information, notes, typed dates, relationships, location details
and each workflow's fields. Additional columns can be retained as custom text.
When a matching workspace definition exists, numbers, booleans, dates and select
values follow its type. Custom-value names must fit 64 UTF-8 bytes and pass the
safe-key checks. A file can contain Unicode names and notes.

### Addresses create canonical locations

An organisation or person row may include `locationName`, `address`, `city`,
`country`, `region`, `latitude`, `longitude`, `locationType` and `precision`.
Address/city/country/coordinate information creates a **separate Location record**
linked to that organisation or person. The organisation does not acquire a second,
competing copy of the map coordinates. A location can have an address without
coordinates; both coordinates must be present to place it on the map. Numeric
zero is a valid coordinate and is not treated as missing.

No uploaded address is sent to a tile provider or geocoding service. The review
shows how many additional linked locations will be created.

### Linking records

A reference field accepts, in this order:

1. A source ID from another selected record in the file.
2. An accessible existing record's exact ID.
3. A case-insensitive exact, unique name or email among eligible records.

There is no fuzzy name matching. Two matching organisations produce an ambiguity
error; use an ID to select the intended one. A person cannot substitute for a
required organisation link, and self-references are rejected. An explicit UUID
that is not in the currently loaded directory is sent to the server for access
validation; this is not permission to access an unavailable record.

For example, the following file creates a connected organisation and contact:

```csv
id,kind,name,organizationId,email
source-org,organization,Fictional Research,,office@example.invalid
source-person,person,Åsa Example,source-org,asa@example.invalid
```

Source IDs are import identifiers, not requests to preserve or replace database
IDs. The server assigns new identities and remaps links inside the batch.

## 3. Review

The summary distinguishes source rows, selected new records, skipped source rows
and rows needing attention. The on-screen sample shows the first eight selected
records. **Download full mapped preview** exports every selected field as JSON
for a complete inspection before saving.

### Possible duplicates

The wizard checks same-kind records for matching source IDs, exact names, emails
or organisation registration IDs. It compares with the accessible directory
snapshot and earlier source rows. It does not declare two records identical just
because they share a website. Same-name records can be legitimate, so these are
warnings requiring a review choice:

- **Skip this source row** is the default. Its generated location is also skipped.
- **Create a separate record** creates a new identity and never updates the match.

When a skipped row has exactly one existing match, references to its source ID
can link to that existing record. When an earlier imported row is retained, later
duplicate rows can link to that retained identity. Ambiguous matches are not
silently chosen. If excluding or skipping a row breaks another row's reference,
the dependent row is reported for attention.

The checks cover the accessible records currently loaded. A partly loaded
directory produces a visible warning. Records created concurrently after this
snapshot may not be detected as duplicates; the transaction still creates new
records and never overwrites the existing ones.

### Errors and rejected-row reports

Malformed data rows retain their physical CSV line numbers, including after
multiline notes. Backend errors for a generated location map back to the original
spreadsheet row. JSON errors use the record number.

Fix the file/mapping, or choose **Exclude rows with errors**. Exclusion is explicit
and applies to that whole source row, including its generated location. The
selection is validated again, including dependent links. **Restore excluded rows**
allows another review without re-uploading.

**Download rejected-row report** contains every affected source row, its original
values and the rejection/skip reasons. Formula-like values are prefixed with an
apostrophe in downloaded CSV reports so spreadsheet programs do not activate
them. This protection affects the report, not the uploaded source values.

## 4. Import

Only a fully valid selected batch can be confirmed. The wizard performs another
server preview, then calls the existing create-only import commit endpoint. The
server revalidates the batch and applies its permission and transaction rules.
The UI shows the actual operation state rather than a fabricated percentage.

The completion screen confirms the number created and offers the skipped-row
report. **Done** refreshes the directory.

If the connection ends before the result is confirmed, the wizard prevents a
blind retry: the server might already have committed the batch. **Close and
refresh**, inspect the workspace, and then decide whether another import is
needed. Changing workspaces invalidates the current preview.

## JSON transfers

JSON accepts either an array of records or an object containing `records`.
It retains the existing graph-transfer behavior: source IDs and business links
are remapped to fresh identities. Imported records belong to the importing user;
earlier workspace IDs, owners, assignments, grants, audit timestamps and revisions
do not carry authority. Restricted records remain restricted to the importing
owner. Nextcloud file IDs are instance-specific and remain provenance through the
server import logic rather than silently granting file access.

This is a business-record transfer, not a full Nextcloud backup. Files, accounts,
workspace configuration and complete audit history need the server backup/restore
workflow.

## Review fixtures and verification

The source includes these fictional upload fixtures:

- `tests/browser-fixtures/relations-import-review.csv`: the native browser
  fixture combining linked stakeholders, Unicode, duplicate/error review, custom
  details and two mapped locations. Five source rows produce five valid records
  after skipping/excluding the two problematic source rows.
- `tests/fixtures/import/partners-semicolon.csv`: Unicode company names, common
  aliases, multiline notes, decimal commas and linked locations; three source
  rows create six records.
- `tests/fixtures/import/linked-records.csv`: one organisation, one person and one
  location, connected by source IDs inside the same file.
- `tests/fixtures/import/rows-needing-attention.csv`: a possible duplicate,
  malformed coordinates, an invalid email and an extra cell for rejection review.

Focused automated checks cover delimiter/quote handling, bounds, mapping
collisions, typed custom values, graph resolution, ambiguous links, duplicate
choices, source IDs, authority sanitization, reactive state, generated locations,
reports and all per-kind templates. Existing parser tests remain compatible.
Run:

```bash
node --test web/tests/import.test.mjs web/tests/model.test.mjs
```

The implementation is in `web/lib/import/`, with the UI in
`web/components/ImportDialog.vue`. Validate the complete native import flow on a
disposable Nextcloud instance: linked records, detailed values, duplicate skips,
mixed-kind reference remapping, source-line errors and explicit quarantine.
Browser file selection, mapping, downloads and the final commit require separate
browser acceptance. Record the source revision, runtime and actual results.

To run the API suite against a disposable fixture:

```bash
python tests/native-integration/csv-import.py \
  --server-root /path/to/disposable-nextcloud \
  --credentials /path/to/private-test-credentials.json \
  --php /path/to/php --port 8766 \
  --report /path/to/review-output/native-csv-report.json
```
