#!/usr/bin/env python3
"""Summarize complete, matching release evidence without turning missing checks green."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
from pathlib import Path

from deployment.aio import AIO_PROFILE
from deployment.receipts import public_url
from release_acceptance.baselines import validate_receipt as validate_baseline

ROOT = Path(__file__).resolve().parents[1]
APP_ID = "vansor_relations"
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
SHA256 = re.compile(r"[0-9a-f]{64}")
MAX_RECEIPT_BYTES = 8_000_000
BROWSER_SUITES = {"desktop-native-workflow", "mobile-native-navigation"}


def matches(pattern, value) -> bool:
    """Reject non-string metadata before applying an exact format constraint."""
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def read_evidence(path: Path) -> tuple[dict | None, str | None]:
    """Read and hash one bounded object, rejecting missing files and symlinks."""
    try:
        if not path.is_file() or path.is_symlink():
            return None, None
        with path.open("rb") as stream:
            raw = stream.read(MAX_RECEIPT_BYTES + 1)
        if len(raw) > MAX_RECEIPT_BYTES:
            return None, None
        value = json.loads(raw)
        return (value, hashlib.sha256(raw).hexdigest()) if isinstance(value, dict) else (None, None)
    except (OSError, ValueError):
        return None, None


def read_receipt(path: Path) -> dict | None:
    """Return only a bounded receipt object, without echoing its arbitrary fields."""
    return read_evidence(path)[0]


def source_check_names() -> set[str]:
    """Read the source runner's declared commands without executing any of them."""
    spec = importlib.util.spec_from_file_location("ci_source", ROOT / "scripts/ci-source.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    names = [name for name, _ in module.commands()]
    if not names or len(names) != len(set(names)):
        raise ValueError("Source check declaration is empty or ambiguous")
    return set(names)


def valid_source(receipt: dict, commit: str, expected: set[str]) -> bool:
    """Require every declared command exactly once with its real successful exit."""
    checks = receipt.get("checks")
    version = receipt.get("version")
    archive = receipt.get("unsignedArchive", {})
    return (receipt.get("status") == "passed" and receipt.get("sourceCommit") == commit
            and matches(VERSION, version) and receipt.get("productionAccessed") is False
            and isinstance(checks, list) and len(checks) == len(expected)
            and all(isinstance(row, dict) and row.get("status") == "passed"
                    and type(row.get("exitCode")) is int and row["exitCode"] == 0 for row in checks)
            and {row.get("check") for row in checks} == expected
            and archive.get("name") == f"{APP_ID}-{version}-unsigned.tar.gz"
            and matches(SHA256, archive.get("sha256")))


def valid_publication(receipt: dict, version: str, commit: str) -> bool:
    """Identify the exact accepted public signed package and immutable source."""
    return (receipt.get("storeAccepted") is True and receipt.get("sourceCommit") == commit
            and matches(VERSION, version) and receipt.get("version") == version
            and matches(SHA256, receipt.get("sha256")) and type(receipt.get("files")) is int
            and 1 <= receipt["files"] <= 10000 and bool(public_url(receipt.get("download", ""))))


def valid_equivalence(receipt: dict, source: dict, source_hash: str, publication: dict, commit: str) -> bool:
    """Bind tested, signed and published bytes, file counts and source provenance."""
    files = receipt.get("unsignedFiles")
    return (receipt.get("status") == "passed" and receipt.get("appId") == APP_ID
            and receipt.get("sourceCommit") == commit and receipt.get("version") == source.get("version")
            and receipt.get("sourceTag") == "v" + source["version"]
            and receipt.get("sourceReportVerified") is True and receipt.get("sourceReportSha256") == source_hash
            and receipt.get("unsignedSha256") == source["unsignedArchive"]["sha256"]
            and receipt.get("signedSha256") == publication.get("sha256")
            and type(files) is int and files > 0 and type(receipt.get("signedFiles")) is int
            and receipt["signedFiles"] == files + 1 == publication.get("files")
            and receipt.get("onlyAddedFile") == "appinfo/signature.json"
            and all(receipt.get(key) is True for key in ("trustedSignedArchiveVerified",
                    "allTestedRuntimeFilesUnchanged", "metadataAndSchemaFilesUnchanged")))


def valid_http(receipt: dict, version: str, *, records: int | None = None, production=False) -> bool:
    """Require the actual native HTTP evidence produced by the selected checker."""
    http = receipt.get("nativeHttp", {})
    if http.get("status") != "passed" or http.get("bootstrapVersion") != version:
        return False
    if production:
        return (http.get("readOnly") is True and http.get("workspaceAccessVerified") is True
                and type(http.get("httpStatus")) is int and http["httpStatus"] == 200)
    return (http.get("bootstrapMode") == "nextcloud" and http.get("appPageStatus") == 200
            and type(http.get("initialWorkspaceRecords")) is int and http["initialWorkspaceRecords"] == records)


def valid_installation(receipt: dict, publication: dict) -> bool:
    """Require an ordinary fresh install of the complete exact published archive."""
    version, digest, files = (publication.get(key) for key in ("version", "sha256", "files"))
    return (receipt.get("status") == "passed" and receipt.get("phase") == "complete"
            and receipt.get("appId") == APP_ID and receipt.get("installationMethod") == "official-occ-app-install"
            and all(receipt.get(key) == version for key in ("expectedVersion", "installedVersion"))
            and all(receipt.get(key) == digest for key in ("expectedArchiveSha256", "archiveSha256"))
            and receipt.get("downloadUrl") == publication.get("download")
            and all(type(receipt.get(key)) is int and receipt[key] == files for key in ("expectedFiles", "installedFiles"))
            and all(receipt.get(key) is True for key in ("freshInstanceVerified", "trustedIntegrityVerified",
                                                       "trustedIntegrityAfterHttp", "installedFilesMatchArchive"))
            and all(receipt.get(key) is False for key in ("manualAppCopy", "forcedCompatibility",
                                                        "allowUnstable", "customAppStoreUrl"))
            and valid_http(receipt, version, records=0))


def valid_upgrade(receipt: dict, publication: dict, captured: dict) -> bool:
    """Bind the real update and restore rehearsal to the prepublication baseline."""
    version, commit = publication.get("version"), publication.get("sourceCommit")
    baseline = validate_baseline(captured, version, commit)
    previous = receipt.get("baseline", {})
    return (receipt.get("status") == "passed" and receipt.get("phase") == "complete"
            and receipt.get("appId") == APP_ID and receipt.get("suite") == "ordinary-store-upgrade-and-restore"
            and receipt.get("upgradeMethod") == "official-occ-app-update" and receipt.get("productionAccessed") is False
            and all(receipt.get(key) == version for key in ("expectedVersion", "updatedVersion"))
            and receipt.get("sourceCommit") == commit and receipt.get("expectedArchiveSha256") == publication.get("sha256")
            and receipt.get("downloadUrl") == publication.get("download")
            and all(receipt.get(key) is True for key in ("updatedFilesMatchArchive", "trustedIntegrityVerified",
                    "coordinatedRestoreVerified", "coreAndOtherAppsUnchanged"))
            and all(previous.get(key) == baseline[key] for key in ("version", "archiveSha256", "files"))
            and previous.get("trustedIntegrityVerified") is True and previous.get("storeArchiveSignatureVerified") is True
            and previous.get("installationMethod") == "manual-copy-of-verified-prior-published-signed-package"
            and previous.get("ordinaryOldVersionStoreInstallClaimed") is False
            and receipt.get("restoredVersion") == baseline["version"]
            and type(receipt.get("preservedFixtureRecords")) is int and receipt["preservedFixtureRecords"] == 5
            and valid_http(receipt, version, records=5))


def valid_preflight(receipt: dict, version: str) -> bool:
    """Accept only the complete read-only production prerequisite receipt."""
    return (receipt.get("status") == "passed" and receipt.get("appId") == APP_ID
            and receipt.get("expectedVersion") == version and matches(VERSION, receipt.get("currentVersion"))
            and matches(VERSION, receipt.get("coreVersion"))
            and receipt.get("reviewedAioProfile") == AIO_PROFILE["source"]
            and receipt.get("productionMutations") is False
            and all(receipt.get(key) is True for key in ("backupFacilityConfigured", "managedDataIncluded",
                                                       "authenticatedReadOnlyHttp")))


def valid_browser(receipt: dict, version: str, commit: str) -> bool:
    """Require both real browser suites, native persistence and complete fixture cleanup."""
    tests, assets = receipt.get("tests", {}), receipt.get("assets", [])
    expected_assets = {"js/vansor_relations-main.js", "css/vansor_relations-main.css"}
    return (receipt.get("schemaVersion") == 1 and receipt.get("status") == "passed"
            and receipt.get("sourceCommit") == commit and receipt.get("version") == version
            and receipt.get("sourceDirty") is False and receipt.get("framework") == "@playwright/test"
            and receipt.get("frameworkVersion") == "1.65.2" and receipt.get("browser") == "chromium"
            and matches(re.compile(r"[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+"), receipt.get("browserVersion"))
            and all(receipt.get(key) is True for key in ("browserExecuted", "fictionalFixture", "fixtureCreated",
                                                        "nativePersistenceVerified", "cleanupVerified"))
            and tests == {"expected": 2, "passed": 2, "failed": 0, "skipped": 0}
            and all(type(value) is int for value in tests.values())
            and all(isinstance(receipt.get(key), list) and len(receipt[key]) == 2
                    and set(receipt[key]) == BROWSER_SUITES for key in ("suiteNames", "passedSuites"))
            and isinstance(assets, list) and len(assets) == 2
            and all(matches(SHA256, row.get("sha256")) and type(row.get("bytes")) is int
                    and row["bytes"] > 0 for row in assets)
            and {row.get("path") for row in assets} == expected_assets)


def valid_deployment(receipt: dict, publication: dict, commit: str) -> bool:
    """Distinguish a verified update, an explicit reconciliation and an unchanged target."""
    version = publication.get("version")
    if not (receipt.get("status") == "passed" and receipt.get("appId") == APP_ID
            and receipt.get("installedVersion") == version and receipt.get("sourceCommit") == commit
            and receipt.get("archiveSha256") == publication.get("sha256")
            and receipt.get("installedFilesMatchArchive") is True and receipt.get("trustedIntegrityVerified") is True):
        return False
    if receipt.get("phase") == "already-current":
        return valid_preflight(receipt, version) and receipt.get("currentVersion") == version
    recovery = receipt.get("recovery", {})
    return (receipt.get("phase") == "complete" and receipt.get("coreAndOtherAppsUnchanged") is True
            and matches(VERSION, receipt.get("fromVersion")) and matches(VERSION, receipt.get("coreVersion"))
            and valid_http(receipt, version, production=True) and recovery.get("backupVerified") is True
            and recovery.get("automaticRestorePerformed") is False
            and matches(SHA256, recovery.get("backupReferenceSha256"))
            and matches(re.compile(r"[0-9a-f]{32}"), recovery.get("journalId"))
            and (receipt.get("productionMutations") is True
                 or (receipt.get("productionMutations") is False and receipt.get("reconciledWithoutUpdate") is True)))


def summarize(artifacts: Path, action: str, commit: str) -> dict:
    """Require the selected flow and retain only fixed labels and validated provenance."""
    if action not in {"verify", "release", "release-and-update"} or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Select a supported action and exact source commit.")
    gates = []
    source, source_hash = read_evidence(artifacts / "checks/source.json")
    source = source or {}
    version = source.get("version") if matches(VERSION, source.get("version")) else None
    publication = read_receipt(artifacts / "store-publication.json") or {}
    captured = read_receipt(artifacts / "store-baseline.json") or {}

    def add(name: str, path: str, valid) -> None:
        """Keep absent and malformed evidence red without exporting untrusted payloads."""
        receipt, _ = read_evidence(artifacts / path)
        passed = False
        if receipt is not None:
            try:
                passed = bool(valid(receipt))
            except (AttributeError, KeyError, TypeError, ValueError, RuntimeError):
                passed = False
        gates.append({"gate": name, "evidence": path, "status": "passed" if passed else "failed-or-missing",
                      "receiptPresent": receipt is not None})

    expected_checks = source_check_names()
    add("Source, build and package", "checks/source.json", lambda r: valid_source(r, commit, expected_checks))
    for database, php in (("sqlite", "8.3"), ("sqlite", "8.4"), ("sqlite", "8.5"), ("pgsql", "8.4"), ("mysql", "8.4")):
        add(f"{database} / PHP {php}", f"native/{database}/php{php}/suite.json",
            lambda r, db=database, runtime=php:
                r.get("status") == "passed" and r.get("sourceCommit") == commit and r.get("database") == db
                and matches(re.compile(re.escape(runtime) + r"\.[0-9]+[A-Za-z0-9.+-]*"), r.get("phpVersion"))
                and (db != "sqlite" or runtime != "8.4" or all(r.get(key) is True for key in
                     ("companions", "lifecycle", "releaseHelperTestsExecuted"))))
    add("Desktop and mobile browser", "browser/report.json", lambda r: valid_browser(r, version, commit))
    add("Docker build, persistence and cron", "docker/smoke.json",
        lambda r: r.get("status") == "passed" and r.get("execution") == "docker-compose" and r.get("sourceCommit") == commit
        and all(r.get(key) is True for key in ("containersStopped", "fixtureVolumesRemoved", "fixtureCredentialsRemoved"))
        and all(r.get(key) is False for key in ("productionAccessed", "credentialsExported", "railwayDeployed"))
        and type(r.get("recordsBefore")) is int and r["recordsBefore"] > 0 and r.get("recordsAfter") == r["recordsBefore"]
        and matches(SHA256, r.get("fileFixtureSha256")) and type(r.get("cronLastRun")) is int and r["cronLastRun"] > 0)
    if action != "verify":
        add("Protected exact source", "release-preflight.json",
            lambda r: r.get("status") == "passed" and r.get("commit") == commit and r.get("version") == version
            and r.get("appId") == APP_ID and r.get("tag") == "v" + version and r.get("protectedPublicTagVerified") is True)
        add("Signing configuration", "release-configuration.json",
            lambda r: r.get("status") == "passed" and r.get("appId") == APP_ID
            and r.get("existingKeyMatchesCertificate") is True and r.get("certificateIdentityAndExpiryVerified") is True
            and r.get("publicationAttempted") is False and r.get("secretsExported") is False)
        add("Prior signed Store baseline", "store-baseline.json", lambda r: bool(validate_baseline(r, version, commit)))
        add("Tested package and trusted signed package", "artifact-equivalence.json",
            lambda r: valid_equivalence(r, source, source_hash, publication, commit))
        add("App Store publication", "store-publication.json", lambda r: valid_publication(r, version, commit))
        add("Ordinary fresh Store installation", "store-installation.json", lambda r: valid_installation(r, publication))
        add("Ordinary Store upgrade and coordinated restore", "store-upgrade.json", lambda r: valid_upgrade(r, publication, captured))
    if action == "release-and-update":
        add("Read-only production preflight", "production-preflight.json",
            lambda r: r.get("phase") == "preflight" and valid_preflight(r, version))
        add("Production version and health", "deployment.json", lambda r: valid_deployment(r, publication, commit))
    passed = all(gate["status"] == "passed" for gate in gates)
    return {"schemaVersion": 1, "appId": APP_ID, "sourceCommit": commit, "version": version,
            "requestedAction": action, "gates": gates, "status": "passed" if passed else "failed-or-incomplete",
            "publicationRequired": action != "verify", "productionUpdateRequired": action == "release-and-update",
            "productionOutcome": "not-requested" if action != "release-and-update" else
                ("accepted" if gates[-1]["status"] == "passed" else "failed-or-incomplete"),
            "privateBackupsOrCredentialsIncluded": False}


def markdown(report: dict) -> str:
    """Render fixed gate labels without copying arbitrary receipt data."""
    lines = ["# VANSOR full update result", "", f"**Result:** {report['status']}",
             f"**Requested action:** {report['requestedAction']}", f"**Source:** {report['sourceCommit']}", "",
             "| Gate | Result | Evidence |", "| --- | --- | --- |"]
    lines += [f"| {g['gate']} | {g['status']} | {g['evidence']} |" for g in report["gates"]]
    lines += ["", "A missing, failed or mismatched receipt is not success. Retry the failed job in the",
              "original tagged pipeline to reuse its verified artifacts. Publication, catalogue",
              "availability and production acceptance remain separate recorded outcomes.",
              "An already-current production version is verified without another backup or update.",
              "For an interrupted AIO update, read the private host journal and follow docs/DEPLOYMENT.md;",
              "do not replace old app code as a substitute for a coordinated restore.", ""]
    return "\n".join(lines)


def main() -> None:
    """Write sanitized JSON and Markdown even when previous jobs did not finish."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--action", choices=("verify", "release", "release-and-update"), required=True)
    parser.add_argument("--artifacts", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--markdown", type=Path, required=True)
    parser.add_argument("--source-commit", default=os.environ.get("CI_COMMIT_SHA", ""))
    args = parser.parse_args()
    result = summarize(args.artifacts, args.action, args.source_commit)
    for path in (args.report, args.markdown):
        path.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, indent=2) + "\n")
    args.markdown.write_text(markdown(result))
    print(json.dumps({"status": result["status"], "requiredGates": len(result["gates"]),
                      "passedGates": sum(g["status"] == "passed" for g in result["gates"])}))
    if result["status"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
