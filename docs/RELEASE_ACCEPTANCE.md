# Exact artifact and ordinary Store-update acceptance

The release pipeline uses three distinct checks: tested-runtime equivalence,
fresh installation from the Store, and an update from a previously published
release. Production deployment requires all three relevant receipts for the
same candidate. A release upload or an HTTP 200 alone does not establish them.

## The signed package must preserve the tested runtime

After signing, run:

```bash
python3 scripts/verify-release-artifact.py \
  --unsigned-archive artifacts/vansor_relations-0.1.5-unsigned.tar.gz \
  --signed-directory artifacts/signed \
  --tag v0.1.5 \
  --source-commit "$CI_COMMIT_SHA" \
  --source-report artifacts/checks/source.json \
  --nextcloud-root /tmp/vansor-signing/nextcloud \
  --report artifacts/artifact-equivalence.json
```

Use the unsigned archive downloaded with `needs:artifacts` from **this pipeline's
successful source-check job**. Do not fetch a mutable branch's latest successful
artifact or substitute a new untested build. The successful source report must
identify the same commit, version, archive filename and actual unsigned archive
SHA-256. The immutable tag must match the signed candidate's provenance.

The check verifies the signed candidate's declared bytes, public-key signatures
and Nextcloud certificate trust. It then inventories both archives, rejects unsafe
paths/links/duplicates, verifies their app identity/version, and compares every
runtime file. The signed archive may add only `appinfo/signature.json`; source,
compiled assets, contracts, schemas and documentation must remain byte-identical.
It fails if rebuilding for signing produced different output.

The public report records the two archive hashes, source commit, version, file
counts, the source report's hash and the exact sole addition. It contains no
signing key.

## Capture the prior release before publication

The ordinary Store catalogue may retain only the latest compatible release.
Capture the prior archive identity **before** submitting a new release. The
native SQLite verification job can reuse its initialized disposable server as
the Nextcloud certificate trust root:

```bash
python3 scripts/capture-release-baseline.py \
  --target-version 0.1.5 \
  --source-commit "$CI_COMMIT_SHA" \
  --previous-version auto \
  --nextcloud-root /tmp/vansor-native/nextcloud \
  --api-url "$CI_API_V4_URL" \
  --project-id "$CI_PROJECT_ID" \
  --report artifacts/store-baseline.json
```

The helper chooses the numerically newest older stable release from the official
feed, or checks an explicitly selected previous version. It verifies the actual
archive layout, app identity/version, native trusted certificate/file integrity,
and detached Store archive signature. The receipt binds that prior version,
download URL, signature, archive hash and file count to the **candidate version
and exact source commit**. Missing or conflicting metadata stops the release.

Pass `--baseline-report artifacts/store-baseline.json` to `publish-gitlab.py`.
The six signed candidate assets retain their existing validation contract. The
publisher adds a seventh immutable public asset,
`vansor_relations-<candidate-version>-baseline.json`, in that version's Generic
Package Registry directory and links it from the GitLab release. It verifies the
receipt and actual prior package again before any publication write. The
receipt contains public release metadata and signatures, never credentials.

**Prefer retrying the original pipeline/job**, which retains the exact capture
artifact. For a new full pipeline at the same candidate version/source commit,
capture first checks the fixed same-project/version public registry location.
If the receipt exists, it validates the candidate binding and prior package
trust and preserves the original bytes. This makes retries work after the old
version disappears from the catalogue. Different source commits, different
requested baselines, changed archives or inaccessible registry responses fail;
only an absent receipt allows a fresh prepublication catalogue capture.

## Ordinary Store update from a real published baseline

After publication, run the existing fresh-install check and this additional job:

```bash
python3 scripts/check-appstore-upgrade.py \
  --publication-report artifacts/store-publication.json \
  --baseline-report artifacts/store-baseline.json \
  --previous-version auto \
  --nextcloud-version 35.0.3 \
  --wait-for-catalogue-minutes 240 \
  --target /tmp/vansor-store-upgrade \
  --report artifacts/store-upgrade.json
```

The target must be new or empty. Use an isolated CI container, or a fresh
job-specific target on a persistent runner. Never pass an existing installation.
The harness downloads the checksum-verified official Nextcloud server and creates
fictional local accounts; it does not accept production credentials.

The steps are:

1. Validate the captured baseline against the successful publication report's
   exact candidate version and source commit. The previous version must be
   older; an explicit `--previous-version` must agree with the captured receipt.
   This step does not depend on old versions remaining in the current catalogue.
2. Download that exact prior public archive, validate its layout, verify its
   certificate and file integrity against Nextcloud's trusted root, and verify
   its archive signature from the Store. Only then enable its code in the fresh
   isolated instance.
3. Seed five linked fictional records, restricted access, real Files content and
   connector/document settings using the existing lifecycle fixture. With no
   HTTP/cron workers running, take a coordinated maintenance-mode copy of the
   SQLite data directory, configuration and prior app.
4. Wait for the initialized instance's ordinary Store client/cache to select the
   exact new stable version and download URL. Run one ordinary
   `occ app:update vansor_relations`, without force, unstable flags, alternate
   Store endpoints or replacement candidate source.
5. Require the exact new version, trusted integrity and every installed byte to
   match the published signed archive. Core and other app versions must remain
   unchanged. The seeded records, amounts, dates, ACL, File IDs/content and
   settings must survive.
6. Log in through an actual native session and verify the app page, bootstrap
   version and populated workspace. Recheck preserved state and integrity.
7. Change fictional records and Files, restore the coordinated isolated backup,
   and prove that the exact prior state and version return. This tests a complete
   restore; it does not treat an app-code downgrade as a database rollback.

**The baseline installation is manual from a verified prior published package.**
It is explicitly recorded that way. Once a newer release is published, the normal
Store may select only that newer release; the harness does not claim that it
installed the old version through an ordinary Store selection. The tested update
itself uses the normal `app:update` command.

The public receipt contains the candidate version/hash/source commit, baseline
archive hash, successful checks and sanitized outcomes. Private fixture files,
passwords, server configuration, database and backup contents must never enter
CI artifacts. At successful completion the disposable fixture is back on its
prior version because the restore rehearsal is part of the test.

## Failure and retry behavior

An acceptance failure blocks deployment. It does not erase the already-published
release or replace its immutable files. Inspect the failed phase and rerun the
acceptance job with the original capture receipt and a new isolated target.
A failed `app:update` is not blindly
repeated within the job. Unexpected record/file changes, another app's update,
wrong catalogue selection or failed restore all produce a failed receipt and
nonzero exit.

The source includes focused archive/selection/protocol tests. Those tests use
fictional packages and controlled external boundaries; they are not evidence of
actual Store propagation or a successful published update. The latter is
established only by the hosted jobs after the exact candidate has been published.

A local historical rehearsal may supply retained immutable public release
evidence with `source.kind` set to `historical-immutable-release-evidence`; the
actual prior package still passes both trust checks before enabling. Such a run
must be labelled as a historical harness test, not a prepublication catalogue
capture or acceptance of an unpublished candidate. Ordinary DNS, HTTPS and
Store access must work in the runner. A missing native catalogue entry blocks
the update; the harness does not patch its cache or disable network checks.

## Official behavior referenced

- [GitLab job artifacts](https://docs.gitlab.com/ci/jobs/job_artifacts/) documents
  explicit artifact dependencies and why pipeline artifacts differ from durable
  release packages.
- [Nextcloud code signing](https://docs.nextcloud.com/server/stable/developer_manual/app_publishing_maintenance/code_signing.html)
  documents app-specific certificate trust, file signatures and Store signing.
- [Nextcloud app commands](https://docs.nextcloud.com/server/stable/admin_manual/occ_apps.html)
  documents app-specific `app:update`; the harness does not use `--all`.
- [Nextcloud backup](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/backup.html)
  and [restore](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/restore.html)
  explain why database, configuration and Files state belong together. This
  fixture is an isolated SQLite rehearsal; production backup uses its separately
  configured deployment mechanism.
