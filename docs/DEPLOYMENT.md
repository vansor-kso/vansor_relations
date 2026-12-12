# Updating your own Nextcloud after publication

The complete release pipeline can optionally update **only VANSOR Workspace**
on your Nextcloud AIO installation after the signed release passes ordinary
Store installation and upgrade/restore acceptance. Choose the pipeline's
release-and-update action after completing the one-time setup below.

Automatic production deployment currently supports **Nextcloud AIO on Linux
with a protected self-hosted shell runner on its Docker host**. Generic native
installations, primary object storage and arbitrary backup hooks are deliberately
unsupported: their database/storage-specific recovery needs a separately
implemented and verified adapter. Publishing to the App Store remains available
without configuring production deployment.

## What the pipeline does

1. Before publication, run a read-only production preflight. It checks private
   configuration, protected CI context, compatible Nextcloud/PHP versions, a healthy installed app, the supported
   AIO script profile, the configured backup facility and authenticated access to
   the explicitly selected workspace.
2. Require matching publication, fresh Store-install and Store-upgrade receipts
   for the exact version, source commit, public URL and signed archive checksum.
   The upgrade acceptance must include trusted integrity, unchanged core/other
   apps and coordinated restore on an isolated fixture.
3. Download the same public signed archive and derive its exact runtime-file
   manifest. The installer will still use the ordinary App Store.
4. Take a host-local exclusive lock, check the target's own native Store
   selection and record a durable private deployment journal.
5. Create a fresh AIO Borg backup with normal AIO container stop/start. The job
   disables container updates and suppresses startup app updates for that
   restart. This step causes the normal AIO backup downtime.
6. Require a newly created archive, a new completed Borg run with exit code zero,
   backup mode, the expected data mount, and a healthy restart. The wrapper's
   exit code alone is insufficient.
7. Check that core and all app versions/enabled states survived the backup
   restart unchanged, then run one ordinary app-specific update:
   `occ app:update vansor_relations`.
8. Verify the resulting version, native trusted integrity, every installed
   runtime file, unchanged core/other apps, normal HTTP status and an
   authenticated read-only Workspace bootstrap.
9. Preserve a public-safe result and a private host receipt with the exact AIO
   backup identifier. An already-current installation is verified without
   another backup or update.

There is no core update, all-app update, force-compatibility flag, manually copied
replacement app, production test-record creation or automatic database rollback.
The [official occ documentation](https://docs.nextcloud.com/server/stable/admin_manual/occ_apps.html)
distinguishes an app-specific update from updating all applications.

## One-time runner and environment setup

Use a **dedicated, protected self-hosted Linux shell runner**, tagged
`nextcloud-production`. Restrict it to this project, protected refs and intended
production jobs; disable untagged jobs. It needs Python 3.11 or later and access
to the existing Docker daemon. The code accepts `docker` or `sudo -n docker`;
it never provisions an SSH account, changes Docker permissions or installs
packages on the production server.

Configure the CI environment named **production** and its authorized deployment
roles. Keep this runner out of untrusted branches and merge-request jobs.
Docker-host access is powerful; the ordinary verification jobs should run on
their separate disposable runners.

Create a runner-owned persistent directory outside the checkout, mode `0700`,
for example `/var/lib/vansor-workspace-release`. It holds the lock and private
recovery journal. Do not configure this directory as a CI artifact or cache.

Create these files outside the public repository, owned by the runner with mode
`0600`. Configure protected production-scoped CI variables containing their
absolute paths:

| Variable | File contents |
| --- | --- |
| `VANSOR_DEPLOY_CONFIG_FILE` | The JSON configuration below, adjusted to the installation. |
| `VANSOR_DEPLOY_HEALTH_PASSWORD_FILE` | An app password for the existing health-check user; one UTF-8 line. |

These are paths to files already present on the production runner. When using
GitLab file-type variables instead, ensure the resulting files meet the same
ownership/mode requirements before the protected job starts. Never paste the
password into the JSON configuration or a pipeline command.

Example configuration, containing fictional values:

```json
{
  "schemaVersion": 1,
  "mode": "aio",
  "baseUrl": "https://cloud.example.invalid",
  "workspaceId": "replace-with-existing-workspace-id",
  "healthUser": "workspace-release-check",
  "stateDirectory": "/var/lib/vansor-workspace-release",
  "dockerCommand": ["docker"],
  "nextcloudContainer": "nextcloud-aio-nextcloud",
  "masterContainer": "nextcloud-aio-mastercontainer",
  "borgContainer": "nextcloud-aio-borgbackup",
  "backupTimeoutSeconds": 21600,
  "readinessTimeoutSeconds": 300
}
```

`baseUrl` may contain a Nextcloud subdirectory. HTTPS verification remains
enabled, and the health client rejects redirects rather than forwarding the
app password to another origin. The health user must already have access to
the selected workspace; a Viewer role is sufficient. Deployment does not
create the user/workspace or alter access.

The timeout values are bounds, not polling intervals. Set the production job's
CI timeout above the chosen backup bound plus its update/verification allowance.
An interrupted Docker command may continue inside a container, so cancellation
requires reconciliation through the durable journal.

## Configure and verify AIO backup once

Configure AIO's own Borg backup through the AIO interface, keep its encryption
password in your recovery system, and create one successful backup before
enabling this pipeline. Test restoration on an isolated installation as part of
your operational recovery procedure.

The deployer requires the regular AIO database, database-dump, configuration,
Nextcloud-code and primary-data mounts. It checks that the backup's primary data
mount is the one actually used by Nextcloud, and refuses a data directory with
`.noaiobackup` or primary object-storage configuration. AIO-managed volume
coverage does not claim coverage of independent remote/external storage. Keep
those resources in their own coordinated backup plan.

AIO's [documented external backup command](https://github.com/nextcloud/all-in-one#how-to-stopstartupdate-containers-or-trigger-the-daily-backup-from-a-script-externally)
accepts backup/start/update options. The project warns that the wrapper does not
provide reliable result exit codes. The deployer therefore reads the actual
Borg container result and the newly generated archive list. A successful old
backup or an unchanged archive list cannot authorize an app update.

### Supported AIO script profile

The normal AIO startup script can update apps after a backup restart. The
deployer uses the existing temporary `skip.update` marker for that restart,
created exclusively with a deployment identifier. It refuses an existing marker,
which may belong to a prior recovery. The reviewed entrypoint removes the marker
after startup. Preflight resolves both Nextcloud's configured data directory and
the container's `NEXTCLOUD_DATA_DIR`, and requires them to identify the same
directory. A missing or different marker location fails before any backup or
marker is created. Only this specific environment value is read; the complete
container environment is never collected.

This behavior is reviewed against the immutable upstream commit
[3017e2722a556ab0e1acf53b617ea88618913843](https://github.com/nextcloud/all-in-one/tree/3017e2722a556ab0e1acf53b617ea88618913843).
The deployer requires exact hashes of the installed
[entrypoint.sh](https://github.com/nextcloud/all-in-one/blob/3017e2722a556ab0e1acf53b617ea88618913843/Containers/nextcloud/entrypoint.sh)
and
[daily-backup.sh](https://github.com/nextcloud/all-in-one/blob/3017e2722a556ab0e1acf53b617ea88618913843/Containers/mastercontainer/daily-backup.sh),
recorded in [the AIO adapter](../scripts/deployment/aio.py). Unknown scripts fail
the read-only preflight **before publication and before a backup restart**.
After an AIO upgrade changes these scripts, a maintainer must review the new
startup/backup behavior and add its verified profile. Do not bypass this check
by supplying an unreviewed hash in CI variables.

The startup marker suppresses core/all-app/companion update branches in that
reviewed profile. A normal AIO restart still performs AIO's ordinary startup
configuration. Before/after inventory comparison checks core versions and app
versions/enabled states; it is not a claim that every server configuration byte
stays unchanged.

## Commands used by CI

The pipeline handles these calls. They are also useful for an authorized
operator diagnosing configuration.

```bash
python3 scripts/deploy-nextcloud.py \
  --preflight-only --expected-version v0.1.5 \
  --report artifacts/production-preflight.json
```

Preflight creates no backup, update-suppression marker, restart or application
update.

After the three release acceptance reports exist:

```bash
python3 scripts/deploy-nextcloud.py \
  --publication-report artifacts/store-publication.json \
  --store-report artifacts/store-installation.json \
  --upgrade-report artifacts/store-upgrade.json \
  --report artifacts/deployment.json
```

The normal production command has no generic shell-hook inputs. An absent
credential, failed backup, incompatible profile, mismatched receipt or stale
target Store catalogue stops the operation instead of inventing completion.
If the target's normal catalogue has not propagated yet, retry after propagation;
the deployer does not alter Store URLs, caches, DNS or compatibility rules.

## Failure, retry and recovery

The runner's private `active.json` records intent before a host mutation. A
successful deployment is retained as `deployment-<journal-id>.json`; its actual
backup archive identifier remains private. The public report contains only
release/check results, an opaque journal identifier and a hash of the backup
reference. Do not publish the state directory, AIO logs, configuration files,
backup contents, app passwords or the Borg encryption password.

If publication/Store acceptance fails, production deployment is not entered.
If production preflight fails, correct that prerequisite and retry.
If backup or update has started, an ordinary retry refuses to erase its
unfinished journal or repeat the update blindly.

For an interrupted update that actually completed and is healthy, use the same
three matching release receipts with `--reconcile-only` added to the normal
deployment command. It performs completion checks only: exact target version and
files, integrity, HTTP and unchanged core/other apps. It clears the active journal
only when those checks prove success; it does not rerun backup/update.

If the host is unhealthy or the app update failed, inspect the AIO interface and
the private journal. A backup may still be running after the CI connection ends.
Do not delete the journal or marker while AIO is backing up or restoring.
If the marker remains, compare its contents with the journal's deployment
identifier before any operator cleanup; never remove another recovery's marker.

When recovery requires rollback, use the exact identified **AIO backup restore**
through the AIO interface, restoring its coherent database, configuration, app
code and managed data. Account for newer writes since that backup. After recovery,
verify the restored versions, native integrity, HTTP and actual workspace access,
then archive the old private journal and begin a fresh release attempt.
Replacing only the old app directory is not a database rollback.

The [official backup guide](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/backup.html)
identifies the installation state that must be retained, and the
[restore guide](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/restore.html)
requires database, data and configuration together. The pipeline does not
automatically execute a full-instance restore because that can discard newer
data outside this app.

## Evidence boundary

The automated tests exercise configuration/receipt failures, real failing and
timed-out subprocesses, secret-free reporting, archive boundaries, backup
freshness, AIO command selection, ordered backup/update behavior, host locking,
idempotent completion and recovery journals with fictional fixtures.
They do not establish that a real production AIO installation has been backed
up, updated or restored. Production execution requires the configured runner
and its separate installation acceptance.
