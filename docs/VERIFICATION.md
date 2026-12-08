# Release verification

**VANSOR Relations 0.1.1**

Verification applies to an exact source commit and its package bytes. Use the
completed [native CI run](https://github.com/vansor-kso/vansor_relations/actions/runs/48027505025)
and the package report attached to the
[0.1.1 GitHub release](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.1).
[release-status.json](release-status.json) records the current dated state.

## Recorded results for 0.1.1

Published on **8 December 2026** in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations), on the
stable channel for Nextcloud 35. The immutable source tag is `v0.1.1`, at commit
`90b9847502e6ea5522470ac5ec1eab99216e99a1`. Later documentation changes record the
publication outcome without changing the released source or archive.

| Check | Recorded result |
| --- | --- |
| Exact-source CI | All eight jobs passed: PHP 8.3/8.4/8.5 with SQLite, PostgreSQL, MariaDB, companion integrations, upgrade/restore, and Docker persistence/cron checks. |
| Public contents | Source and package review passed. A fresh workspace contains no business or personal records; optional demo content is fictional. |
| Signing | Official Nextcloud certificate and matching protected key verified. Trusted file integrity, the SHA-512 archive signature and app-ID registration proof passed independent verification. |
| Exact signed package | Installation and trusted integrity passed on disposable Nextcloud 35.0.3. All 20 native HTTP acceptance checks passed, and the newly enabled app initially had zero records. |
| GitHub distribution | The stable release and all six checked assets are public. Anonymous archive download matches the verified candidate byte for byte. |
| App Store | Registration and stable 0.1.1 publication succeeded. The public listing identifies Nextcloud 35 compatibility. |
| Official Store discovery and installation | The catalogue feeds observed immediately after publication still contained cached data from before publication. Fresh Nextcloud 35.0.3 discovery and installation through the official Store are pending final acceptance. |

The installable archive is `vansor_relations-0.1.1-signed.tar.gz`:

- SHA-256: `4bd831610845dce5be4e17290aabd9e20bd31f2a48ffa8213da873fe81bf7551`
- Size: 1,381,067 bytes
- Runtime files: 237, including `appinfo/signature.json`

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
