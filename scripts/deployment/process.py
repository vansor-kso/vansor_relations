"""Bound subprocess output and keep host configuration and command errors private."""

from __future__ import annotations

import json
import os
import selectors
import signal
import subprocess
import time

from .config import DeploymentError, require


class Runner:
    """Execute fixed argument arrays without a shell or public subprocess output."""

    def run(self, arguments: list[str], *, timeout: int = 120, limit: int = 2_000_000) -> str:
        """Bound both pipes while running; never retain unbounded host output."""
        require(timeout > 0 and limit > 0, "Command limits must be positive")
        process = None
        try:
            process = subprocess.Popen(arguments, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       start_new_session=True)
            output, error_size = bytearray(), 0
            deadline = time.monotonic() + timeout
            with selectors.DefaultSelector() as streams:
                streams.register(process.stdout, selectors.EVENT_READ, "stdout")
                streams.register(process.stderr, selectors.EVENT_READ, "stderr")
                try:
                    while streams.get_map():
                        remaining = deadline - time.monotonic()
                        if remaining <= 0:
                            raise subprocess.TimeoutExpired(arguments, timeout)
                        for selected, _ in streams.select(min(remaining, 1)):
                            chunk = os.read(selected.fileobj.fileno(), min(limit + 1, 65536))
                            if not chunk:
                                streams.unregister(selected.fileobj)
                            elif selected.data == "stdout":
                                output.extend(chunk)
                            else:
                                error_size += len(chunk)
                            require(len(output) <= limit and error_size <= limit,
                                    "Host command output exceeded its limit; reconcile the persistent deployment journal before retrying")
                    code = process.wait(timeout=max(0.001, deadline - time.monotonic()))
                finally:
                    # Terminate this local client/process group only. A Docker
                    # operation may continue remotely and needs reconciliation.
                    if process.poll() is None:
                        try:
                            os.killpg(process.pid, signal.SIGKILL)
                        except ProcessLookupError:
                            pass
                        process.wait()
                    process.stdout.close()
                    process.stderr.close()
                require(code == 0, "A host command failed; inspect the local service privately before retrying")
                return output.decode("utf-8").strip()
        except subprocess.TimeoutExpired:
            raise DeploymentError("Command timed out; reconcile the persistent deployment journal before retrying") from None
        except (OSError, UnicodeError):
            raise DeploymentError("A required local command is unavailable or returned invalid output") from None

    def json(self, arguments: list[str], *, timeout: int = 120, limit: int = 2_000_000):
        """Parse a bounded response without reflecting its body into an error."""
        try:
            return json.loads(self.run(arguments, timeout=timeout, limit=limit))
        except ValueError:
            raise DeploymentError("A host command returned invalid JSON") from None
