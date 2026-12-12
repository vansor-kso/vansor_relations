# Release verification

**VANSOR Workspace 0.1.8 source candidate**

For the latest commit, check [native verification](https://github.com/vansor-kso/vansor_relations/actions/workflows/native-ci.yml).
The [GitHub release action](DEPLOY_NEXTCLOUD.md) requires a separate manual run.
Historical evidence is tied to its recorded revision.

[0.1.7 passed the eight hosted jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/49033805980).
The next screen review caught clipped titles, off-screen record tabs, a compressed
map action and an unnecessary request to Deck on installations without that app.
The 0.1.8 checks cover these cases. Use the run for your exact commit before
signing. The 0.1.8 source remains unsigned until publication. The following 0.1.5 reports document the earlier implementation. See [the full update guide](FULL_UPDATE.md),
[full-update verification](verification/full-update-0.1.5.json),
[the earlier feature handoff](WORKSPACE_0.1.5.md),
[machine-readable second-pass verification](verification/workspace-0.1.5-iteration2.json), and
[release status](release-status.json). Historical evidence below applies to its
named release only. It does not certify the new candidate.

The [request acceptance map](WORKSPACE_ACCEPTANCE.md) traces the requested
features to their implementations and checks. The [first local candidate report](verification/workspace-0.1.5.json)
is retained separately; checks carried forward from it are explicitly identified
in the current handoff.

## Previous published release: VANSOR Relations 0.1.4

Verification applies to the immutable source and exact package bytes. The current
published release recorded here is [`v0.1.4`](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4),
source `cb70bf938cb948588c14fa149968a57e95aa9601`. Publication and fresh ordinary
Store installation are verified. **Scoped production update acceptance passed
on 9 December**; [historical release status](verification/release-status-0.1.4.json) records the completed
gates and the [live receipt](verification/live-acceptance-0.1.4.json) defines the
verified scope.

## Recorded results for 0.1.4

Published as a signed stable release on **8 December 2026** on GitHub and in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations), for
Nextcloud 35 and PHP 8.3–8.5. This version adds redesigned Settings, guided folders,
connection controls, improved logos, group/Team workspace access and a native app
update link. It also corrects five database lock keys to Nextcloud's 64-character
limit.

| Check | Recorded result |
| --- | --- |
| Exact-source CI | All eight jobs passed in [run 48170491759](https://github.com/vansor-kso/vansor_relations/actions/runs/48170491759): SQLite/PHP 8.3, 8.4 and 8.5; PostgreSQL; MariaDB; upgrade/restore; companion integrations; Docker review. |
| Initial failure and correction | The [initial run](verification/native-ci-0.1.4-initial.json) passed six jobs and failed MariaDB/PostgreSQL after their 21 authenticated HTTP groups. Five oversized lock keys were corrected; the replacement run passed all database jobs. |
| Native access | SQLite/PHP 8.4, MariaDB and PostgreSQL each passed 21 authenticated HTTP groups and ten workspace-access groups. |
| Companion integrations | Seventeen report suites passed, including Calendar exchange 17, Deck exchange 15, connector services 12, document folders 13, multipart Files checks 3, and Mail public API 6. Executed companions were Calendar 6.7.1, Deck 1.19.0 and Mail 5.13.5. |
| Agent resources | Contract 6: eight installed-discovery groups and eleven authenticated HTTP groups plus two fixture guards passed. Resource/ZIP hashes and temporary-token cleanup were checked. |
| Scoped browser acceptance | Disposable Nextcloud 35.0.3 verified exact supplied SVG preview/save/readback/reload/reset, group Viewer grant add/readback/remove, retained Administrator, preserved drafts, keyboard navigation, read-only update checking, four persisted section folders and personal Calendar creation/save/reload. |
| Privacy | [Targeted source/package reviews](verification/privacy-0.1.4-corrected.json) found no actual company records, private contacts, production references, concrete credentials or supplied private logo in the inspected contents. Generic app identity, required attribution and optional fictional samples remain. Scope limitations are preserved in the reports. |
| Package identity and trust | [Independent verification](verification/independent-artifact-0.1.4-check.json) confirms all 243 reviewed unsigned runtime files match the signed package. Only `appinfo/signature.json` was added. Trusted Nextcloud integrity, archive signature and certificate identity passed. |
| GitHub release | The signed archive is public; the [anonymous download](verification/public-download-0.1.4-check.json) matched the verified checksum. |
| App Store publication | The [browser observation](verification/appstore-publication-0.1.4.json) records acceptance and stable version 0.1.4 displayed by the Store. |
| Public catalogue | The [ordinary feed observation](verification/public-feed-0.1.4.json) at 23:43 CET on 8 December contains stable 0.1.4 with the expected signed archive URL and Nextcloud/PHP compatibility metadata. This is separate from native selection and installation. |
| Ordinary Store installation | **Passed** in [run 48171870655](https://github.com/vansor-kso/vansor_relations/actions/runs/48171870655). The [public report](verification/appstore-install-0.1.4.json) confirms default-Store installation of 0.1.4 on fresh Nextcloud 35.0.3, all 244 files matching the exact signed archive, trusted integrity before/after authenticated HTTP, page HTTP 200, native bootstrap 0.1.4 and zero initial/final records. The native catalogue selected 0.1.4 on check five after 3,606.7 seconds. |
| Production update and acceptance | **Passed within the recorded scope on 9 December**. The [live receipt](verification/live-acceptance-0.1.4.json) records native Apps updating only Relations from 0.1.3 to 0.1.4, fresh Apps/app reloads, preserved workspace and connector destinations, live connection access, supplied SVG logo save/readback/reload, overview/map views and the in-app update check. |

The [candidate validation record](verification/settings-access-0.1.4.json) retains
93 PHP domain, 448 frontend, 22 Python-helper and 35 release-helper passing tests,
along with detailed native and browser scopes. Native groups and focused unit
subsets are not summed into a single total. The
[exact-source CI summary](verification/native-ci-0.1.4.json) contains job, artifact
and runtime comparison evidence without private runner paths.

The later diagnostics/documentation commit `eee9845dc3af79689b43f98e4da7807c308203cd`
also passed all eight jobs in
[run 48180832184](https://github.com/vansor-kso/vansor_relations/actions/runs/48180832184).
Its [CI summary](verification/native-ci-diagnostics-eee9845.json) records that
separate tooling verification; it does not replace the immutable release source
or signed package.

The installable archive is `vansor_relations-0.1.4-signed.tar.gz`:

- SHA-256: `718091f5904aae04262a546481507d5ad3445e9fc2ac47159f6b9eb15facbaf3`
- Size: 1,424,759 bytes
- Runtime files: 244, including `appinfo/signature.json`
- Matching unsigned CI/privacy archive: `3741fa03c2ed1170df00f7f0a2266cdde9bad2c10dec4564510d53904689f8bc`, 1,401,480 bytes, 243 files

The attached signing report is an immutable snapshot taken before publication;
its `appStorePublished: false` describes that signing stage. Later documentation
records publication without rewriting the release tag, archive or signing report.

### Scope limits

Native Mail tests use fictional cached data and do not sign in to an external
IMAP provider or send messages. Settings controls for new Deck board/list creation
and Mail provider login were outside the scoped browser acceptance, while native
Deck board/list and card/exchange APIs passed separate CI checks. Workspace grants do not share
Files folders, calendars, boards or mailboxes. No Nextcloud core/server changes
were made by the candidate checks. Earlier 0.1.3 production acceptance remains
historical evidence below.

The 0.1.4 production check opened the existing native Files folder, Calendar and
Deck board and refreshed the existing Mail account without a visible error.
Three configured section paths remain intentionally deferred until their first
document operation; the existing Work folder passed its read/create permission
check. No new document upload, Calendar event, Deck card, related-record Mail
query or group/Team grant was performed on production in this acceptance.
Calendar/Deck synchronization retains its existing client-driven behavior, and
connections remain personal to the signed-in user. Public evidence omits the
deployment address, account/resource identities, private artwork and content.

## Recorded results for 0.1.3

Published as a stable release on **8 December 2026** in the
[Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations) for
Nextcloud 35. The public GitHub release was published at **18:59:56 UTC**.
The immutable source tag `v0.1.3` identifies commit
`871fdd150b3de7710ff9151191826c5f4bae0234`.

This patch prefers Nextcloud's canonical `OC-ETag` when a proxy changes the
ordinary `ETag` response header. Conditional writes and protection against
overwriting an independently changed Calendar event are preserved.

| Check | Recorded result |
| --- | --- |
| Exact-source CI | All eight jobs passed in [run 48135807662](https://github.com/vansor-kso/vansor_relations/actions/runs/48135807662): PHP 8.3/8.4/8.5 with SQLite, PostgreSQL, MariaDB, companion integrations, upgrade/restore, and Docker persistence/cron checks. |
| Calendar regression coverage | The source CI includes canonical response validators on reads and writes, weak/compressed proxy headers, ordinary-header fallback, missing write-response validators and preserved HTTP 412 conflict protection. |
| Public contents | Source and package review passed. The update adds no business records, personal contacts, production configuration or credentials; its regression fixtures are fictional. |
| Signing | The package report records verified Nextcloud trusted file integrity and an independently verified SHA-512 archive signature, using the existing app-specific certificate. |
| Package identity | Every one of the CI artifact's 236 unsigned runtime files has the same SHA-256 in the signed package. The only additional file is `appinfo/signature.json`; there are no missing, unexpected or differing runtime files. The [comparison report](verification/runtime-equivalence-0.1.3.json) preserves the hashes and exact CI artifact identity. |
| GitHub distribution | The stable, non-draft release and all six expected public assets are published for `v0.1.3`. An anonymous archive download matched the verified signed candidate's SHA-256. |
| App Store | Stable `0.1.3` was accepted and appears on the public listing for Nextcloud 35. |
| Initial Store attempt | [Run 48137319589](https://github.com/vansor-kso/vansor_relations/actions/runs/48137319589) failed at the exact-version gate: the ordinary installer selected `0.1.2`, although a separate Python feed request had seen `0.1.3`. The [failed report](verification/appstore-install-0.1.3-initial.json) is preserved. |
| Official Store discovery and installation | [Corrected run 48144271755](https://github.com/vansor-kso/vansor_relations/actions/runs/48144271755) passed on fresh Nextcloud 35.0.3 using its own AppFetcher selection and one ordinary `occ app:install vansor_relations`. Stable `0.1.3` was installed; all 237 files matched the signed archive. Trusted integrity passed before and after the authenticated HTTP check. The app page returned HTTP 200, native bootstrap returned version `0.1.3`, and the workspace started and remained at zero records. No manual app copy, custom Store endpoint, forced compatibility or unstable channel was used. The [passing report](verification/appstore-install-0.1.3.json) is preserved. |
| Production upgrade and retesting | Passed for the workflows in the separate [operator-browser acceptance report](verification/live-acceptance-0.1.3.json), recorded at `2026-12-08T20:31:47Z`. The normal Apps update installed `0.1.3`; fresh Apps and Relations Settings views confirmed the version. |

The corrected Store-readiness check passed all **35 release-verification unit tests**, including seven focused methods for native selection, mismatched catalogue views, bounded waiting and sanitized observer output. All eight jobs in the subsequent [native CI run](https://github.com/vansor-kso/vansor_relations/actions/runs/48144187790) also passed for verification-tooling commit `398f56afeb3ea5bcaef6d726b22968a485285e98`. The successful Store workflow used that commit and completed on 8 December 2026; its report was checked at `2026-12-08T19:38:43.772575+00:00`. These tooling and documentation changes do not replace the published `v0.1.3` app source or archive.

The installable archive is `vansor_relations-0.1.3-signed.tar.gz`:

- SHA-256: `9e5c86a239d0a2b6a8a7c4d2c173c1b1053ebb41b148d8cc0ffbea44053effd4`
- Size: 1,382,073 bytes
- Runtime files: 237, including `appinfo/signature.json`
- Unsigned CI archive SHA-256: `2f07121fee2442d71d61f7313c8cf551c38ba895b53806dc517f03d18d4b88aa`

The attached signing report is an immutable snapshot taken before publication;
its `appStorePublished: false` field describes that signing stage. The current
publication state is recorded here and in [release-status.json](release-status.json).
Published tags, archives and their signing reports are not rewritten when later
installation or deployment evidence becomes available.

### Live acceptance scope

The live report summarizes operator browser observations on one authorized
deployment. Core Nextcloud remained at `35.0.3`; Mail `5.13.5`, Calendar `6.7.0`
and Deck `1.19.2` were unchanged by the Relations update.

| Workflow | Observed result after updating Relations to 0.1.3 |
| --- | --- |
| Calendar | The previously conflicted event accepted its new title and all-day date with the same UID and no duplicate. A date edit in native Calendar returned to Relations. Clearing the Relations deadline removed the generated event, verified in a fresh Calendar view. |
| Deck | Clearing the date in Relations cleared the card's due date. The fixture card was recoverably deleted; all three columns of the freshly reloaded dedicated fixture board were empty. |
| Mail | The matching rule remained configured and native Mail result links were visible. The observed 20 links are not a distinct-message count. The check opened, sent and saved no messages. |
| Files | An existing fictional document downloaded after the update with the same 242 bytes and SHA-256 recorded in the live report. The reviewed fixture folder was moved through ordinary Files trash and its empty parent retained. |
| Settings and cleanup | Four document roots, one Mail account, the selected Calendar, Deck board/list and automatic linking remained configured. Sharing and membership were unchanged. The acceptance task was soft-deleted; generated fixture Calendar/Deck-calendar entries and acceptance Work records were empty after cleanup. |

The CSV check used two fictional organizations and the bundled 24-column starter
template: valid preview, two imported records, persistence after reload and
soft-deletion cleanup all passed **on 0.1.2 before the update**. Import code is
unchanged in 0.1.3. Earlier core CRUD and map checks also remain 0.1.2 history;
these checks were not rerun after the update. The pass status covers the workflows
and versions explicitly recorded here.

All eight [repository CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48146302525)
passed for checkpoint commit `f181674f22662b83e81fdb966d8bda3d753a7802`, before this
live-acceptance documentation update.

The following `0.1.2` results and its installation report remain historical
evidence for the previous release.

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
| Agent resources | Contract 6 for 0.1.4, synchronized documentation and ZIP, authenticated transport and hashes. |
| Upgrade and restore | Actual historical runtime upgrade with synthetic fixtures, preserved records/Files/ACL/settings and coordinated restore. |
| Docker review | Native installation and login, persisted records/Files after recreation and explicit cron execution. |
| Dependencies | Audit the exact lockfile used by the build. |
| Public content | Generic documentation and fictional fixtures; no company records, personal contacts, private plans or credentials. |
| Trusted package | Official Nextcloud certificate, correct app ID/key match, trusted file-integrity signature and final archive signature. |
| Distribution | Published non-nightly App Store release and installation of that exact package through Apps. |

A workflow definition does not establish a passing run. The signed release and
App Store publication remain separate from an unsigned CI build.

## Integration limits

Automated Mail API acceptance uses the signed Mail app's public controllers with synthetic
cached data in a rolled-back transaction. It does not certify a production IMAP
provider or send email. See [Mail tracking](MAIL_TRACKING.md).

Docker validation checks an explicit cron invocation and does not establish an
external hosted deployment. Tests must use disposable fixtures. Installation in
an actual production workspace is outside these automated checks.

See [RELEASE.md](RELEASE.md) for signing and publication. The app ID remains
`vansor_relations`; the [certificate request](signing/README.md) applies across
app versions. Record publication and installation only after they succeed.
