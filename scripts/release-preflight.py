#!/usr/bin/env python3
"""Check that a manually selected release tag identifies this exact clean source."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TAG = re.compile(r"v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?")


def preflight(tag: str, root: Path = ROOT) -> dict:
    """Reject mutable branches, mismatched versions, dirty sources and unsafe tags."""
    if not TAG.fullmatch(tag):
        raise ValueError("Select an existing v<SemVer> tag, such as v0.1.1")
    version = json.loads((root / "package.json").read_text())["version"]
    native = ET.parse(root / "nextcloud/vansor_relations/appinfo/info.xml").getroot().findtext("version")
    if tag != "v" + version or native != version:
        raise ValueError("Release tag, package.json and native info.xml versions must match exactly")

    def git(*args: str) -> str:
        result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True)
        return result.stdout.strip()

    head = git("rev-parse", "HEAD")
    if git("rev-parse", "--verify", "refs/tags/" + tag + "^{commit}") != head:
        raise ValueError("The selected release tag does not identify the checked-out source commit")
    # Ignored build output is expected, but every source file that may enter the
    # runtime package must be represented by the immutable source tag.
    if git("status", "--porcelain", "--untracked-files=all"):
        raise ValueError("Release source has tracked modifications or untracked source files; commit and tag the exact tested tree first")
    return {"appId": "vansor_relations", "version": version, "tag": tag,
            "commit": head, "prerelease": "-" in version}


def main() -> None:
    """Print public source provenance, never signing credentials."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--github-output", type=Path, help="Optional Actions output file for the resolved source commit")
    args = parser.parse_args()
    report = preflight(args.tag)
    if args.github_output:
        with args.github_output.open("a") as handle:
            handle.write("commit=" + report["commit"] + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
