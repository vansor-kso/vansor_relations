"""Verify exact publication/installation/upgrade gates and bounded private execution."""

import copy
import hashlib
import io
import json
import os
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from deployment.config import Config, DeploymentError, load_config, load_password
from deployment.health import NoRedirect, check_health
from deployment.process import Runner
from deployment.receipts import archive_manifest, validate_receipts
from deployment.workflow import protected_execution


def receipts():
    """Provide one internally consistent fictional release and acceptance chain."""
    publication = {"version": "0.1.5", "sha256": "a" * 64, "sourceCommit": "b" * 40,
                   "files": 3, "download": "https://example.com/app.tar.gz", "storeAccepted": True}
    installation = {"status": "passed", "appId": "vansor_relations",
                    "expectedVersion": "0.1.5", "installedVersion": "0.1.5",
                    "expectedArchiveSha256": "a" * 64, "archiveSha256": "a" * 64,
                    "downloadUrl": publication["download"], "expectedFiles": 3, "installedFiles": 3,
                    "freshInstanceVerified": True, "trustedIntegrityVerified": True,
                    "trustedIntegrityAfterHttp": True, "installedFilesMatchArchive": True,
                    "manualAppCopy": False, "forcedCompatibility": False,
                    "allowUnstable": False, "customAppStoreUrl": False,
                    "nativeHttp": {"status": "passed", "bootstrapVersion": "0.1.5"}}
    upgrade = {"status": "passed", "appId": "vansor_relations", "expectedVersion": "0.1.5",
               "updatedVersion": "0.1.5", "expectedArchiveSha256": "a" * 64,
               "sourceCommit": "b" * 40, "downloadUrl": publication["download"],
               "suite": "ordinary-store-upgrade-and-restore", "upgradeMethod": "official-occ-app-update",
               "productionAccessed": False, "updatedFilesMatchArchive": True,
               "trustedIntegrityVerified": True, "coordinatedRestoreVerified": True,
               "coreAndOtherAppsUnchanged": True,
               "nativeHttp": {"status": "passed", "bootstrapVersion": "0.1.5"}}
    return publication, installation, upgrade


class EvidenceTests(unittest.TestCase):
    """Prevent release metadata from weakening actual Store verification."""

    def test_exact_three_receipts_are_required(self):
        publication, installation, upgrade = receipts()
        result = validate_receipts(publication, installation, upgrade, "b" * 40)
        self.assertEqual(result["version"], "0.1.5")
        for field in ("version", "sha256", "sourceCommit", "download", "files", "storeAccepted"):
            altered = copy.deepcopy(publication)
            altered[field] = None
            with self.subTest(field=field), self.assertRaises(DeploymentError):
                validate_receipts(altered, installation, upgrade)

    def test_incomplete_or_bypassed_installation_fails(self):
        for field in ("status", "appId", "installedVersion", "expectedArchiveSha256", "downloadUrl",
                      "installedFiles", "trustedIntegrityVerified", "installedFilesMatchArchive",
                      "manualAppCopy", "forcedCompatibility", "customAppStoreUrl"):
            publication, installation, upgrade = receipts()
            installation[field] = "incorrect"
            with self.subTest(field=field), self.assertRaises(DeploymentError):
                validate_receipts(publication, installation, upgrade)

    def test_upgrade_hash_source_and_restore_fail_closed(self):
        for field in ("sourceCommit", "expectedArchiveSha256", "updatedVersion", "downloadUrl",
                      "coordinatedRestoreVerified", "coreAndOtherAppsUnchanged", "upgradeMethod"):
            publication, installation, upgrade = receipts()
            upgrade[field] = "incorrect"
            with self.subTest(field=field), self.assertRaises(DeploymentError):
                validate_receipts(publication, installation, upgrade)
        with self.assertRaises(DeploymentError):
            validate_receipts(*receipts(), source_commit="c" * 40)

    def test_archive_sha_metadata_and_every_file_are_checked(self):
        publication, installation, upgrade = receipts()
        files = {"appinfo/info.xml": b"<info><id>vansor_relations</id><version>0.1.5</version></info>",
                 "appinfo/signature.json": b"{}", "lib/Application.php": b"<?php"}
        output = io.BytesIO()
        with tarfile.open(fileobj=output, mode="w:gz") as archive:
            for name, value in files.items():
                member = tarfile.TarInfo("vansor_relations/" + name)
                member.size = len(value)
                archive.addfile(member, io.BytesIO(value))
        payload = output.getvalue()
        publication["sha256"] = hashlib.sha256(payload).hexdigest()
        manifest = archive_manifest(publication, fetch=lambda _: payload)
        self.assertEqual(manifest, {name: hashlib.sha256(value).hexdigest() for name, value in files.items()})
        with self.assertRaises(DeploymentError):
            archive_manifest({**publication, "sha256": "0" * 64}, fetch=lambda _: payload)
        with self.assertRaises(DeploymentError):
            archive_manifest({**publication, "version": "0.1.6"}, fetch=lambda _: payload)

    def test_tar_symlink_and_traversal_are_rejected(self):
        for path, kind in [("vansor_relations/../../escape", tarfile.REGTYPE),
                           ("vansor_relations/linked", tarfile.SYMTYPE)]:
            stream = io.BytesIO()
            with tarfile.open(fileobj=stream, mode="w:gz") as archive:
                member = tarfile.TarInfo(path)
                member.type = kind
                member.linkname = "/etc/passwd" if kind == tarfile.SYMTYPE else ""
                archive.addfile(member)
            payload = stream.getvalue()
            with self.subTest(path=path), self.assertRaises(DeploymentError):
                archive_manifest({"sha256": hashlib.sha256(payload).hexdigest(), "files": 1,
                                  "download": "https://example.com/app.tar.gz", "version": "0.1.5"},
                                 fetch=lambda _: payload)


class PrivateExecutionTests(unittest.TestCase):
    """Exercise real process failures and protected configuration without host access."""

    def test_real_failure_does_not_expose_stdout_stderr_or_command(self):
        with self.assertRaises(DeploymentError) as raised:
            Runner().run([sys.executable, "-c",
                          "import sys; print('fictional-password'); print('private-host', file=sys.stderr); sys.exit(23)"])
        self.assertNotIn("fictional", str(raised.exception))
        self.assertNotIn("private-host", str(raised.exception))

    def test_real_timeout_is_reported_as_uncertain_without_output(self):
        with self.assertRaisesRegex(DeploymentError, "timed out"):
            Runner().run([sys.executable, "-c", "import time; time.sleep(10)"], timeout=0.05)

    def test_large_process_response_is_rejected(self):
        with self.assertRaisesRegex(DeploymentError, "exceeded"):
            Runner().run([sys.executable, "-c", "print('x' * 10000)"], limit=50)

    def test_private_configuration_and_no_arbitrary_hooks(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            os.chmod(base, 0o700)
            config = base / "config.json"
            value = {"schemaVersion": 1, "mode": "aio", "baseUrl": "https://cloud.example.com/subdir",
                     "workspaceId": "fixture-workspace", "healthUser": "viewer", "stateDirectory": str(base)}
            config.write_text(json.dumps(value))
            os.chmod(config, 0o600)
            self.assertEqual(load_config(config).base_url, value["baseUrl"])
            for key, bad in [("mode", "native"), ("dockerCommand", ["sh", "-c", "true"]),
                             ("baseUrl", "https://username:secret@cloud.example.com")]:
                config.write_text(json.dumps({**value, key: bad}))
                with self.subTest(key=key), self.assertRaises(DeploymentError):
                    load_config(config)
            config.write_text(json.dumps(value))
            os.chmod(config, 0o644)
            with self.assertRaises(DeploymentError):
                load_config(config)

    def test_password_file_symlink_is_not_followed(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            password = base / "secret"
            password.write_text("fictional-password\n")
            os.chmod(password, 0o600)
            self.assertEqual(load_password(password), "fictional-password")
            link = base / "link"
            link.symlink_to(password)
            with self.assertRaises(DeploymentError):
                load_password(link)

    def test_unprotected_gitlab_deployment_is_rejected(self):
        with patch.dict(os.environ, {"GITLAB_CI": "true", "CI_COMMIT_REF_PROTECTED": "false"}):
            with self.assertRaises(DeploymentError):
                protected_execution()

    def test_password_is_not_forwarded_on_http_redirect(self):
        self.assertIsNone(NoRedirect().redirect_request(None, None, 302, "", {}, "https://elsewhere.example.com"))

    def test_read_only_health_retains_subdirectory_and_explicit_workspace(self):
        class Response:
            status = 200
            def __init__(self, value): self.value = value
            def read(self, _): return json.dumps(self.value).encode()
            def __enter__(self): return self
            def __exit__(self, *_): pass
        class Opener:
            def __init__(self): self.requests = []
            def open(self, request, timeout):
                self.requests.append(request)
                return Response({"installed": True, "maintenance": False, "needsDbUpgrade": False}
                                if request.full_url.endswith("/status.php")
                                else {"mode": "nextcloud", "version": "0.1.5", "workspace": {"id": "workspace"}})
        opener = Opener()
        config = Config("https://cloud.example.com/subdir", "workspace", "viewer", Path("/unused"))
        result = check_health(config, "fictional-password", "0.1.5", opener=opener)
        self.assertTrue(result["readOnly"])
        self.assertEqual([r.get_method() for r in opener.requests], ["GET", "GET"])
        self.assertEqual(opener.requests[1].full_url,
                         "https://cloud.example.com/subdir/index.php/apps/vansor_relations/api/v1/bootstrap")
        self.assertNotIn("fictional-password", json.dumps(result))

    def test_cli_writes_sanitized_failure_without_running_docker(self):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / "report.json"
            environment = dict(os.environ)
            environment.pop("VANSOR_DEPLOY_CONFIG_FILE", None)
            environment.pop("VANSOR_DEPLOY_HEALTH_PASSWORD_FILE", None)
            run = subprocess.run([sys.executable, str(ROOT / "scripts/deploy-nextcloud.py"),
                                  "--preflight-only", "--expected-version", "0.1.5", "--report", str(report)],
                                 capture_output=True, text=True, env=environment)
            self.assertEqual(run.returncode, 1)
            self.assertEqual(json.loads(report.read_text())["status"], "failed")
            self.assertNotIn("Traceback", run.stderr)


if __name__ == "__main__":
    unittest.main()
