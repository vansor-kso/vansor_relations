# Changelog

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
**Fresh ordinary Store installation and production update acceptance remain
pending.** See [verification](docs/VERIFICATION.md) and
[release status](docs/release-status.json).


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
