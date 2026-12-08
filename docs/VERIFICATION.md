# Release verification

**VANSOR Relations 0.1.1**

Verification applies to an exact source commit and its package bytes. Use the
completed [native CI run](https://github.com/vansor-kso/vansor_relations/actions/workflows/native-ci.yml)
for the selected commit/tag and the package report attached to its
[GitHub release](https://github.com/vansor-kso/vansor_relations/releases).
[release-status.json](release-status.json) records the current dated state.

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
