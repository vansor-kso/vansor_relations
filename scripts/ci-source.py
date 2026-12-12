#!/usr/bin/env python3
"""Run source release gates once and retain their actual execution evidence."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def execute(label: str, argv: list[str], reports: Path, *, root: Path = ROOT) -> dict:
    """Retain the selected command's output and its actual nonzero exit status."""
    started = time.monotonic()
    path = reports / (label + ".log")
    timed_out = False
    with path.open("w") as stream:
        try:
            result = subprocess.run(argv, cwd=root, stdout=stream, stderr=subprocess.STDOUT, timeout=1800)
            code = result.returncode
        except subprocess.TimeoutExpired:
            code, timed_out = 124, True
            stream.write("\nSource check exceeded its execution limit.\n")
    return {"check": label, "status": "passed" if code == 0 else "failed",
            "exitCode": code, "seconds": round(time.monotonic() - started, 2),
            "timedOut": timed_out, "log": path.name}


def commands() -> list[tuple[str, list[str]]]:
    """Declare the source gates; native server/database checks run in separate jobs."""
    return [
        ("dependency-audit", ["npm", "audit", "--audit-level=moderate"]),
        ("javascript", ["npm", "test"]),
        ("source-contract", ["npm", "run", "check"]),
        ("operator-helpers", [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "*_test.py"]),
        ("browser-helpers", [sys.executable, "-m", "unittest", "discover", "-s", "tests/browser", "-p", "test_*.py"]),
        ("operator-package", [sys.executable, "scripts/package-agent-skill.py", "--source", "docs/agent-skill", "--check"]),
        ("document-mirrors", [sys.executable, "scripts/check-document-mirrors.py"]),
        ("production-builds", ["npm", "run", "build"]),
        ("php-syntax", [sys.executable, "-c",
          "import pathlib,subprocess; [subprocess.run(['php','-l',str(p)],check=True) for p in sorted(pathlib.Path('nextcloud/vansor_relations').rglob('*.php'))]"]),
        ("php-domain", ["php", "nextcloud/vansor_relations/tests/run.php"]),
        ("public-api", ["php", "scripts/check-public-api.php"]),
        ("docker-helpers", [sys.executable, "-m", "unittest", "discover", "-s", "docker/tests", "-p", "test_*.py"]),
        ("addon-helpers", ["node", "--test", *[str(p.relative_to(ROOT)) for p in sorted((ROOT / "docker/tests").glob("*.test.mjs"))]]),
        ("unsigned-package", [sys.executable, "scripts/release-native.py"]),
        ("source-package", [sys.executable, "scripts/release-source.py", "--format", "zip"]),
    ]


def run(reports: Path) -> dict:
    """Stop at a failed gate and persist an honest partial execution record."""
    reports.mkdir(parents=True, exist_ok=True)
    report = {"status": "failed", "checks": [], "productionAccessed": False}
    try:
        report["sourceCommit"] = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        report["version"] = json.loads((ROOT / "package.json").read_text())["version"]
        for label, argv in commands():
            row = execute(label, argv, reports)
            report["checks"].append(row)
            print(f"{label}: {row['status']}", flush=True)
            if row["exitCode"]:
                return report
        archive = ROOT / "artifacts" / ("vansor_relations-" + report["version"] + "-unsigned.tar.gz")
        report["unsignedArchive"] = {"name": archive.name, "sha256": hashlib.sha256(archive.read_bytes()).hexdigest()}
        report["status"] = "passed"
        return report
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        report["errorType"] = type(error).__name__
        return report
    finally:
        (reports / "source.json").write_text(json.dumps(report, indent=2) + "\n")


def main() -> None:
    """Run the exact local source checks selected by the GitLab source job."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reports", type=Path, required=True)
    args = parser.parse_args()
    report = run(args.reports.resolve())
    if report["status"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
