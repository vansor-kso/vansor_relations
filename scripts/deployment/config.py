"""Validate private deployment settings without copying them into CI artifacts."""

from __future__ import annotations

import json
import os
import re
import stat
import urllib.parse
from dataclasses import dataclass
from pathlib import Path

APP_ID = "vansor_relations"
VERSION = re.compile(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)")
SHA256 = re.compile(r"[a-f0-9]{64}")
CONTAINER = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}")


class DeploymentError(RuntimeError):
    """A bounded operator-readable failure; never include command output or secrets."""


def require(condition: bool, message: str) -> None:
    """Keep deployment guards active when Python runs with optimization enabled."""
    if not condition:
        raise DeploymentError(message)


def private_file(path: Path, limit: int) -> bytes:
    """Read an existing owner-only file and reject symlinks or oversized content."""
    require(not path.is_symlink() and path.is_file(), "A required private file is missing or is a symlink")
    info = path.stat()
    require(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) & 0o077 == 0,
            "Private configuration and password files must be owned by the runner and mode 0600")
    require(info.st_size <= limit, "A private input exceeds its size limit")
    return path.read_bytes()


def https_url(value: str) -> str:
    """Require a credential-free HTTPS origin/path, retaining Nextcloud subdirectories."""
    require(isinstance(value, str) and len(value) <= 2048 and not any(c.isspace() for c in value),
            "Configure a valid HTTPS Nextcloud URL")
    parsed = urllib.parse.urlsplit(value)
    require(parsed.scheme == "https" and bool(parsed.hostname) and parsed.username is None
            and parsed.password is None and not parsed.query and not parsed.fragment,
            "URLs must use HTTPS without embedded credentials, query or fragment")
    require(not any(piece in {".", ".."} for piece in parsed.path.split("/")),
            "URL paths cannot contain traversal segments")
    return value.rstrip("/")


@dataclass(frozen=True, repr=False)
class Config:
    """Private host settings consumed only by the protected production runner."""

    base_url: str
    workspace_id: str
    health_user: str
    state_directory: Path
    docker: tuple[str, ...] = ("docker",)
    nextcloud: str = "nextcloud-aio-nextcloud"
    master: str = "nextcloud-aio-mastercontainer"
    borg: str = "nextcloud-aio-borgbackup"
    backup_timeout: int = 21600
    readiness_timeout: int = 300


def load_config(path: Path) -> Config:
    """Load the supported AIO adapter; unsupported native hooks fail explicitly."""
    try:
        data = json.loads(private_file(path, 16384))
    except (ValueError, UnicodeError):
        raise DeploymentError("Deployment configuration must be a JSON object") from None
    allowed = {"schemaVersion", "mode", "baseUrl", "workspaceId", "healthUser", "stateDirectory",
               "dockerCommand", "nextcloudContainer", "masterContainer", "borgContainer",
               "backupTimeoutSeconds", "readinessTimeoutSeconds"}
    require(isinstance(data, dict) and not set(data) - allowed, "Unknown deployment configuration fields")
    require(data.get("schemaVersion") == 1 and data.get("mode") == "aio",
            "Automatic deployment supports configured Nextcloud AIO only; arbitrary backup hooks are unsupported")
    base_url = https_url(data.get("baseUrl", ""))
    workspace = data.get("workspaceId", "")
    require(isinstance(workspace, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", workspace) is not None,
            "Configure one existing workspace ID for the health check")
    user = data.get("healthUser", "")
    require(isinstance(user, str) and 1 <= len(user) <= 255 and ":" not in user
            and not any(ord(c) < 32 for c in user), "Configure a valid existing health-check user")
    directory = Path(data.get("stateDirectory", ""))
    require(directory.is_absolute() and ".." not in directory.parts,
            "stateDirectory must be an absolute pre-created private directory")
    require(directory.is_dir() and not directory.is_symlink(), "Create the private persistent state directory first")
    info = directory.stat()
    require(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o700,
            "The state directory must be owned by the runner and mode 0700")
    docker = data.get("dockerCommand", ["docker"])
    require(docker in (["docker"], ["sudo", "-n", "docker"]), "dockerCommand supports docker or sudo -n docker only")
    names = [data.get(key, default) for key, default in (
        ("nextcloudContainer", "nextcloud-aio-nextcloud"), ("masterContainer", "nextcloud-aio-mastercontainer"),
        ("borgContainer", "nextcloud-aio-borgbackup"))]
    require(all(isinstance(name, str) and CONTAINER.fullmatch(name) for name in names),
            "Configure valid Docker container names")
    backup_timeout = data.get("backupTimeoutSeconds", 21600)
    readiness_timeout = data.get("readinessTimeoutSeconds", 300)
    require(type(backup_timeout) is int and 60 <= backup_timeout <= 86400, "Backup timeout must be 60–86400 seconds")
    require(type(readiness_timeout) is int and 10 <= readiness_timeout <= 1800,
            "Readiness timeout must be 10–1800 seconds")
    return Config(base_url, workspace, user, directory, tuple(docker), *names, backup_timeout, readiness_timeout)


def load_password(path: Path) -> str:
    """Read a pre-provisioned app password; never include its value in exceptions."""
    try:
        value = private_file(path, 4096).decode().rstrip("\r\n")
    except UnicodeError:
        raise DeploymentError("The health password file must contain UTF-8 text") from None
    require(bool(value) and not any(ord(c) < 32 for c in value), "The health app password is missing or malformed")
    return value
