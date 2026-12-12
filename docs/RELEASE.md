# Release preparation and App Store publication

**App ID:** `vansor_relations`

**Public source:** <https://github.com/vansor-kso/vansor_relations>

**Current stable release:** [`0.1.4`](https://github.com/vansor-kso/vansor_relations/releases/tag/v0.1.4),
published on 8 December 2026 in the [Nextcloud App Store](https://apps.nextcloud.com/apps/vansor_relations).

**Authority for exact state:** the tagged metadata, CI run, artifact verification
report and [release-status.json](release-status.json).

These are maintainer procedures. Customers install a published compatible release
through Nextcloud's **Apps** screen; they do not run the commands below.

## Publish the version on main

Use **[Deploy stable release to Nextcloud](DEPLOY_NEXTCLOUD.md)** for a normal
GitHub release. One manual run verifies the selected commit, signs its tested
package and submits it to the Store. The separate signing and publication
workflows below are for maintainers handling individual steps or recovery.
Always check the current release and the previous run before retrying.

## What counts as a release

| Stage | What it establishes |
| --- | --- |
| Public source | Users can inspect the code, license, guides and corresponding tagged source. |
| Passing native verification | The recorded tests passed for that exact commit and environment; a workflow definition alone is not evidence. |
| Signed package | A valid Nextcloud app certificate signed the staged files, and the final archive has a separately verified signature. |
| Hosted release | An immutable downloadable package and its evidence are published on GitHub or GitLab with the matching source tag. |
| App Store release | Nextcloud's App Store accepted the registered app and release metadata/signature. |
| Installation acceptance | A compatible test instance installed or updated the exact published package through Apps. |

## Current release: 0.1.4

Immutable tag `v0.1.4` identifies source `cb70bf938cb948588c14fa149968a57e95aa9601`.
All eight [exact-source CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48170491759)
passed. The [CI evidence](verification/native-ci-0.1.4.json),
[corrected privacy review](verification/privacy-0.1.4-corrected.json) and
[independent signed-artifact check](verification/independent-artifact-0.1.4-check.json)
show that signing preserved all 243 reviewed runtime files and added only
`appinfo/signature.json`. Both trusted Nextcloud integrity and the archive signature
passed. The final archive has 244 regular files and 1,424,759 bytes, with SHA-256
`718091f5904aae04262a546481507d5ad3445e9fc2ac47159f6b9eb15facbaf3`.

GitHub publication and its [anonymous download check](verification/public-download-0.1.4-check.json)
passed. The App Store accepted stable 0.1.4 and displayed it in the
[recorded publication observation](verification/appstore-publication-0.1.4.json).
**Ordinary Store installation passed** in
[run 48171870655](https://github.com/vansor-kso/vansor_relations/actions/runs/48171870655).
The [installation report](verification/appstore-install-0.1.4.json) verifies
Nextcloud 35.0.3 installed stable 0.1.4 through its default Store, all 244 installed
files matched the exact signed archive, trusted integrity passed before and after
an authenticated native HTTP check, and the workspace remained empty.
The fifth native catalogue check selected 0.1.4 after 3,606.7 seconds; the earlier
[catalogue checkpoint](verification/catalogue-propagation-0.1.4.json) preserves the
initial ordinary cache wait. **Scoped production update acceptance passed on
9 December**: the native Apps update, fresh version checks, retained connection
access, supplied logo save/readback/reload, workspace views and in-app update
check succeeded. The [live receipt](verification/live-acceptance-0.1.4.json) and
[release status](release-status.json) record the scope and limits. No live test
business records, documents, events or cards were created for this acceptance.

The [initial CI failure](verification/native-ci-0.1.4-initial.json) remains
preserved. Its oversized database lock keys were corrected before the successful
run and immutable release tag. Later documentation changes record release state;
they do not replace the tagged source or published asset bytes.

### Previous release: 0.1.3

Release `0.1.3` uses immutable tag `v0.1.3` at commit
`871fdd150b3de7710ff9151191826c5f4bae0234`. The
[verification record](VERIFICATION.md) identifies its checks and exact signed
archive. Documentation updated after publication records those results without
changing the released source or package.

All eight [exact-source CI jobs](https://github.com/vansor-kso/vansor_relations/actions/runs/48135807662)
passed, and the signed package preserves every runtime file from the CI artifact.
GitHub and App Store publication are complete.
[Ordinary Store installation acceptance passed](https://github.com/vansor-kso/vansor_relations/actions/runs/48144271755)
for `0.1.3` on fresh Nextcloud 35.0.3, including exact package contents, trusted
integrity and an authenticated empty workspace. The
[passing report](verification/appstore-install-0.1.3.json) and
[initial failed attempt](verification/appstore-install-0.1.3-initial.json) are
preserved. The readiness check observes Nextcloud's own selected release before
installation. The subsequent normal Apps update and
[scoped operator-browser acceptance](verification/live-acceptance-0.1.3.json)
also passed, closing the recorded production update and live workflow gates.
The previous `0.1.2`
[Store installation report](verification/appstore-install-0.1.2.json) remains
historical evidence for that version.

For each future release, complete the relevant checks for its exact commit and
package before publication. Do not label an unsigned artifact as signed or a draft
as published.

## One-time maintainer setup

1. Keep the public repository, license, issue tracker, privacy/security policy and user documentation available without a private review login. Confirm `appinfo/info.xml` points to those resources.
2. Enable private vulnerability reporting in the public repository's security settings. Check the reporting link from an account without repository administration rights.
3. Designate the human release maintainer. Obtain an app-specific Nextcloud certificate for the exact ID `vansor_relations`.
4. If signing through GitHub Actions, create the environment **release**. Limit deployment to reviewed release tags and configure required human review where supported by the account/plan.
5. Supply the private PEM key as **APP_PRIVATE_KEY** and the issued PEM certificate as **APP_PUBLIC_CRT** through protected inputs for the selected signing environment. Keep a separate protected backup of the key. The private key must never enter Git, an app package, screenshots or a public issue. The certificate is public and accompanies the signed release.

### Certificate request

The certificate is issued by Nextcloud, not generated by this repository. A
self-signed certificate cannot substitute for it. The existing public CSR was
submitted in [request #1568](https://github.com/nextcloud/app-certificate-requests/pull/1568).
Nextcloud merged the request on 8 December 2026 and issued the
[app certificate](https://github.com/nextcloud/app-certificate-requests/blob/14cf35f4375f920b615772a091671dd8563f4ce7/vansor_relations/vansor_relations.crt).
Its app ID, validity, trusted issuer and match to the protected existing key were
verified before signing `0.1.3`. See the [certificate record](signing/README.md).
The request and its matching protected key are for the app ID, so a change from
one app version to another does not require replacing them or opening another request.

For a new app or an intentional key replacement only, generate the key and request
in a new protected maintainer directory outside the source checkout according to the
[official signing guide](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html):

```bash
umask 077
openssl req -nodes -newkey rsa:4096 \
  -keyout vansor_relations.key \
  -out vansor_relations.csr \
  -subj '/CN=vansor_relations'
```

Submit **only the CSR** and public source URL through
[nextcloud/app-certificate-requests](https://github.com/nextcloud/app-certificate-requests).
Keep the private key confidential. The Nextcloud maintainers decide when to issue
the certificate; preparation cannot remove that external dependency.

Read that repository's current PR template and contribution rules. Its human DCO
sign-off and AI-assistance disclosure are the human contributor's responsibility.
An agent may prepare the CSR and PR text, but must not fabricate a human legal
attestation or mark an unread checklist as completed. Certificate issuance and
App Store acceptance must be recorded only after the external service confirms them.

## Prepare the release manually or with GitHub

For the automated GitLab route, use [FULL_UPDATE.md](FULL_UPDATE.md); it performs
version preparation and tagging as part of the selected pipeline action.

Update the app/package versions together, preserve applied migrations and add the
release notes. Synchronize public API declarations, CSV templates and bundled
agent references for any contract change. Remove references to private deployment
identifiers from public release inputs. Use only fictional or explicitly public
screenshot data.

Run the ordinary checks before tagging:

```bash
npm ci
npm run check
npm test
npm run build:native
php nextcloud/vansor_relations/tests/run.php
php scripts/check-native.php /path/to/disposable/nextcloud
python3 scripts/release-native.py pack
```

Unsigned packaging stages runtime files, required guides, compiled assets and
complete dependency licenses. It omits developer tests, runtime databases,
credentials and stale signatures. The `.tar.gz` has exactly one top-level
`vansor_relations` directory and deterministic archive metadata. The development
ZIP and GitHub's automatic source archives are not this installable artifact.
The packager refuses to overwrite an existing archive, checksum or report. Use
a new output directory when comparing repeated builds of the same candidate.

Use a new immutable tag matching the version, for example `v0.1.4`, on the
reviewed commit. Do not move an already published tag or replace an existing release
asset with different bytes. Correct a failed release with a new version/tag.

## Native CI gates

[Native verification](../.github/workflows/native-ci.yml) defines the checks below.
Read the actual run results and retained reports before declaring them passed.

| Gate | Intended evidence |
| --- | --- |
| PHP/SQLite | Nextcloud 35.0.3 on PHP 8.3, 8.4 and 8.5; source/frontend/domain/schema checks and authenticated native API tests. |
| Browser | On PHP 8.4, Chromium checks the standalone layout and the real Nextcloud interface on desktop and mobile. Native acceptance requires persisted changes and fixture cleanup. |
| PostgreSQL | Native API behavior on PostgreSQL 17.12 with PHP 8.4. |
| MariaDB | Native API behavior on MariaDB 11.4 with PHP 8.4. |
| Companion integrations | Pinned Calendar/Deck integration tests, Files, CSV, funding, named dates, exchange and concurrency. A separately pinned signed Team folders fixture exercises native document migration. |
| Upgrade and recovery | Two isolated paths upgrade from alpha16 and the signed 0.1.4 package. Both verify database and Files recovery from backup. |
| Public API boundary | No private companion PHP imports or companion database-table access in the native connector implementation. |
| Operator contracts | Python helper/packaging tests, deterministic skill mirror/ZIP verification, and exact native AGENTS, contract-guide and import-template mirrors. Both GitHub and GitLab run these separately from release-signing tests. |
| Docker review | Build and recreate the isolated review stack; verify native records and Files survive, and run cron explicitly. |

The supported Mail API adapter also needs its focused client/native-plan tests
and an authorized mailbox acceptance check. Mock tests do not establish that a
particular production provider synchronized successfully. Check the release report
for the executed scope and any remaining deployment acceptance.

The Docker jobs do not deploy Railway. Railway is an optional review host and its
actual provisioning, persistent-volume and scheduled-cron acceptance are separate
from the native app package. A hosted preview is not a substitute for native or
App Store verification. Feature roadmap items are not all release blockers; disclose
the supported scope instead of promising unfinished capabilities.

Test harnesses are destructive to their own fixtures. Never point them at a live
business instance. CI artifacts should contain selected reports, provenance and
release files only, not a server tree, credential file or business database.

Every GitHub workflow explicitly selects Bash so `pipefail` preserves a failing
test's exit status when its output is retained with `tee`. GitLab also retains
each native PHP companion suite's output as an artifact and propagates its actual
process failure. A log capture must never convert a failed check into success.
See [GitHub's shell and exit-code rules](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell).

## Build and sign through GitHub Actions

Open **Actions → Prepare signed release → Run workflow** and supply the exact
`release_tag`, such as `v0.1.4`. The
[signed-release workflow](../.github/workflows/signed-release.yml) uses the **release**
environment and the two secrets above. It does not need an App Store token and
does not publish to the App Store automatically.

The workflow reruns native CI for the selected tag, then:

1. Requires a clean checkout, including no untracked source files, and matching tag, native version and package version. Ignored build output is permitted.
2. Checks the certificate's app ID, validity and key match.
3. Stages the complete runtime tree and runs Nextcloud's `integrity:sign-app`.
4. Verifies trusted file integrity before packaging and again after extraction.
5. Signs the exact final archive with SHA-512 and independently verifies that signature.
6. Rechecks the exact six public artifacts, content hashes, archive/app-registration signatures and trusted file integrity immediately before upload.
7. Creates a **draft** GitHub release with that explicit artifact list. Extra files, symlinks, changed bytes and existing releases are rejected.

Missing secrets, an invalid certificate, a changed staged file, a version mismatch
or a failed test stops the workflow. A filename or the presence of
`appinfo/signature.json` is not sufficient proof.

The corresponding local command, with the same protected environment inputs, is:

```bash
python3 scripts/sign-release.py \
  --tag v0.1.4 \
  --nextcloud-root /path/to/disposable/nextcloud \
  --output /path/to/new-empty-release-directory
```

The release output includes:

| File | Purpose |
| --- | --- |
| `vansor_relations-<version>-signed.tar.gz` | Installable native app, with file-integrity signature. |
| Archive `.sha256` | Exact archive checksum. |
| Archive `.sig` | Base64 SHA-512 archive signature for App Store release publication. |
| Archive `.json` | Verification/provenance report. |
| `app-registration.sig` | Signature over the exact app ID for initial App Store registration. |
| `vansor_relations.crt` | Public app certificate; never the private key. |

Actions retains the downloadable release artifact for 30 days. Keep the GitHub
release as a draft until the intended App Store owner has registered the app and
ownership transfer is locked, as described below. Then publish the checked draft
to make the assets available at permanent public HTTPS release URLs.
The signature describes those exact bytes; changing the archive requires signing
again. If assembling manually, `release-native.py archive --signed` additionally
requires `--nextcloud-root` so the packager can verify trusted file integrity.
The draft uploader also requires `--nextcloud-root`; the report's boolean flags
alone cannot authorize publication. To run it after signing locally:

```bash
python3 scripts/draft-release.py \
  --tag v0.1.4 \
  --directory /path/to/verified-signed-release \
  --nextcloud-root /path/to/disposable/nextcloud \
  --repo vansor-kso/vansor_relations
```

## Register and publish in the App Store

Follow this order for initial publication:

1. Sign in to [apps.nextcloud.com](https://apps.nextcloud.com/) as the intended publisher. Register the app using its public certificate and `app-registration.sig`.
2. Verify that the app appears under that account and that **Account → Transfer app ownership** shows **Locked**. Leave it locked unless deliberately transferring ownership.
3. Publish the verified GitHub draft. Download its signed archive anonymously and compare its checksum with the verified candidate.
4. Submit the public `.tar.gz` URL and its archive signature through **Upload app release**. Leave **Nightly** unchecked for a stable release.
5. Verify the public listing, stable release, compatibility feed and installation from the official store on a disposable compatible server.

The app-ID signature is a reusable ownership proof. Register the intended owner
before exposing that proof in a public release. The archive signature authenticates
one release; it is separate from the app-ID proof and the file-integrity signature
inside the package. For later releases, verify existing ownership and continue
with the signed package; registering the app again is normally unnecessary.

Follow the [App Store developer guide](https://nextcloudappstore.readthedocs.io/en/latest/developer.html)
and [release API contract](https://nextcloudappstore.readthedocs.io/en/stable/api/restapi.html).

Release `0.1.4` is published with App Store `nightly` set to **false** and a normal
GitHub release for tag `v0.1.4`. Use the same stable-channel settings for future
stable releases. The App Store accepts suffixes such as `-rc.1`, but
Nextcloud filters those prereleases from the default stable update channel; if no
eligible release remains, it omits the app from the ordinary Apps list. They are
eligible by default on `beta`, `daily` and `git`, or through an explicit unstable
CLI installation. The [official release process](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/release_process.html#pre-releases)
also says not to publish an RC as nightly.

This filtering uses the version inside `appinfo/info.xml`, not the GitHub release
checkbox. Build and verify the exact stable package. The behavior is implemented in Nextcloud 35.0.3
[AppFetcher](https://github.com/nextcloud/server/blob/v35.0.3/lib/private/App/AppStore/Fetcher/AppFetcher.php).

Record the App Store response, public listing, exact download URL and checksum.
App Store publication is not a Nextcloud Featured designation or an endorsement.

## Final acceptance and release notes

On a disposable Nextcloud instance matching the declared support range, verify
installation through the official Apps interface or ordinary `occ app:install`
against the official App Store. Confirm that a fresh installation starts empty
before creating any fixtures. Create a small fictional
workspace, exercise role restrictions, connect Files/Deck/Calendar/Mail as
available, and confirm the installed version and integrity result. For an update,
use realistic linked fixture records and verify they remain intact.

The [Verify App Store installation workflow](https://github.com/vansor-kso/vansor_relations/actions/workflows/appstore-install.yml)
accepts the expected Nextcloud/app versions, signed archive SHA-256 and file count.
It uses the ordinary official Store installation path, then verifies installed
files, trusted integrity and an authenticated empty workspace. The optional
`wait_for_catalogue_minutes` input accepts 0–240 minutes: zero attempts installation
immediately; a positive value first initializes the disposable server and then
checks that server's actual AppFetcher selection at 15-minute intervals, retaining
its normal Store client, filtering and cache. Installation starts only after the
selected stable version and archive URL match the request. Each progress line
records a reason, expected and selected versions, app presence, and whether the
download URL matches. Bootstrap, invalid-output and Store/channel/version
invariant failures stop immediately; a bounded observer timeout may retry at the
existing interval. Additional raw-feed snapshots before waiting and on timeout
are diagnostic only and never override native selection. Each snapshot has a
60-second process deadline and a 32 MiB response limit; diagnostic failures do
not control readiness. Missing the catalogue deadline fails the check.
This timeout does not guarantee when the App Store will propagate a new release.
The workflow retains its public verification report even when the check fails.
Supply the intended version, SHA-256 and file count explicitly: workflow defaults
may still identify a previous release. A passing run for an older version does
not establish installation acceptance for a new one.

Publish the completed checks and remaining limitations with the release. Include
upgrade guidance, optional companion compatibility, client-driven synchronization
limits and backup requirements. Keep `release-status.json` truthful: the existence
of a workflow or certificate request is not a passing CI run, issued certificate,
signed artifact, App Store listing or successful Apps installation.

## Official references

- [Nextcloud prerelease channels](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/release_process.html#pre-releases)
- [Nextcloud publishing requirements](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/publishing.html)
- [Nextcloud app code signing](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html)
- [Nextcloud certificate requests](https://github.com/nextcloud/app-certificate-requests)
- [App Store developer guide](https://nextcloudappstore.readthedocs.io/en/latest/developer.html)
- [App Store release API](https://nextcloudappstore.readthedocs.io/en/stable/api/restapi.html)
- [Nextcloud Apps management](https://docs.nextcloud.com/server/stable/admin_manual/apps_management.html)

## Separate GitHub publication for an existing signed draft

After **Prepare signed release** creates a verified draft, use **Publish verified
release to Nextcloud App Store** with the same stable tag. Run this publication
workflow from **main**. Restrict its `release-publication` environment to `main`
and configure maintainer review if desired; the workflow independently requires
the selected stable tag to be an ancestor of that branch. Set `APPSTORE_TOKEN`
as an environment secret belonging to the existing registered app owner or
co-maintainer.

The workflow reruns native CI, verifies the candidate against Nextcloud's trusted
certificate root, publishes the GitHub draft, checks the anonymous archive
checksum and submits the archive URL and signature to the official release API.
It then **automatically runs the ordinary Store installation verification** with
the exact archive URL, checksum and file count. This uses a fresh test server and
waits up to four hours for the normal catalogue to select the new stable version.
It does not change the app certificate or update a production server.

Publication and installation evidence are separate artifacts. An accepted Store
submission can therefore be followed by a catalogue timeout; read the reports
before rerunning anything. A retry reconciles matching published metadata and
skips the Store POST when the identical release is already visible. Conflicting
assets, a moved source tag or a newer stable release stop publication. Tokens are
sent only to their intended API origin, and authenticated redirects are rejected.

## GitLab complete release and optional server update

Use [FULL_UPDATE.md](FULL_UPDATE.md) for the current GitLab procedure. After
one-time setup, start **Build → Pipelines → New pipeline** on the protected
default branch, choose `release` or `release-and-update`, and select `current`
or an explicit stable version. The pipeline prepares consistent version metadata
and its immutable tag, runs the exact-source PHP/database/browser/Docker gates,
signs and compares the tested runtime bytes, publishes immutable GitLab assets
and the App Store release, then requires ordinary fresh-install and upgrade/restore
acceptance. The optional final step backs up and updates the configured AIO app.

The parent observer follows the actual tagged pipeline; it does not report
completion when a trigger request is merely accepted. The captured previous
signed release is retained as a seventh immutable public asset so catalogue
changes do not make a retry lose its upgrade baseline. Production preflight runs
before publication when the full update action is selected. Missing or failed
evidence makes the aggregate report fail.

The guide lists protected credentials, runner roles, GitLab version and timeout
requirements, retries, and recovery. Signing uses the existing app certificate.
Only the configured AIO installation receives an automatic update; other users
receive the release through their ordinary Nextcloud Apps catalogue.

This workflow is implemented in source. Its existence is not evidence that the
unpublished 0.1.5 candidate has passed hosted CI, Store acceptance or production
installation. Read [the current verification record](VERIFICATION.md).

## Diagnosing Docker CI startup

The Docker smoke job preserves `failure-diagnostics.json` before stopping a failed
disposable stack. It contains bounded/redacted service status, startup logs and
container health state. Full container configuration, environment variables and
fixture passwords are not exported. If the generated redaction secrets cannot
be read, raw logs are withheld. These diagnostics identify the failed stage;
their presence does not convert an unhealthy container into a passing test.
