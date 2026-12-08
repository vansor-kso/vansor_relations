# Funding Gantt integration

The Relations Funding workspace embeds **Frappe Gantt 1.2.2**, the same open-source
chart engine used by Nextcloud Deck. The dependency is bundled in the native-app
build inputs and served locally with the app; the browser loads no chart CDN.

Nextcloud Deck 1.19.0 in the review installation already includes its own Gantt
view. Relations retains the existing permission-checked Deck card connection so
selected work can be managed on a real Deck board as well. The Relations chart
reads the canonical Relations records. It does not pretend to be Deck's board
screen or silently copy every opportunity into Deck.

## Source and licence evidence

- Official Nextcloud announcement, 22 June 2026:
  <https://nextcloud.com/blog/nextcloud-deck-kanban-board-gantt-chart-app-for-teams/>
- Deck's maintained dependency declaration:
  <https://github.com/nextcloud/deck/blob/main/package.json>
- Deck chart component:
  <https://github.com/nextcloud/deck/blob/main/src/components/board/GanttView.vue>
- Frappe Gantt source and usage documentation:
  <https://github.com/frappe/gantt>
- Frappe Gantt licence:
  <https://github.com/frappe/gantt/blob/master/license.txt>

The installed official Deck 1.19.0 source map also contains
`src/components/board/GanttView.vue`, which imports `frappe-gantt`. That Deck
component is copyright Nextcloud GmbH and contributors (2026), under
AGPL-3.0-or-later. Relations implements its own adapter and does not copy that
component. Frappe Gantt is MIT licensed, copyright Frappe Technologies Pvt. Ltd.
(2024). The build's third-party notices must include the installed package's
`license.txt`; `scripts/native-notices.mjs` handles bundled dependency licences.

## What the chart means

- **A bar** is a saved start/end work period. Selecting a year clips the drawing
  to that year; the schedule list retains the original full dates.
- **A solid diamond** is a confirmed deadline or a saved work obligation.
- **An outlined diamond / dashed bar** is an explicit plan or provisional date.
- **A month window** is an estimated period, visibly labelled as such. Rendering
  the entire month does not create an exact deadline or a Calendar event.
- **Awaiting an exact date** contains rolling programmes, portals, unannounced
  calls and records with no schedule. These rows remain accessible and editable.

Structured funding phases are authoritative when present, preventing the
summary deadline from duplicating the same event. Each phase keeps its stable
identifier, status and original date wording. A single deadline is drawn as a
diamond, not a fictional application duration.

Connected work follows canonical links between funding, initiatives, projects,
tasks and related work; it does not pull in unrelated projects merely because
they share a funder. An explicit option can include all accessible workspace
work. Permissions are enforced by the same API as the other Relations views.

## Interaction and performance

Users can change month/week/day scale, year and certainty filter, open any row,
and edit its record. The chart does not support drag-to-change funder deadlines;
changes use the validated record form. SVG rows have keyboard actions and a
full schedule list is available. Timeline pages contain at most 100 entries,
with a visible count and pagination; undated entries use a separate expandable
list. No data is discarded by these display limits.

The pinned Frappe version renders SVG labels through `innerHTML`, so the adapter
escapes every user-supplied label and encodes identifiers. Its default editing
bindings retain an anonymous document mouseup listener even in read-only mode.
`ReadonlyGantt` omits that editing-only method, avoiding stale listeners when
switching tabs or filters. It does not patch the global library prototype.

The npm package export map omits a public CSS subpath. The component imports the
installed local stylesheet by its fixed relative path; the CSS is included in
the app build and not fetched externally at runtime.

## Verification

`web/tests/funding-timeline.test.mjs` covers impossible dates, leap years,
authoritative multi-phase deadlines, unknown/rolling dates, month windows,
planned periods, transitive connections, archive visibility, SVG escaping and
cross-year drawing without source-date mutation. Native browser acceptance
must additionally confirm scale controls, record selection and schedule display.
