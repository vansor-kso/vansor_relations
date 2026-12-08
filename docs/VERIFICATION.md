# Release verification

**VANSOR Relations 0.1.2**

Verification applies to an exact source commit and its package bytes. Use the
completed [native CI run](https://github.com/vansor-kso/vansor_relations/actions/runs/48105744232)
and the package report attached to the
[0.1.2 GitHub release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.2).
[release-status.json](release-status.json) records the current dated state.

## Recorded results for 0.1.2

Published on **8 December 2026** in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations), on the
stable channel for Nextcloud 35. The immutable source tag is `v0.1.2`, at commit
`a6dda3873d12b2dfe257f90df51e55a9aac91cf9`. Later documentation changes record the
publication outcome without changing the released source or archive.

| Check | Recorded result |
| --- | --- |
| Exact-source CI | All eight jobs passed: PHP 8.3/8.4/8.5 with SQLite, PostgreSQL, MariaDB, companion integrations, upgrade/restore, and Docker persistence/cron checks. The native HTTP suites include 20 checks against this source. |
| Public contents | Source and package review passed. A fresh workspace contains no business or personal records; optional demo content is fictional. |
| Signing | Official Nextcloud certificate and matching protected key verified. Trusted file integrity, the SHA-512 archive signature and app-ID registration proof passed independent verification. |
| Package identity | The unsigned candidate matches the independently downloaded artifact from the exact-source CI run. Signing preserved all 236 runtime files and added only `appinfo/signature.json`. |
| Exact signed package | Manual installation passed on disposable Nextcloud 35.0.3. Trusted integrity passed before enabling, after enabling and after an authenticated page/bootstrap/records check. The app started and remained at zero records; bootstrap returned version 0.1.2, stable channel and explicit unknown signing/publication metadata. The 20-check suite belongs to the source CI evidence and was not rerun on this manual installation. |
| GitHub distribution | The stable release and all six checked assets are public. An anonymous archive download matched the verified signed candidate byte for byte; the attached package report and checksum record its identity. |
| App Store | Registration and stable 0.1.2 publication succeeded. The public listing identifies Nextcloud 35 compatibility. |
| Official Store discovery and installation | Passed on fresh disposable Nextcloud 35.0.3 through ordinary `occ app:install vansor_relations`. The official catalogue supplied stable 0.1.2; all 237 installed files matched the signed archive. Trusted integrity passed before and after an authenticated app-page/bootstrap/records check. The page returned HTTP 200, native bootstrap returned version 0.1.2, and the workspace started and remained at zero records. No manual app copy, custom Store endpoint, forced compatibility or unstable channel was used. |

The installable archive is `vansor_relations-0.1.2-signed.tar.gz`:

- SHA-256: `42b9a1638f7b2eac3822860a5866685c70aa3c7d5fa697e9eb49831ad36e56ee`
- Size: 1,381,882 bytes
- Runtime files: 237, including `appinfo/signature.json`

The initial [0.1.1 Store installation attempt](https://github.com/vansor-kso/vansor_relations/actions/runs/48104820351)
stopped because the app was absent from the catalogue. This does not invalidate
the manual signed-package check, and that check does not establish Store installation.

The [0.1.2 Store installation run](https://github.com/vansor-kso/vansor_relations/actions/runs/48108922242)
completed successfully on **8 December 2026 at 17:11:59 UTC**. It ran the verification
helper at commit `bd8ef966f62eaf5bedfb9e19c6812903903b1bb1` and installed the exact
published package identified above. The preserved
[installation report](verification/appstore-install-0.1.2.json) was checked at
17:11:56 UTC and closes the catalogue discovery and ordinary Store installation
gates. This completes release and installation acceptance for this package;
deployment-specific production and mailbox-provider checks remain outside its scope.

The [Store installation workflow](https://github.com/vansor-kso/vansor_relations/actions/workflows/appstore-install.yml)
can optionally wait for the exact stable catalogue entry before attempting an
ordinary installation. It checks at 15-minute intervals for a configured period
of up to 240 minutes and fails at the deadline. That limit is a test timeout,
not a promise about App Store propagation. Each future release must record its
own passing run and exact artifact before closing that release's installation gate.

## Required evidence

| Gate | Scope |
| --- | --- |
| Source and package identity | Matching frontend/native/shared versions, a clean source tag and reproducible package inputs. |
| PHP and databases | Nextcloud 35 on PHP 8.3, 8.4 and 8.5; SQLite, PostgreSQL and MariaDB jobs; schema, permissions, imports and authenticated HTTP checks. |
| Companion applications | Public APIs for Calendar, Deck, Files and Mail; date, funding, exchange, concurrency and document checks. |
| Agent resources | Contract 5, synchronized documentation and ZIP, authenticated transport and hashes. |
| Upgrade and restore | Actual historical runtime upgrade with synthetic fixtures, preserved records/Files/ACL/settings and coordinated restore. |
| Docker review | Native installation and login, persisted records/Files after recreation and explicit cron execution. |
| Dependencies | Audit the exact lockfile used by the build. |
| Public content | Generic documentation and fictional fixtures; no company records, personal contacts, private plans or credentials. |
| Trusted package | Official Nextcloud certificate, correct app ID/key match, trusted file-integrity signature and final archive signature. |
| Distribution | Published non-nightly App Store release and installation of that exact package through Apps. |

A workflow definition does not establish a passing run. The signed release and
App Store publication remain separate from an unsigned CI build.

## Integration limits

Mail acceptance uses the signed Mail app's public controllers with synthetic
cached data in a rolled-back transaction. It does not certify a production IMAP
provider or send email. See [Mail tracking](MAIL_TRACKING.md).

Docker validation checks an explicit cron invocation and does not establish an
external hosted deployment. Tests must use disposable fixtures. Installation in
an actual production workspace is outside these automated checks.

See [RELEASE.md](RELEASE.md) for signing and publication. The app ID remains
`vansor_relations`; the [certificate request](signing/README.md) applies across
app versions. Record publication and installation only after they succeed.
