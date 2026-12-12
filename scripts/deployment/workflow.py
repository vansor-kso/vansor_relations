"""Coordinate configured AIO backup, one app update and verifiable recovery state."""

from __future__ import annotations

import hashlib
import os
import secrets
from datetime import datetime, timezone

from .aio import AIO_PROFILE, Aio, version_tuple
from .backup import ARCHIVE_LIST, archive_names, backup
from .config import APP_ID, Config, DeploymentError, require
from .health import check_health
from .journal import Journal


def protected_execution() -> None:
    """Reject unprotected GitLab production jobs; local operator invocations remain explicit."""
    if os.environ.get("GITLAB_CI") == "true":
        require(os.environ.get("CI_COMMIT_REF_PROTECTED") == "true",
                "Production commands require a protected GitLab ref")


def preflight(config: Config, password: str, expected_version: str, *, aio=None, health=check_health) -> dict:
    """Check all configured production prerequisites without creating a backup or marker."""
    protected_execution()
    expected_version = expected_version.removeprefix("v")
    version_tuple(expected_version)
    active = config.state_directory / "active.json"
    require(not active.exists() and not active.is_symlink(),
            "An unfinished host deployment needs recovery or reconciliation before another release")
    aio = aio or Aio(config)
    aio.profile()
    state = aio.snapshot()
    aio.compatibility(expected_version, state)
    require(version_tuple(state["appVersion"]) <= version_tuple(expected_version),
            "The installed app is newer than the requested release; downgrades are unsupported")
    data_directory = aio.storage()
    archive_names(aio.docker("exec", config.master, "cat", ARCHIVE_LIST, limit=200_000))
    health(config, password, state["appVersion"])
    return {"snapshot": state, "dataDirectory": data_directory, "checks": {
        "status": "passed", "appId": APP_ID, "expectedVersion": expected_version,
        "currentVersion": state["appVersion"], "coreVersion": state["coreVersionString"],
        "reviewedAioProfile": AIO_PROFILE["source"], "backupFacilityConfigured": True,
        "managedDataIncluded": True, "authenticatedReadOnlyHttp": True, "productionMutations": False,
    }}


def recovery_details(data: dict) -> dict:
    """Expose an opaque recovery reference without host paths or actual archive names."""
    archive = data.get("backupArchive")
    return {"journalId": data.get("runId"), "backupVerified": data.get("backupVerified", False),
            "backupReferenceSha256": hashlib.sha256(archive.encode()).hexdigest() if archive else None,
            "automaticRestorePerformed": False,
            "instructions": "Inspect the runner's private active.json and the AIO interface. Reconcile a healthy exact target with --reconcile-only; otherwise use the matching AIO backup for an operator-led coordinated restore."}


def finish(aio, config, password, release, manifest, before, journal, health):
    """Prove exact target bytes, scope and HTTP behavior before completing the receipt."""
    after = aio.snapshot()
    aio.require_unchanged(before, after, allow_app_update=True)
    require(after["appVersion"] == release["version"], "The ordinary updater did not install the expected app version")
    aio.verify_app(release, manifest)
    http = health(config, password, release["version"])
    journal.save(status="passed", phase="complete", verifiedVersion=release["version"],
                 completedAt=datetime.now(timezone.utc).isoformat())
    report = {"status": "passed", "phase": "complete", "appId": APP_ID,
              "fromVersion": before["appVersion"], "installedVersion": release["version"],
              "sourceCommit": release["sourceCommit"], "archiveSha256": release["sha256"],
              "coreVersion": after["coreVersionString"], "coreAndOtherAppsUnchanged": True,
              "trustedIntegrityVerified": True, "installedFilesMatchArchive": True,
              "nativeHttp": http, "recovery": recovery_details(journal.data)}
    journal.complete()
    return report


def deploy(config: Config, password: str, release: dict, manifest: dict, *, reconcile=False,
           aio=None, health=check_health, backup_runner=backup) -> dict:
    """Run one app-only update or verify the completion of a previously interrupted one."""
    protected_execution()
    aio = aio or Aio(config)
    report = {"status": "failed", "appId": APP_ID, "expectedVersion": release["version"],
              "productionMutations": False, "automaticRestorePerformed": False}
    try:
        with Journal(config.state_directory) as journal:
            if journal.data:
                report.update(phase="reconciliation", recovery=recovery_details(journal.data))
                require(reconcile, "An unfinished deployment exists; inspect it and use --reconcile-only for read-only completion checks")
                require(journal.data.get("version") == release["version"]
                        and journal.data.get("archiveSha256") == release["sha256"],
                        "The unfinished deployment refers to a different release")
                require(journal.data.get("backupVerified") is True,
                        "No verified backup checkpoint exists; inspect AIO before any recovery")
                aio.profile()
                aio.storage()
                before = journal.data["before"]
                result = finish(aio, config, password, release, manifest, before, journal, health)
                result["reconciledWithoutUpdate"] = True
                result["productionMutations"] = False
                return result
            require(not reconcile, "There is no unfinished deployment to reconcile")
            checked = preflight(config, password, release["version"], aio=aio, health=health)
            before = checked["snapshot"]
            if before["appVersion"] == release["version"]:
                aio.verify_app(release, manifest)
                return {**checked["checks"], "phase": "already-current", "installedVersion": release["version"],
                        "installedFilesMatchArchive": True, "trustedIntegrityVerified": True,
                        "archiveSha256": release["sha256"], "sourceCommit": release["sourceCommit"]}
            aio.selected_release(release)
            journal.save(runId=secrets.token_hex(16), status="running", phase="backup-preparing",
                         version=release["version"], archiveSha256=release["sha256"],
                         sourceCommit=release["sourceCommit"], before=before,
                         dataDirectory=checked["dataDirectory"],
                         createdAt=datetime.now(timezone.utc).isoformat())
            report.update(productionMutationAttempted=True, productionMutations=None)
            try:
                backup_runner(aio, checked["dataDirectory"], journal.data["runId"], journal.save)
                require(journal.data.get("backupVerified") is True and bool(journal.data.get("backupArchive")),
                        "A verified backup checkpoint is required before the application update")
                aio.require_unchanged(before, aio.snapshot())
                # The target's own ordinary cache may differ from the disposable acceptance server.
                aio.selected_release(release)
                journal.save(phase="update-running", updateStarted=True)
                aio.update()
                journal.save(phase="post-update-verification")
                result = finish(aio, config, password, release, manifest, before, journal, health)
                result["productionMutations"] = True
                return result
            except Exception:
                journal.save(status="failed")
                report.update(phase=journal.data.get("phase"), recovery=recovery_details(journal.data))
                if journal.data.get("markerCreated") is True or journal.data.get("backupVerified") is True:
                    report["productionMutations"] = True
                raise
    except DeploymentError as error:
        report["error"] = str(error)
    except Exception:
        report["error"] = "Deployment did not complete; inspect the private host journal and service state"
    return report
