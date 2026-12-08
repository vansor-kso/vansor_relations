#!/usr/bin/env python3
"""Verify a disposable Docker review and volume persistence on a fresh CI checkout.

This does not deploy to Railway. It refuses existing local review state and
never exports credentials, container environment variables or server data.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import shutil
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("docker_review", ROOT / "scripts/docker-review.py")
review = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(review)
FIXTURE = b"Fictional VANSOR Docker persistence fixture.\n"


def file_request(client, method: str, data: bytes | None = None) -> bytes:
    """Use the signed-in session and its CSRF token for a local WebDAV fixture."""
    path = "/remote.php/dav/files/reviewadmin/ci-persistence-fixture.txt"
    request = urllib.request.Request(client.base + path, data=data, method=method, headers={
        "requesttoken": client.token,
        "Origin": client.base,
        "Content-Type": "text/plain",
    })
    with client.http.open(request, timeout=45) as response:
        expected = 201 if method == "PUT" else 200
        if response.status != expected:
            raise RuntimeError(f"Fixture WebDAV {method} returned HTTP {response.status}.")
        return response.read()


def verify_cron() -> int:
    """Run cron without a scheduled worker racing it, then restore the scheduler."""
    # Stop the whole service, including any job already launched by its daemon,
    # before the one-off container uses the same image, configuration and volume.
    review.compose("stop", "cron")
    try:
        started = int(datetime.now(timezone.utc).timestamp())
        print("Verifying an isolated explicit run of the cron service.", flush=True)
        review.compose("run", "--rm", "--no-deps", "-T", "--user", "www-data",
                       "--entrypoint", "php", "cron", "-f", "/var/www/html/cron.php", capture=True)
        print("Verifying Nextcloud recorded this cron execution.", flush=True)
        last_cron = review.compose("exec", "-T", "--user", "www-data", "nextcloud", "php", "occ",
                                   "config:app:get", "core", "lastcron", capture=True).stdout.strip()
        finished = int(datetime.now(timezone.utc).timestamp())
        # Containers share the host clock; round both bounds to the seconds used
        # by Nextcloud, and reject a timestamp left by an earlier scheduled tick.
        if not last_cron.isdigit() or not started <= int(last_cron) <= finished:
            raise RuntimeError("Nextcloud did not record this explicit cron execution.")
        return int(last_cron)
    finally:
        cron_error = sys.exc_info()[1]
        try:
            review.compose("start", "cron")
            running = review.compose("ps", "--status", "running", "--services", capture=True).stdout.splitlines()
            if "cron" not in running:
                raise RuntimeError("The scheduled cron service did not resume after the explicit run.")
        except (RuntimeError, OSError) as restart_error:
            if cron_error is not None:
                raise RuntimeError(f"{cron_error}\nCron service restart also failed: {restart_error}") from cron_error
            raise


def run(report_directory: Path) -> None:
    """Run real containers, retain only reports, then stop this disposable stack."""
    if review.STATE.exists() or review.STATE.is_symlink():
        raise ValueError("CI smoke requires a fresh checkout without .docker-review state.")
    if shutil.which("docker") is None:
        raise RuntimeError("Docker is required; no container execution was attempted.")
    # A different checkout may have created the same named Compose project.
    # Refuse its containers or retained volumes before creating local state.
    for arguments in (["ps", "--all", "--quiet"], ["volume", "ls", "--quiet"]):
        result = subprocess.run(
            ["docker", *arguments, "--filter", "label=com.docker.compose.project=vansor-nextcloud-review"],
            capture_output=True, text=True,
        )
        if result.returncode:
            raise RuntimeError("Docker could not inspect the disposable review resources.")
        if result.stdout.strip():
            raise ValueError("An existing Docker review project or volume must not be used by CI smoke.")
    if report_directory.exists():
        raise ValueError("Choose a new report directory for this CI run.")
    report_directory.mkdir(parents=True, mode=0o700)
    configuration = review.initialize(8080)
    checks = []
    report = {
        "execution": "docker-compose",
        "nextcloud": review.NEXTCLOUD_VERSION,
        "status": "failed",
        "checks": checks,
        "railwayDeployed": False,
        "productionAccessed": False,
        "credentialsExported": False,
    }
    try:
        review.compose("config", "--quiet")
        review.compose("up", "--build", "--detach", "--wait", "--wait-timeout", "600")
        review.check(configuration)
        checks.append("fresh Docker installation, real session, native shell and database API")

        review.seed(configuration)
        review.check(configuration)
        before = json.loads((review.STATE / "check-report.json").read_text(encoding="utf-8"))
        if before["records"] <= 0:
            raise RuntimeError("The explicit fictional sample did not create records.")
        shutil.copyfile(review.STATE / "check-report.json", report_directory / "before-recreate.json")
        client = review.signed_in_client(configuration)
        file_request(client, "PUT", FIXTURE)
        if file_request(client, "GET") != FIXTURE:
            raise RuntimeError("The newly uploaded Files fixture did not round-trip.")
        checks.append("fictional Relations records and a real private Files upload")

        # Compose down removes containers but retains the database and Files volumes.
        review.compose("down", "--remove-orphans")
        review.compose("up", "--detach", "--wait", "--wait-timeout", "600")
        review.check(configuration)
        after = json.loads((review.STATE / "check-report.json").read_text(encoding="utf-8"))
        shutil.copyfile(review.STATE / "check-report.json", report_directory / "after-recreate.json")
        if after["records"] != before["records"]:
            raise RuntimeError("Relations record count changed after container recreation.")
        if file_request(review.signed_in_client(configuration), "GET") != FIXTURE:
            raise RuntimeError("The Files fixture did not survive container recreation.")
        checks.append("database records, administrator login and Files persist after recreation")

        running = review.compose("ps", "--status", "running", "--services", capture=True).stdout.splitlines()
        if not {"database", "nextcloud", "cron"}.issubset(running):
            raise RuntimeError("Expected database, Nextcloud and cron services to be running.")
        last_cron = verify_cron()
        checks.append("cron service shares the installation, completes an explicit run and resumes scheduling")

        report.update({
            "status": "passed", "recordsBefore": before["records"], "recordsAfter": after["records"],
            "fileFixtureSha256": hashlib.sha256(FIXTURE).hexdigest(),
            "cronLastRun": last_cron,
            "cronVerification": "isolated explicit invocation; does not prove a five-minute scheduled tick",
        })
    finally:
        try:
            review.compose("down", "--remove-orphans")
            report["containersStopped"] = True
        except RuntimeError:
            report["containersStopped"] = False
            report["status"] = "failed"
            raise
        finally:
            report["checkedAt"] = datetime.now(timezone.utc).isoformat()
            (report_directory / "smoke.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


def main() -> None:
    """Accept only an evidence destination; credentials and origins are generated locally."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report-directory", type=Path, required=True)
    args = parser.parse_args()
    try:
        run(args.report_directory.resolve())
    except (ValueError, RuntimeError, OSError) as error:
        print(f"Docker CI smoke: {error}", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
