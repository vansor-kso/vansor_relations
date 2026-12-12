# GitLab release and optional Nextcloud AIO update

For the public GitHub repository, use [Deploy stable release to Nextcloud](DEPLOY_NEXTCLOUD.md).
The procedure below is for a GitLab installation with its own AIO deployment runner.

After the one-time setup, open **GitLab → Build → Pipelines → New pipeline**,
select the protected default branch and choose `action=release-and-update`.
The pipeline prepares the version and tag, tests the exact tagged source,
signs and publishes it, verifies ordinary App Store installation and upgrade,
then backs up and updates the configured Nextcloud AIO installation.

The app remains **`vansor_relations`**. Its display name is **VANSOR Workspace**.
The current source candidate is **0.1.5**; this source handoff has not published
or installed that candidate. Upload the extracted repository contents, including
`.gitlab-ci.yml`, `.github`, `ci`, scripts and tests. Do not upload the ZIP itself
as the repository's only file.

## The controls you use for each release

| Pipeline input | Normal choice | Result |
| --- | --- | --- |
| `action` | `verify` | Tests and packages the source without signing, publication or production access. This is the default for ordinary commits. |
| `action` | `release` | Completes the signed public release and both ordinary Store acceptance checks. Your own server is not updated. |
| `action` | `release-and-update` | Completes the public release, then takes a verified AIO backup and updates your configured server. |
| `release_version` | `current` | Uses the committed candidate version, currently 0.1.5. |
| `release_version` | For example `0.1.6` | Prepares the new version consistently in source, metadata, lock file, import resources and bundled operator package before tagging. |
| `previous_version` | `auto` | Captures the newest compatible published version older than the target for the upgrade test. An explicit stable version must be available and verifiable. |
| `expected_commit`, `release_request` | Leave empty | Internal inputs bind the generated tag pipeline to the prepared commit and request. |

Start the request once. You do not need to create the release tag manually,
click each publishing job, copy a signed archive into Nextcloud, or wait for the
Store and then start a second installation workflow. The parent job links to
the tagged pipeline and remains running until that pipeline succeeds or fails.
Any environment approval rule already configured by your GitLab administrator
still applies; this repository does not bypass those rules.

Publishing makes the update available to compatible Nextcloud installations
through their normal App Store catalogue. Other administrators decide when to
install it. Only your explicitly configured AIO installation is updated by
`release-and-update`.

## What the complete flow includes

| Stage | Required work and evidence |
| --- | --- |
| Prepare | Validate protected release configuration and the existing app-specific key/certificate. Check the public GitLab project and protected default branch. Prepare consistent version metadata and create the matching immutable tag with an atomic branch/tag push. A concurrent branch edit or existing conflicting tag stops the request. |
| Follow the exact source | Use the job token to start a separate pipeline on that exact tag, verify its project, commit and request identity, then follow its actual terminal status. The parent cannot turn green merely because the trigger request was accepted. |
| Source verification | Dependency audit, JavaScript tests, source contracts, Python operator helpers, shipped document/skill mirrors, production builds, PHP syntax/domain/public API checks, Docker/addon helpers and deterministic unsigned/source packaging. |
| Native verification | Nextcloud 35.0.3 with PHP 8.3, 8.4 and 8.5; SQLite, PostgreSQL 17.12 and MariaDB 11.4; real companion integrations, workspace access, agent resources, legacy upgrade and coordinated restore fixtures. |
| Browser verification | Chromium desktop and mobile workflows on a disposable native installation, including full pages, checklist states, map navigation and product roadmap persistence. The browser receipt must show actual execution and scoped fixture cleanup. |
| Docker verification | Build the deployment image and run the isolated Docker review stack. Verify application records and Files survive container recreation, verify an explicit cron execution, then remove only that run's disposable resources. |
| Capture prior release | Download the older public signed release before publication can replace its catalogue entry. Verify native trusted integrity and its detached Store signature; retain an immutable baseline receipt for retries. |
| Production preflight | For `release-and-update`, check the configured server, health account, backup coverage, reviewed AIO profile and unfinished recovery state before any public release or production mutation. |
| Sign | Sign with the existing Nextcloud-issued certificate. Verify its trusted chain and the archive signature. Compare every signed runtime byte with the tested unsigned package; only `appinfo/signature.json` may be added. |
| Publish | Publish the immutable signed assets and captured-baseline receipt in the public GitLab registry/release. Verify anonymous download bytes, then submit the stable version to the Nextcloud App Store. Existing different bytes cannot be overwritten. |
| Fresh Store installation | Wait for Nextcloud's ordinary catalogue selection, install on a fresh instance, check the exact files and signature, and exercise an authenticated empty workspace over HTTP. |
| Store update and restore | Install the previously verified signed baseline on a disposable instance, create five fictional linked records with Files/settings, run ordinary `occ app:update vansor_relations`, verify preservation and exact target bytes, then verify coordinated restoration of the prior state. |
| Your AIO update | Take a fresh verified AIO Borg backup with normal backup downtime. Prevent unrelated startup app updates for the reviewed AIO profile, update only `vansor_relations`, then verify exact signed bytes, trusted integrity, authenticated HTTP and unchanged core/other app versions and enabled states. |
| Final report | Produce `RELEASE_SUMMARY.md` and `release-summary.json`. Every required receipt must match the source, version and package; missing, partial, blocked or mismatched evidence fails the summary. |

The initial old-version installation in the isolated upgrade test is explicitly
a manual copy of a verified historical signed package. The **update under test**
uses Nextcloud's ordinary Store updater. This avoids claiming the Store can
still offer an old version after its successor is published.

## One-time GitLab setup

### 1. Public project and protected refs

Use **GitLab 18.2 or newer** with a public project and anonymously readable
Generic Package Registry. Enable the package registry and Releases features.
Disable duplicate generic package files for this release package. Protect your
default branch and the `v*` tag pattern, allowing only the intended release
maintainers or release bot to create them. Do not create a branch named like a
release tag, for example `v0.1.5`.

Commit the complete reviewed source and the release notes before starting.
Preparation automatically sets the app's public source, issue and documentation
links from the verified public GitLab project; the documentation links identify
the immutable release tag. Keep the existing app ID and signing identity. The repository still retains historical GitHub
release evidence; those old receipts do not certify new GitLab releases.

Use pipeline **inputs** for the selected action/version. Arbitrary pipeline
variables are unnecessary for starting a release. Scope release credentials to
their named environments and disable variable-reference expansion in secret
values. No release credential is included in this repository.

### 2. Configure the existing release credentials

| Variable | Type and environment scope | Purpose |
| --- | --- | --- |
| `RELEASE_REPOSITORY_TOKEN` | Protected, masked token; `release-preparation` | A project access token, or maintainer token, with `api` and `write_repository` scopes and permission to update the protected default branch/create its protected tags. Used for checked Git pushes and read-only pipeline observation. |
| `APP_PRIVATE_KEY_FILE` | Protected **File** variable; `release-*` | The existing private key for `vansor_relations`. Keep its recovery copy outside GitLab/source. |
| `APP_PUBLIC_CRT_FILE` | Protected **File** variable; `release-*` | The matching Nextcloud-issued public app certificate. |
| `APPSTORE_TOKEN` | Protected, masked token; `release-*` | Existing registered app owner's or authorized co-maintainer's App Store token. |
| `CI_JOB_TOKEN` | Supplied automatically by GitLab | Starts the exact-tag pipeline and publishes to this project's own package/release APIs. Do not create a replacement secret with this name. |

Create environments **release-preparation** and **release-publication** with
your intended maintainer access. The wildcard `release-*` makes signing inputs
available to the initial validation and the later signing/publication jobs.
If your setup uses exact scopes, create the same inputs separately for those two
environments. Do not put production inputs in either release environment.

Inline `APP_PRIVATE_KEY` and `APP_PUBLIC_CRT` remain supported for existing
setups. Configure either the inline or file form for each value, not both.
You do not need a new certificate for each app version or the display-name change.

### 3. Provide the required runners

| Runner | Requirements | Used for |
| --- | --- | --- |
| Disposable container executor | Able to use the declared Node/PHP/Python images, PostgreSQL/MariaDB services and public dependency downloads. At least two eligible execution slots are needed while the parent observer is waiting. | Preparation, source/native/browser checks, signing, publication, Store acceptance and reports. |
| Separate disposable Linux shell runner, tag `docker-ci` | Python 3.11+, Git, Docker Engine and Compose; ability to build images and create/delete its own isolated stack. No production data. | Actual Docker lifecycle gate. |
| Protected Linux shell runner on your AIO host, tag `nextcloud-production` | Python 3.11+, Git, access to the existing Docker daemon; locked to this project, protected refs and tagged jobs. | Read-only preflight and optional production backup/app update. |

The production runner is needed only for `release-and-update`. Disable untagged
jobs on that runner. Ordinary verification jobs must use the disposable runners.
The full release path always requires the Docker gate; an unavailable runner
leaves the pipeline pending rather than silently skipping the gate.

Set project and runner timeout limits to accommodate **15 hours** for the parent
observer, **7 hours** for production deployment, and **4 hours 30 minutes** for
each Store acceptance job. These are maximums, not normal expected durations.
The observer waits up to 14 hours; its runner slot stays occupied while waiting.
One eligible slot for both observer and tagged work would deadlock progress.
Use at least two slots or a dedicated observer runner.

### 4. Configure your AIO deployment once

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the private JSON configuration, existing
health-check user/app password and persistent recovery directory. Configure
these protected **production-scoped** path variables:

- `VANSOR_DEPLOY_CONFIG_FILE`
- `VANSOR_DEPLOY_HEALTH_PASSWORD_FILE`

Set up AIO's own Borg backup in its interface and complete a successful backup
first. The deployer checks its actual result and archive identity. It supports
the reviewed AIO startup/backup script profile documented in the deployment
guide; an unknown profile fails the preflight before publication or backup.
The app's data directory and AIO's startup-marker directory must resolve to the
same location, and the managed primary data must be included in the backup.

The default backup bound is six hours, leaving one hour within the production
job for restart/update/verification. If you increase backup/readiness bounds,
also increase the job, runner, project and parent-observer bounds consistently.
The deployment code does not install a runner, change server permissions, create
production users, or configure the AIO backup system for you.

## Reading the result

Open the parent `follow_full_release` job to reach the tagged pipeline. Its
`full-release.json` contains the exact tag, source commit, pipeline URL and
observed terminal status. In the tagged pipeline, download the **release_summary**
artifacts: `RELEASE_SUMMARY.md` is the readable result; `release-summary.json`
contains the gate details.

The gates currently comprise 8 for verification, 15 for public release and 17
for release plus AIO update. The declarations in
[release-summary.py](../scripts/release-summary.py) are authoritative. The deployment report
distinguishes production updated, verified already-current, reconciled, failed,
and not requested. An App Store submission can succeed while propagation or a
later installation check fails; that is an incomplete release workflow.

## Retry and recovery

| Situation | Correct continuation |
| --- | --- |
| Preparation failed before a remote push | Fix the named prerequisite and retry the preparation job or start a fresh request from the current protected default branch. |
| Tag/branch push outcome is uncertain | Inspect the preparation receipt and remote branch/tag. The helper reconciles exact identities; it never moves an existing release tag or overwrites a concurrent branch edit. |
| Parent observer interrupted or timed out | Follow the recorded tagged pipeline. Retrying the observer for the same parent request reuses the known exact downstream. It refuses to trigger again when the earlier outcome cannot be established. Stopping the observer does not itself cancel the tagged pipeline. |
| Tagged test or build failed | Read the failed gate. Retry a transient environment failure on the same exact source. A source change needs a newly reviewed version/tag once the current tag exists. |
| Publication interrupted | Inspect publication and registry receipts. Identical immutable assets and the saved baseline can be reconciled; conflicting bytes are rejected. Do not delete/recreate assets or tags to force a retry. |
| Store catalogue has not propagated | Retry the acceptance job after normal propagation. It checks the ordinary native Store selection and does not change catalogue URLs, caches, DNS or compatibility rules. |
| AIO backup or update interrupted | Inspect the private host journal and actual AIO state. Normal retry refuses an unfinished mutation. Use the documented read-only `--reconcile-only` path if the exact target is already healthy, or perform a coordinated operator-led restore from the recorded backup. |

There is no automatic production code-only downgrade. A restored app must agree
with its database and Files state. The isolated upgrade gate tests coordinated
restore; a real production restore still needs the operator to decide whether
later user changes can be discarded. The pipeline does not claim that
cancellation stopped an already-running Docker operation.

## Verification scope for this handoff

[The local full-update report](verification/full-update-0.1.5.json) records the
checks actually executed for this source. Historical feature verification remains
in [workspace-0.1.5-iteration2.json](verification/workspace-0.1.5-iteration2.json).
The existing public 0.1.4 archive was successfully captured and its native trust
and detached Store signature verified in this environment.

Actual Chromium download was blocked by the local network. A historical native
Store-upgrade rehearsal reached the real catalogue gate, where this runner's
PHP DNS lookup could not resolve the Store. These are recorded as blocked;
neither is presented as passing browser or Store-update acceptance. Docker/AIO
execution, hosted GitLab CI, signing and publication of 0.1.5, and a production
update still need the configured hosted run. The new gates enforce them there.

## Implementation and official references

- [Root pipeline](../.gitlab-ci.yml), [request jobs](../ci/gitlab/request.yml), [verification jobs](../ci/gitlab/verify.yml), [release jobs](../ci/gitlab/release.yml).
- [Version preparation and exact-tag observer](RELEASE_PREPARATION.md).
- [Signed artifacts, prior baseline and ordinary update acceptance](RELEASE_ACCEPTANCE.md).
- [Browser acceptance](BROWSER_ACCEPTANCE.md) and [AIO backup/update/recovery](DEPLOYMENT.md).
- [GitLab pipeline inputs](https://docs.gitlab.com/ci/inputs/) and [job-token pipeline triggers](https://docs.gitlab.com/api/pipeline_triggers/).
- [GitLab generic packages](https://docs.gitlab.com/user/packages/generic_packages/), [releases](https://docs.gitlab.com/api/releases/) and [protected tags](https://docs.gitlab.com/user/project/protected_tags/).
- [Nextcloud signing](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html), [app updates](https://docs.nextcloud.com/server/stable/admin_manual/occ_apps.html) and [backup/restore](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/restore.html).
