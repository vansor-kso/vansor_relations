#!/usr/bin/env python3
"""Verify app-password discovery and CRUD through a disposable loopback listener."""

from __future__ import annotations

import argparse
import json
import socket
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def verify(server_root: Path, php: str, port: int) -> dict:
    """Own only this fixture's listener and return the PHP test's sanitized report."""
    if not (server_root.parent / "setup-report.json").is_file() or not 1 <= port <= 65535:
        raise ValueError("Use a setup.py-created disposable instance and a valid local port")
    fixture = ROOT / "tests/native-integration/agent-http.php"
    origin = f"http://127.0.0.1:{port}"
    for rejected_origin, rejected_user in (("https://example.invalid:8997", "admin"), (origin, "unrelated-person")):
        rejected = subprocess.run([php, str(fixture), str(server_root), rejected_origin, rejected_user],
                                  capture_output=True, timeout=15)
        if rejected.returncode != 1:
            raise AssertionError("Fixture guard accepted an external origin or unrelated account")
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([php, "-S", f"127.0.0.1:{port}", "-t", str(server_root)],
                                  cwd=server_root, stdout=logs, stderr=logs)
        try:
            for attempt in range(50):
                if server.poll() is not None:
                    raise RuntimeError("The disposable agent listener exited")
                try:
                    with socket.create_connection(("127.0.0.1", port), timeout=.2):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError("The disposable agent listener did not become ready")
            result = subprocess.run([php, str(fixture), str(server_root), origin, "admin"],
                                    cwd=ROOT, capture_output=True, text=True, timeout=180)
            try:
                report = json.loads(result.stdout)
            except ValueError as error:
                raise RuntimeError("Native agent acceptance did not return its sanitized JSON report") from error
            report["fixtureGuardChecksPassed"] = 2
            if result.returncode and not report.get("failed"):
                report.update(failed=1, failure="Native agent acceptance exited unsuccessfully")
            return report
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)


def main() -> None:
    """Run isolated acceptance without exposing passwords, app tokens or responses."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--php", default="php")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    report = verify(args.server_root.resolve(), args.php, args.port)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"suite": report["suite"], "passed": report["passed"], "failed": report["failed"],
                      "fixtureGuardChecksPassed": report["fixtureGuardChecksPassed"]}))
    raise SystemExit(1 if report["failed"] else 0)


if __name__ == "__main__":
    main()
