#!/usr/bin/env python3
"""Install a pinned earlier version, upgrade it, and restore DB/Files/config/app together.

Only a newly created disposable target is accepted. No HTTP listener, scheduled
jobs, external databases or production credentials are used by this rehearsal.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tarfile
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / "tests/native-integration/fixtures/upgrade-alpha16.tar.gz"
BASELINE_SHA256 = "3535c0ea3ede9504693afd438c308ed9d49f97f3f6051617470a048dcd8d6034"


def run(argv: list[str], cwd: Path | None = None) -> str:
    """Run a bounded fixture command without printing password-bearing arguments."""
    result = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, timeout=600)
    if result.returncode:
        raise RuntimeError(f"Fixture command {Path(argv[0]).name} failed: {result.stdout}\n{result.stderr}")
    return result.stdout.strip()


def rehearse(target: Path, current_app: Path, php: str,
             server_archive: Path | None = None, server_sha256: str | None = None,
             stable_014: Path | None = None) -> dict:
    """Prove a real previous-version upgrade and coordinated full-state rollback."""
    if target.exists() and any(target.iterdir()):
        raise ValueError("Lifecycle test requires a new empty --target; existing instances are never accepted")
    archive_path = stable_014 or BASELINE
    expected_hash = "718091f5904aae04262a546481507d5ad3445e9fc2ac47159f6b9eb15facbaf3" if stable_014 else BASELINE_SHA256
    previous = "0.1.4" if stable_014 else "0.1.0-alpha.16"
    if hashlib.sha256(archive_path.read_bytes()).hexdigest() != expected_hash:
        raise ValueError("The pinned previous-version fixture checksum changed")
    version = ET.parse(current_app / "appinfo/info.xml").getroot().findtext("version")
    if version == previous:
        raise ValueError("A newer candidate is required for an actual upgrade rehearsal")
    target.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vansor-lifecycle-") as temporary_name:
        temporary = Path(temporary_name)
        baseline = temporary / "baseline"
        baseline.mkdir()
        with tarfile.open(archive_path, "r:gz") as archive:
            archive.extractall(baseline, filter="data")
        setup = [sys.executable, str(ROOT / "tests/native-integration/setup.py"), "--target", str(target),
                 "--app-dir", str(baseline / "vansor_relations"), "--php", php]
        if server_archive:
            setup.extend(["--server-archive", str(server_archive), "--server-sha256", server_sha256 or ""])
        run(setup)
        server = target / "nextcloud"
        app = server / "apps/vansor_relations"
        data = target / "data"
        config = server / "config"
        manifest = temporary / "fixture.json"

        def occ(*args: str) -> str:
            return run([php, str(server / "occ"), *args], cwd=server)

        def snapshot(phase: str) -> dict:
            return json.loads(run([php, str(ROOT / "tests/native-integration/lifecycle-fixture.php"),
                                   str(server), phase, str(manifest)], cwd=server))

        if stable_014:
            occ("integrity:check-app", "vansor_relations")
        if occ("config:app:get", "vansor_relations", "installed_version") != previous:
            raise RuntimeError("The actual previous application did not install")
        if occ("config:system:get", "dbtype") not in {"sqlite", "sqlite3"} or Path(occ("config:system:get", "datadirectory")).resolve() != data.resolve():
            raise RuntimeError("Lifecycle fixture must use its own local SQLite data directory")
        before = snapshot("seed")
        occ("maintenance:mode", "--on")
        backup = temporary / "backup"
        backup.mkdir()
        # All CLI processes have exited and no server/cron process is started.
        for name, source in (("data", data), ("config", config), ("app", app)):
            shutil.copytree(source, backup / name)
        shutil.rmtree(app)
        shutil.copytree(current_app, app)
        occ("upgrade")
        occ("maintenance:mode", "--off")
        if occ("config:app:get", "vansor_relations", "installed_version") != version:
            raise RuntimeError("Nextcloud did not complete the candidate upgrade")
        if snapshot("read") != before:
            raise AssertionError("Upgrade changed existing records, IDs, money, dates, ACL, Files or connector settings")
        changed = snapshot("mutate")
        if changed == before or changed["fileHash"] == before["fileHash"] or changed["records"] == before["records"]:
            raise AssertionError("Post-backup mutations did not exercise both database and file restoration")
        occ("maintenance:mode", "--on")
        for name, destination in (("data", data), ("config", config), ("app", app)):
            shutil.rmtree(destination)
            shutil.copytree(backup / name, destination)
        occ("maintenance:mode", "--off")
        if snapshot("read") != before or occ("config:app:get", "vansor_relations", "installed_version") != previous:
            raise AssertionError("Coordinated restore did not recover exact baseline state and code version")
        return {"suite": "native-upgrade-and-restore", "status": "passed", "from": previous,
                "to": version, "restoredVersion": previous, "database": "sqlite", "nextcloud": "35.0.3",
                "baselineSha256": expected_hash, "checks": [
                    "Real previous app installs and seeds five linked fictional records",
                    "Nextcloud upgrades actual previous code to the candidate",
                    "Record IDs, amounts, dates, ACL, File IDs/content and settings survive",
                    "Post-backup edits change both persisted records and Files",
                    "Coordinated database, Files, configuration and app restore recovers exact baseline",
                ]}


def main() -> None:
    """Create only a new isolated fixture and save its nonsecret verification report."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", required=True, type=Path)
    parser.add_argument("--current-app", required=True, type=Path)
    parser.add_argument("--php", default="php")
    parser.add_argument("--server-archive", type=Path)
    parser.add_argument("--server-sha256")
    parser.add_argument("--stable-014", type=Path, help="Use the pinned, signed 0.1.4 archive instead of the alpha fixture")
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    report = rehearse(args.target.resolve(), args.current_app.resolve(), args.php, args.server_archive, args.server_sha256, args.stable_014)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
