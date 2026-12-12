"""Prove complete release summaries reject missing, mismatched and partial evidence."""
import copy
import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
SPEC = importlib.util.spec_from_file_location("release_summary", ROOT / "scripts/release-summary.py")
summary = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(summary)

COMMIT, VERSION, DIGEST = "1" * 40, "0.1.5", "b" * 64
APP_ID = "vansor_relations"


def fixture_receipts():
    """Model the real producers' public field contracts using fictional evidence only."""
    unsigned = "a" * 64
    download = "https://example.com/vansor_relations-0.1.5-signed.tar.gz"
    native_http = {"status": "passed", "bootstrapMode": "nextcloud", "bootstrapVersion": VERSION,
                   "appPageStatus": 200, "initialWorkspaceRecords": 0}
    baseline = {"version": "0.1.4", "download": "https://example.com/prior.tar.gz",
                "signature": "ZmljdGlvbmFsIHNpZ25hdHVyZQ==", "archiveSha256": "c" * 64, "files": 4,
                "trustedIntegrityVerified": True, "storeArchiveSignatureVerified": True}
    receipts = {
        "checks/source.json": {"status": "passed", "sourceCommit": COMMIT, "version": VERSION,
            "productionAccessed": False, "checks": [
                {"check": name, "status": "passed", "exitCode": 0} for name in sorted(summary.source_check_names())],
            "unsignedArchive": {"name": f"{APP_ID}-{VERSION}-unsigned.tar.gz", "sha256": unsigned}},
        "browser/report.json": {"schemaVersion": 1, "status": "passed", "sourceCommit": COMMIT,
            "version": VERSION, "browserExecuted": True, "framework": "@playwright/test",
            "frameworkVersion": "1.65.2", "browser": "chromium", "fictionalFixture": True, "cleanupVerified": True,
            "sourceDirty": False, "fixtureCreated": True, "nativePersistenceVerified": True,
            "browserVersion": "149.0.7827.2", "passedSuites": sorted(summary.BROWSER_SUITES),
            "assets": [{"path": path, "sha256": "9" * 64, "bytes": 123}
                       for path in ("js/vansor_relations-main.js", "css/vansor_relations-main.css")],
            "tests": {"expected": 2, "passed": 2, "failed": 0, "skipped": 0},
            "suiteNames": sorted(summary.BROWSER_SUITES)},
        "docker/smoke.json": {"status": "passed", "execution": "docker-compose", "sourceCommit": COMMIT,
            "containersStopped": True, "fixtureVolumesRemoved": True, "productionAccessed": False,
            "fixtureCredentialsRemoved": True,
            "credentialsExported": False, "railwayDeployed": False, "recordsBefore": 5, "recordsAfter": 5,
            "fileFixtureSha256": "d" * 64, "cronLastRun": 1796770000},
        "release-preflight.json": {"status": "passed", "commit": COMMIT, "version": VERSION,
            "appId": APP_ID, "tag": "v" + VERSION, "protectedPublicTagVerified": True},
        "release-configuration.json": {"status": "passed", "appId": APP_ID,
            "existingKeyMatchesCertificate": True, "certificateIdentityAndExpiryVerified": True,
            "publicationAttempted": False, "secretsExported": False},
        "store-baseline.json": {"schemaVersion": 1, "status": "captured", "appId": APP_ID,
            "targetVersion": VERSION, "sourceCommit": COMMIT, "capturedAt": "2026-12-09T01:02:03+00:00",
            "source": {"kind": "official-app-store-catalogue", "url": "https://apps.nextcloud.com/api/v1/apps.json"},
            "baseline": baseline},
        "artifact-equivalence.json": {"status": "passed", "appId": APP_ID, "sourceCommit": COMMIT,
            "version": VERSION, "sourceTag": "v" + VERSION, "sourceReportVerified": True,
            "sourceReportSha256": "set-by-writer", "unsignedSha256": unsigned, "signedSha256": DIGEST,
            "unsignedFiles": 3, "signedFiles": 4, "onlyAddedFile": "appinfo/signature.json",
            "trustedSignedArchiveVerified": True, "allTestedRuntimeFilesUnchanged": True,
            "metadataAndSchemaFilesUnchanged": True},
        "store-publication.json": {"storeAccepted": True, "sourceCommit": COMMIT, "version": VERSION,
            "sha256": DIGEST, "files": 4, "download": download},
        "store-installation.json": {"status": "passed", "phase": "complete", "appId": APP_ID,
            "installationMethod": "official-occ-app-install", "expectedVersion": VERSION,
            "installedVersion": VERSION, "expectedArchiveSha256": DIGEST, "archiveSha256": DIGEST,
            "expectedFiles": 4, "installedFiles": 4, "downloadUrl": download,
            "freshInstanceVerified": True, "trustedIntegrityVerified": True, "trustedIntegrityAfterHttp": True,
            "installedFilesMatchArchive": True, "manualAppCopy": False, "forcedCompatibility": False,
            "allowUnstable": False, "customAppStoreUrl": False, "nativeHttp": native_http},
        "store-upgrade.json": {"status": "passed", "phase": "complete", "appId": APP_ID,
            "suite": "ordinary-store-upgrade-and-restore", "upgradeMethod": "official-occ-app-update",
            "productionAccessed": False, "expectedVersion": VERSION, "updatedVersion": VERSION,
            "expectedArchiveSha256": DIGEST, "sourceCommit": COMMIT, "downloadUrl": download,
            "updatedFilesMatchArchive": True, "trustedIntegrityVerified": True,
            "coordinatedRestoreVerified": True, "coreAndOtherAppsUnchanged": True,
            "baseline": {**baseline, "installationMethod": "manual-copy-of-verified-prior-published-signed-package",
                         "ordinaryOldVersionStoreInstallClaimed": False},
            "restoredVersion": "0.1.4", "preservedFixtureRecords": 5,
            "nativeHttp": {**native_http, "initialWorkspaceRecords": 5}},
        "production-preflight.json": {"status": "passed", "phase": "preflight", "appId": APP_ID,
            "expectedVersion": VERSION, "currentVersion": "0.1.4", "coreVersion": "35.0.3",
            "reviewedAioProfile": summary.AIO_PROFILE["source"], "backupFacilityConfigured": True,
            "managedDataIncluded": True, "authenticatedReadOnlyHttp": True, "productionMutations": False},
        "deployment.json": {"status": "passed", "phase": "complete", "appId": APP_ID,
            "installedVersion": VERSION, "fromVersion": "0.1.4", "sourceCommit": COMMIT, "archiveSha256": DIGEST,
            "installedFilesMatchArchive": True, "trustedIntegrityVerified": True, "coreVersion": "35.0.3",
            "coreAndOtherAppsUnchanged": True, "productionMutations": True,
            "nativeHttp": {"status": "passed", "bootstrapVersion": VERSION, "readOnly": True,
                           "workspaceAccessVerified": True, "httpStatus": 200},
            "recovery": {"backupVerified": True, "automaticRestorePerformed": False,
                         "backupReferenceSha256": "e" * 64, "journalId": "f" * 32}},
    }
    for database, php in (("sqlite", "8.3"), ("sqlite", "8.4"), ("sqlite", "8.5"), ("pgsql", "8.4"), ("mysql", "8.4")):
        receipts[f"native/{database}/php{php}/suite.json"] = {
            "status": "passed", "sourceCommit": COMMIT, "database": database, "phpVersion": php + ".12",
            "companions": True, "lifecycle": True, "releaseHelperTestsExecuted": True}
    return receipts


class ReleaseSummaryTests(unittest.TestCase):
    """Exercise all selected flows and mismatch boundaries without running any release."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.receipts = fixture_receipts()
        self.write_all(self.receipts)

    def write(self, name, value):
        """Write exact evidence bytes so the signed source-receipt hash is meaningful."""
        path = self.directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value, indent=2) + "\n")
        return path

    def write_all(self, receipts):
        """Bind the candidate fixture to the exact source report written here."""
        for name, value in receipts.items():
            self.write(name, value)
        equivalence = copy.deepcopy(receipts["artifact-equivalence.json"])
        equivalence["sourceReportSha256"] = hashlib.sha256((self.directory / "checks/source.json").read_bytes()).hexdigest()
        self.write("artifact-equivalence.json", equivalence)

    def result(self, action="release-and-update"):
        return summary.summarize(self.directory, action, COMMIT)

    def reject(self, name, changes):
        """Reject a changed receipt while retaining all unrelated valid evidence."""
        self.write_all(self.receipts)
        value = copy.deepcopy(summary.read_receipt(self.directory / name))
        value.update(changes)
        self.write(name, value)
        self.assertEqual(self.result()["status"], "failed-or-incomplete")

    def test_complete_verify_release_and_full_update_pass_with_distinct_scope(self):
        for action, count in (("verify", 8), ("release", 15), ("release-and-update", 17)):
            with self.subTest(action=action):
                report = self.result(action)
                self.assertEqual(report["status"], "passed")
                self.assertEqual(len(report["gates"]), count)
                self.assertEqual(report["productionUpdateRequired"], action == "release-and-update")
                self.assertEqual(report["productionOutcome"], "accepted" if action == "release-and-update" else "not-requested")

    def test_every_selected_gate_is_required_and_absence_never_passes(self):
        for name in self.receipts:
            with self.subTest(missing=name):
                (self.directory / name).unlink()
                self.assertEqual(self.result()["status"], "failed-or-incomplete")
                self.write_all(self.receipts)

    def test_optional_production_does_not_invent_success_or_block_release(self):
        (self.directory / "deployment.json").unlink()
        (self.directory / "production-preflight.json").unlink()
        self.assertEqual(self.result("release")["status"], "passed")
        self.assertEqual(self.result("release")["productionOutcome"], "not-requested")
        self.assertEqual(self.result()["status"], "failed-or-incomplete")

    def test_source_requires_exact_complete_gates_and_integer_zero_exits(self):
        original = self.receipts["checks/source.json"]["checks"]
        variants = [original[:1], original[:-1], [*original, original[0]],
                    [{**original[0], "check": "invented"}, *original[1:]],
                    [{**original[0], "exitCode": 23}, *original[1:]],
                    [{**original[0], "exitCode": False}, *original[1:]]]
        for checks in variants:
            with self.subTest(checks=checks):
                self.reject("checks/source.json", {"checks": checks})

    def test_equivalence_requires_exact_source_receipt_both_hashes_counts_and_version(self):
        for field, value in (("unsignedSha256", "9" * 64), ("signedSha256", "9" * 64),
                             ("sourceReportSha256", "9" * 64), ("sourceReportVerified", False),
                             ("unsignedFiles", 2), ("signedFiles", 8), ("version", "0.1.6"),
                             ("allTestedRuntimeFilesUnchanged", False), ("onlyAddedFile", "extra.php")):
            with self.subTest(field=field):
                self.reject("artifact-equivalence.json", {field: value})

    def test_publication_requires_exact_identity_public_download_and_file_count(self):
        for field, value in (("sourceCommit", "2" * 40), ("version", "0.1.6"), ("sha256", None),
                             ("files", 5), ("download", "https://user:password@example.com/app.tar.gz"),
                             ("storeAccepted", False)):
            with self.subTest(field=field):
                self.reject("store-publication.json", {field: value})

    def test_fresh_install_requires_actual_bytes_no_bypasses_and_native_bootstrap(self):
        for field, value in (("archiveSha256", "8" * 64), ("expectedFiles", 3), ("installedFiles", 3),
                             ("manualAppCopy", True), ("forcedCompatibility", True), ("freshInstanceVerified", False),
                             ("installedFilesMatchArchive", False), ("downloadUrl", "https://example.com/other.tar.gz"),
                             ("nativeHttp", {"status": "passed", "bootstrapVersion": "0.1.4"})):
            with self.subTest(field=field):
                self.reject("store-installation.json", {field: value})

    def test_upgrade_requires_captured_baseline_restoration_and_http(self):
        for field, value in (("sourceCommit", "2" * 40), ("coordinatedRestoreVerified", False),
                             ("coreAndOtherAppsUnchanged", False), ("restoredVersion", VERSION),
                             ("preservedFixtureRecords", 0), ("nativeHttp", {"status": "passed"}),
                             ("baseline", {**self.receipts["store-upgrade.json"]["baseline"], "archiveSha256": "9" * 64})):
            with self.subTest(field=field):
                self.reject("store-upgrade.json", {field: value})
        self.reject("store-baseline.json", {"sourceCommit": "2" * 40})
        self.reject("store-baseline.json", {"targetVersion": "0.1.6"})

    def test_browser_requires_executed_complete_desktop_mobile_and_cleanup(self):
        for field, value in (("browserExecuted", False), ("cleanupVerified", False), ("sourceCommit", "2" * 40),
                             ("fixtureCreated", False), ("nativePersistenceVerified", False), ("sourceDirty", True),
                             ("browserVersion", None), ("passedSuites", []), ("assets", []),
                             ("tests", {"expected": 2, "passed": 1, "failed": 0, "skipped": 1}),
                             ("suiteNames", ["desktop-native-workflow"])):
            with self.subTest(field=field):
                self.reject("browser/report.json", {field: value})

    def test_docker_requires_removed_credentials_and_real_volume_cleanup(self):
        for field in ("fixtureCredentialsRemoved", "fixtureVolumesRemoved", "containersStopped"):
            with self.subTest(field=field):
                self.reject("docker/smoke.json", {field: False})

    def test_production_requires_verified_backup_core_scope_and_read_only_http(self):
        for field, value in (("phase", "update-running"), ("coreAndOtherAppsUnchanged", False),
                             ("nativeHttp", {"status": "passed", "bootstrapVersion": VERSION}), ("recovery", {}),
                             ("productionMutations", False)):
            with self.subTest(field=field):
                self.reject("deployment.json", {field: value})
        recovery = self.receipts["deployment.json"]["recovery"]
        for field, value in (("backupVerified", False), ("automaticRestorePerformed", True),
                             ("backupReferenceSha256", None), ("journalId", None)):
            self.reject("deployment.json", {"recovery": {**recovery, field: value}})
        self.reject("production-preflight.json", {"authenticatedReadOnlyHttp": False})
        self.reject("production-preflight.json", {"productionMutations": True})

    def test_already_current_is_an_explicit_verified_no_update(self):
        value = {**self.receipts["production-preflight.json"], "phase": "already-current",
                 "currentVersion": VERSION, "installedVersion": VERSION, "sourceCommit": COMMIT,
                 "archiveSha256": DIGEST, "installedFilesMatchArchive": True, "trustedIntegrityVerified": True}
        self.write("deployment.json", value)
        self.assertEqual(self.result()["status"], "passed")
        self.assertNotIn("recovery", value)
        self.write("deployment.json", {**value, "authenticatedReadOnlyHttp": False})
        self.assertEqual(self.result()["status"], "failed-or-incomplete")

    def test_reconciliation_requires_explicit_read_only_completion_and_original_backup(self):
        value = {**self.receipts["deployment.json"], "productionMutations": False, "reconciledWithoutUpdate": True}
        self.write("deployment.json", value)
        self.assertEqual(self.result()["status"], "passed")
        self.write("deployment.json", {**value, "recovery": {}})
        self.assertEqual(self.result()["status"], "failed-or-incomplete")

    def test_malformed_nested_values_fail_without_copying_private_payloads(self):
        for name, field in (("checks/source.json", "checks"), ("deployment.json", "nativeHttp"),
                            ("artifact-equivalence.json", "unsignedFiles"), ("store-upgrade.json", "baseline")):
            for value in (None, [], "fictional-private-path-and-password"):
                with self.subTest(name=name, field=field, value=value):
                    self.reject(name, {field: value})
                    self.assertNotIn("fictional-private", json.dumps(self.result()))
        self.write_all(self.receipts)
        self.write("deployment.json", {**self.receipts["deployment.json"], "privateHost": "fictional-private-host"})
        self.assertNotIn("fictional-private", summary.markdown(self.result()))

    def test_bounded_reader_rejects_symlinks_nonobjects_and_invalid_json(self):
        path = self.directory / "bad.json"
        for value in ("[1,2]", "{", '"fictional-secret"'):
            path.write_text(value)
            self.assertIsNone(summary.read_receipt(path))
        path.write_text("x" * 101)
        with patch.object(summary, "MAX_RECEIPT_BYTES", 100):
            self.assertIsNone(summary.read_receipt(path))
        path.unlink()
        path.symlink_to(self.directory / "checks/source.json")
        self.assertIsNone(summary.read_receipt(path))

    def test_cli_writes_an_incomplete_summary_and_nonzero_exit_for_missing_evidence(self):
        missing = self.directory / "empty"
        result = subprocess.run([sys.executable, str(ROOT / "scripts/release-summary.py"), "--action", "release-and-update",
                                 "--artifacts", str(missing), "--source-commit", COMMIT,
                                 "--report", str(self.directory / "result.json"),
                                 "--markdown", str(self.directory / "result.md")], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(json.loads((self.directory / "result.json").read_text())["status"], "failed-or-incomplete")
        self.assertIn("failed-or-missing", (self.directory / "result.md").read_text())


if __name__ == "__main__":
    unittest.main()
