"""Keep a private durable checkpoint across job cancellation or an uncertain update."""

from __future__ import annotations

import fcntl
import json
import os
import secrets
import stat
from pathlib import Path

from .config import DeploymentError, require


class Journal:
    """Serialize host updates and never silently erase an unfinished mutation."""

    def __init__(self, directory: Path):
        self.directory = directory
        self.path = directory / "active.json"
        self.data = {}
        self.handle = None

    def __enter__(self):
        """Take a nonblocking host lock; validate any previous active checkpoint."""
        descriptor = os.open(self.directory / "deploy.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        self.handle = os.fdopen(descriptor, "r+")
        info = os.fstat(descriptor)
        require(info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o600,
                "The host deployment lock must be privately owned by the runner")
        try:
            fcntl.flock(self.handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.handle.close()
            raise DeploymentError("Another deployment process owns this host's update lock") from None
        if self.path.exists():
            require(not self.path.is_symlink() and self.path.stat().st_size <= 2_000_000,
                    "The existing deployment journal is unsafe or oversized")
            try:
                self.data = json.loads(self.path.read_text())
            except ValueError:
                raise DeploymentError("The deployment journal needs operator inspection") from None
            require(isinstance(self.data, dict), "The deployment journal is invalid")
        return self

    def save(self, **updates):
        """Atomically persist intent before each irreversible host-side phase."""
        self.data.update(updates)
        temporary = self.directory / ("checkpoint-" + secrets.token_hex(12) + ".tmp")
        with temporary.open("x", encoding="utf-8") as handle:
            os.chmod(temporary, 0o600)
            json.dump(self.data, handle, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, self.path)
        descriptor = os.open(self.directory, os.O_RDONLY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)

    def complete(self):
        """Retain the private backup identity after a proven successful update."""
        require(self.data.get("status") == "passed", "Only a verified deployment can clear its active journal")
        destination = self.directory / ("deployment-" + self.data["runId"] + ".json")
        require(not destination.exists(), "A completed deployment receipt already exists")
        os.replace(self.path, destination)

    def __exit__(self, *_):
        """Release only the OS lock; an unfinished active journal remains durable."""
        if self.handle:
            self.handle.close()
