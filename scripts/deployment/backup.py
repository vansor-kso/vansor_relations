"""Create and positively verify a new AIO Borg backup before updating the app."""

from __future__ import annotations

import re
from datetime import datetime, timezone

from .config import DeploymentError, require

ARCHIVE = re.compile(r"\d{8}_\d{6}-nextcloud-aio")
ARCHIVE_LIST = "/mnt/docker-aio-config/data/backup_archives.list"

# An exclusive, identifiable marker suppresses the reviewed AIO entrypoint's
# core/all-app/companion update branches on the one normal backup restart.
CREATE_MARKER = r"""
$p = $argv[1] . '/skip.update';
$f = fopen($p, 'x');
if ($f === false) { throw new \RuntimeException('Existing recovery marker'); }
fwrite($f, $argv[2]);
fclose($f);
echo json_encode(['created' => true], JSON_THROW_ON_ERROR);
"""


def archive_names(text: str) -> set[str]:
    """Read only the stable AIO archive identifiers, without dumping backup locations."""
    result = set()
    for line in text.splitlines():
        name = line.partition(",")[0].strip()
        if name:
            require(ARCHIVE.fullmatch(name) is not None, "AIO returned an unsupported backup archive list")
            result.add(name)
    require(bool(result), "Configure AIO backup and create one successful backup before enabling automatic deployment")
    return result


def timestamp(value: str) -> datetime:
    """Parse Docker UTC timestamps without accepting absent/zero dates."""
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        require(result.tzinfo is not None and result.year >= 2020, "Invalid backup execution timestamp")
        return result
    except (ValueError, AttributeError):
        raise DeploymentError("Docker returned an invalid backup execution timestamp") from None


def verify_backup(before: set[str], after: set[str], state: dict, mode: str, started: datetime) -> str:
    """Require a newly completed successful backup, not merely a successful wrapper exit."""
    require(mode == "backup", "The AIO Borg container was not in backup mode")
    require(state.get("Running") is False and state.get("Status") == "exited" and state.get("ExitCode") == 0
            and state.get("OOMKilled") is False and not state.get("Error"),
            "The actual Borg backup process did not finish successfully")
    began, ended = timestamp(state.get("StartedAt")), timestamp(state.get("FinishedAt"))
    require(began.timestamp() >= started.timestamp() - 2 and ended >= began and ended <= datetime.now(timezone.utc),
            "Borg success belongs to an older or inconsistent backup execution")
    created = after - before
    require(len(created) == 1, "The new successful AIO backup could not be identified unambiguously")
    return created.pop()


def backup(aio, data_directory: str, run_id: str, save) -> dict:
    """Run the standard AIO backup with updates suppressed and retain its exact recovery ID."""
    before = archive_names(aio.docker("exec", aio.config.master, "cat", ARCHIVE_LIST, limit=200_000))
    save(phase="marker-preparing", markerCreated=None)
    require(aio.php(CREATE_MARKER, data_directory, "vansor-deployment:" + run_id).get("created") is True,
            "Could not reserve the AIO restart update-suppression marker")
    started = datetime.now(timezone.utc)
    save(phase="backup-running", markerCreated=True, backupStartedAt=started.isoformat())
    # The wrapper may exit zero after a failure. Never use that exit alone.
    aio.docker("exec", "--env", "AUTOMATIC_UPDATES=0", "--env", "DAILY_BACKUP=1",
               "--env", "START_CONTAINERS=1", "--env", "CHECK_BACKUP=0",
               aio.config.master, "/daily-backup.sh", timeout=aio.config.backup_timeout, limit=1_000_000)
    after = archive_names(aio.docker("exec", aio.config.master, "cat", ARCHIVE_LIST, limit=200_000))
    state = aio.inspect(aio.config.borg, "State")
    # Do not request Config.Env wholesale: it can contain the Borg passphrase.
    mode = aio.docker("inspect", "--format",
                      '{{range .Config.Env}}{{if eq . "BORG_MODE=backup"}}backup{{end}}{{end}}',
                      aio.config.borg, limit=4096)
    archive = verify_backup(before, after, state, mode, started)
    save(phase="backup-verified", backupArchive=archive, backupVerified=True)
    aio.wait_ready()
    # The reviewed entrypoint removes this marker itself after startup.
    aio.docker("exec", aio.config.nextcloud, "test", "!", "-e", data_directory + "/skip.update")
    save(markerCreated=False)
    return {"archive": archive, "verified": True, "managedDataIncluded": True,
            "method": "aio-borg-daily-backup", "automaticContainerUpdates": False}
