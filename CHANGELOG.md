# Changelog

## 0.1.8

- Keep titles readable next to search. On phones, wrap record navigation and keep file settings within the screen.
- Show only available work integrations. Tasks remain usable when Deck is disabled.
- Add choices for product diagrams, clearer application navigation and a section-by-section guide to moving document folders.
- Check desktop and mobile layouts against the native Nextcloud shell.

## 0.1.7

- Open an opportunity from the list or expand its map panel. Review the funding range, dates, documents, checklist and linked correspondence together.
- Browse each Overview list independently. Use the phone map, choose a location and filter the stakeholder charts.
- Follow a product through the roadmap and explore its links to other work from the full product or idea page.
- Filter Work by assignee or deadline. Assign a task to several people and adjust a timed deadline in 15-minute or hourly steps.
- Check the upgrade from the signed 0.1.4 app and the earlier alpha fixture, including recovery of records and Files.

## 0.1.5 — source candidate, 12 December 2026

- Publish the tested package to the Nextcloud App Store in one manual GitHub Actions run. Check for missing configuration before running the full matrix.
- Use option-safe random passwords for new Docker fixtures, wait for PostgreSQL over TCP, and save redacted diagnostics before cleanup.
- Fix the duplicate heading in standalone review, mobile map results and an error when leaving a resizing map. Read the review version from the shared app version.

- Rename the app to VANSOR Workspace and Funding to Funding and Opportunities; keep `vansor_relations` and existing integration identities.
- Open funding and product records on full pages with documents, related mail, details, per-opportunity Gantt charts and editable dates. Keep Map selections in side panels.
- Add white, yellow, green and red preparation states to document checklists, separate from file presence and current-version review.
- Add pagination to Next Actions and Coming Up, more map filters, safer hover presentation and a coordinate picker for stakeholder locations.
- Add interactive stakeholder charts and product diagrams for TRL, commercial assumptions, weighted priorities and explicit connections.
- Make roadmap stage cards filter the timeline and permit stage editing; collect schedule fields in Dates & milestones.
- Improve Work shortcuts and Calendar/Deck synchronization controls; remove the More Tools navigation section.
- Add previewed, resumable section-folder migration with restricted-record exclusions, native Files permission checks and a durable journal.
- Add manual GitHub and GitLab signing/publication pipelines, exact-asset checks, official Store installation acceptance, and redacted Docker startup diagnostics.
- Extend the installed API/agent contract to 7, preserve checklist preparation states in imports, and refresh the bundled operator guides.
- Second audit: keep newly saved funding and assessments in their correct full-page/Map context; use one roadmap stage filter; add direct Schedule/Documents navigation with lazy document loading and distinct Gantt control IDs.
- Keep map markers and offline geography in the visible world copy, fit nearby locations across the date line, and support keyboard selection in the location picker without changing stored coordinate precision.
- Keep Settings, file uploads and Mail drafts tied to their originating record/workspace; serialize repeated saves and restores; preserve unrelated refreshed Settings values.
- Allow stopping a running folder migration after the current move; preserve timed application obligations and completed-record schedule state. Checklist labels are Not started, Underway, Done and Cannot be done.
- Make piped GitHub test failures fail their jobs and retain GitLab native companion evidence. Additional local native PostgreSQL API/access acceptance passed.

- Add one GitLab release request that prepares the version/tag, follows its exact tagged pipeline, and optionally completes a verified AIO backup/app update.
- Require PHP 8.3/8.4/8.5, SQLite/PostgreSQL/MariaDB, companion/lifecycle, real Docker and desktop/mobile Chromium gates before publication.
- Bind the signed artifact to the tested unsigned bytes and source report; capture the previous signed release before publication for repeatable ordinary Store upgrade/restore acceptance.
- Add bounded, redacted host commands, durable deployment recovery journals, exact AIO startup-profile checks and reports that reject incomplete or mismatched release evidence.
- Document one-time credentials/runners and the full release, retry and recovery procedure in `docs/FULL_UPDATE.md`.

This candidate is unsigned and unpublished. Local verification and remaining
release gates are recorded in [the handoff](docs/WORKSPACE_0.1.5.md) and
[release status](docs/release-status.json). Historical evidence below does not
certify the candidate.

## 0.1.4 — 8 December 2026

- Organize Settings into Connections, Appearance, Workspace & data, and Updates & help, with accessible keyboard navigation and retained drafts.
- Preview and prepare missing section folders below a selected Nextcloud folder; preserve existing connections and recover safely after interrupted setup.
- Add independent Calendar and Deck connection checks/saves, personal destination creation and direct native Mail setup/reconnection guidance.
- Accept common safe SVG editor exports by preparing passive SVG attributes, and convert supported JPEG/WebP/PNG uploads locally to the saved PNG format.
- Show a logo preview and verify saved appearance by reading it back; preserve the original uploaded file.
- Add an administrator-only check for the Relations version offered by Nextcloud, with an app-specific native update link.
- Add dynamic workspace grants for existing Nextcloud groups and Teams, alongside individual access, with clear roles and independent companion-app sharing.
- Keep integration, Deck and Calendar lock keys within Nextcloud’s 64-character database limit for MariaDB and PostgreSQL.

API contract 6. Published as a signed stable release on
[GitHub](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4) and in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations).
The immutable `v0.1.4` source is `cb70bf938cb948588c14fa149968a57e95aa9601`.
All eight [exact-source CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48170491759)
passed, including the MariaDB and PostgreSQL checks after the
[preserved initial failure](docs/verification/native-ci-0.1.4-initial.json).
The signed package preserves all 243 reviewed runtime files and adds only its
file-integrity signature. The public download matches the verified archive.
**Fresh ordinary Store installation and scoped production update acceptance
subsequently passed.** See [verification](docs/VERIFICATION.md) and
[the historical release receipt](docs/verification/release-status-0.1.4.json).


## 0.1.3 — 8 December 2026

- Prefer Nextcloud's canonical `OC-ETag` response header for Calendar event updates to avoid false conflicts when a reverse proxy changes `ETag`.
- Preserve conditional update checks and protection against overwriting events changed outside Relations.

Published as a signed stable release for Nextcloud 35 on
[GitHub](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.3) and in
the [Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations).
The immutable source tag `v0.1.3` identifies commit
`871fdd150b3de7710ff9151191826c5f4bae0234`.

All eight [native CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48135807662)
passed for this exact source. All 236 unsigned runtime files match the signed
package; signing adds only `appinfo/signature.json`. The
[corrected Store verification run](https://github.com/vansor-kso/vansor_relations/actions/runs/48144271755)
installed `0.1.3` on Nextcloud 35.0.3 and passed exact package, trusted integrity
and authenticated empty-workspace checks. The
[initial failed attempt](docs/verification/appstore-install-0.1.3-initial.json)
remains preserved; the readiness check now uses Nextcloud's own selected release.
The subsequent normal Apps update and
[scoped live acceptance](docs/verification/live-acceptance-0.1.3.json) passed,
including the previously conflicted Calendar event, incoming date edits and
generated-event removal. Existing connections were retained and acceptance
fixtures were cleaned up recoverably.
See [verification](docs/VERIFICATION.md) for the recorded scope.

## 0.1.2 — 8 December 2026

- Correct native and standalone review labels in the release-information panel.
- Report signing and App Store publication as unverified in local bootstrap metadata.
- Preserve existing records and the immutable published 0.1.1 package.

Published as a stable release for Nextcloud 35 in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations) and on
[GitHub](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.2).
The immutable source tag `v0.1.2` identifies commit
`a6dda3873d12b2dfe257f90df51e55a9aac91cf9`.

All eight [native CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48105744232)
passed. The exact signed package also passed a manual installation, trusted
integrity and an authenticated empty-workspace/readiness check on disposable
Nextcloud 35.0.3. The subsequent
[official Store installation run](https://github.com/vansor-kso/vansor_relations/actions/runs/48108922242)
also passed for the exact `0.1.2` package. Its historical
[installation report](docs/verification/appstore-install-0.1.2.json) is preserved.

## Published 0.1.1

Stable **0.1.1** was published on **8 December 2026** in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations) for Nextcloud 35.

Use the [0.1.1 GitHub release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.1),
its checksums, verification report and corresponding source tag for exact
artifact identity. See [release status](docs/release-status.json) and
[release instructions](docs/RELEASE.md) for the recorded checks and future release process.

The 0.1.1 package is built from commit
`90b9847502e6ea5522470ac5ec1eab99216e99a1`, tagged `v0.1.1`. Later documentation
updates record publication evidence; they do not replace that tag or its assets.

See the [native app changelog](nextcloud/vansor_relations/CHANGELOG.md) for the
packaged application changes.
