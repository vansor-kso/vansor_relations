"""Exercise release trust boundaries using disposable data and test-only keys."""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
CURRENT_VERSION = json.loads((ROOT / "package.json").read_text())["version"]
CURRENT_TAG = "v" + CURRENT_VERSION


def load(name):
    """Import release helpers without executing their CLI."""
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


packager = load("release-native")
signer = load("sign-release")
preflight = load("release-preflight")


class PackageTests(unittest.TestCase):
    """The actual immutable previous package supplies a complete licensed runtime."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="release-tests-")
        self.root = Path(self.temporary.name)
        with tarfile.open(ROOT / "tests/native-integration/fixtures/upgrade-alpha16.tar.gz", "r:gz") as archive:
            archive.extractall(self.root, filter="data")
        self.stage = self.root / "vansor_relations"

    def tearDown(self):
        self.temporary.cleanup()

    def test_archive_is_deterministic_with_exact_top_folder(self):
        first = packager.archive(self.stage, self.root / "one", False)
        second = packager.archive(self.stage, self.root / "two", False)
        self.assertEqual(first["sha256"], second["sha256"])
        self.assertFalse(first["fileIntegritySignatureVerified"])
        self.assertFalse(first["archiveSignatureCreated"])
        with tarfile.open(self.root / "one" / first["archive"]) as archive:
            self.assertTrue(all(name == "vansor_relations" or name.startswith("vansor_relations/") for name in archive.getnames()))

    def test_missing_runtime_asset_rejected(self):
        (self.stage / "templates/main.php").unlink()
        with self.assertRaisesRegex(ValueError, "Missing or empty runtime"):
            packager.validate(self.stage)

    def test_oversized_metadata_rejected_before_publication(self):
        (self.stage / 'appinfo/info.xml').write_bytes(b'x' * packager.MAX_INFO_BYTES)
        with self.assertRaisesRegex(ValueError, '512 KiB limit'):
            packager.validate(self.stage)

    def test_existing_archive_is_never_overwritten(self):
        output = self.root / "out"
        report = packager.archive(self.stage, output, False)
        path = output / report["archive"]
        original = path.read_bytes()
        (self.stage / "README.md").write_text("Different source for the same version")
        with self.assertRaisesRegex(ValueError, "already exist"):
            packager.archive(self.stage, output, False)
        self.assertEqual(original, path.read_bytes())

    def test_existing_sidecar_blocks_archive_before_writing(self):
        output = self.root / "out"
        output.mkdir()
        (output / "vansor_relations-0.1.0-alpha.16-unsigned.tar.gz.sha256").write_text("Existing checksum")
        with self.assertRaisesRegex(ValueError, "already exist"):
            packager.archive(self.stage, output, False)
        self.assertEqual(len(list(output.iterdir())), 1)

    def test_changed_compiled_asset_invalidates_license_manifest(self):
        with (self.stage / "js/vansor_relations-main.js").open("a") as handle:
            handle.write("\n/* changed */")
        with self.assertRaisesRegex(ValueError, "changed licensed asset"):
            packager.validate(self.stage)

    def test_symlink_rejected(self):
        (self.stage / "docs/link").symlink_to(self.stage / "README.md")
        with self.assertRaisesRegex(ValueError, "Symlinks"):
            packager.validate(self.stage)

    def test_secret_filename_rejected_case_insensitively(self):
        (self.stage / "appinfo/secret.KEY").write_text("test-only placeholder")
        with self.assertRaisesRegex(ValueError, "Sensitive/unexpected"):
            packager.validate(self.stage)

    def test_unsigned_tree_cannot_be_labeled_signed(self):
        with self.assertRaisesRegex(ValueError, "signature.json is missing"):
            packager.archive(self.stage, self.root / "out", True)
        self.assertFalse((self.root / "out").exists())

    def test_signature_presence_alone_is_insufficient(self):
        (self.stage / "appinfo/signature.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "requires --nextcloud-root"):
            packager.archive(self.stage, self.root / "out", True)

    def test_unsafe_version_rejected(self):
        path = self.stage / "appinfo/info.xml"
        path.write_text(path.read_text().replace("0.1.0-alpha.16", "../release"))
        with self.assertRaisesRegex(ValueError, "SemVer"):
            packager.validate(self.stage)


class PreflightTests(unittest.TestCase):
    """A branch or uncommitted version is not a release identity."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="preflight-tests-")
        self.root = Path(self.temporary.name)
        (self.root / "package.json").write_text(json.dumps({"version": CURRENT_VERSION}))
        info = self.root / "nextcloud/vansor_relations/appinfo/info.xml"
        info.parent.mkdir(parents=True)
        info.write_text(f"<info><version>{CURRENT_VERSION}</version></info>")
        self.git("init", "-q")
        self.git("-c", "user.name=Release Test", "-c", "user.email=test@example.invalid", "add", ".")
        self.git("-c", "user.name=Release Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "Fictional test source")
        self.git("tag", CURRENT_TAG)

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, capture_output=True, check=True)

    def tearDown(self):
        self.temporary.cleanup()

    def test_clean_matching_tag_passes(self):
        result = preflight.preflight(CURRENT_TAG, self.root)
        self.assertEqual(result["prerelease"], "-" in CURRENT_VERSION)
        self.assertEqual(len(result["commit"]), 40)

    def test_dirty_source_is_rejected(self):
        (self.root / "package.json").write_text(json.dumps({"version": CURRENT_VERSION}) + "\n")
        with self.assertRaisesRegex(ValueError, "tracked modifications"):
            preflight.preflight(CURRENT_TAG, self.root)

    def test_branch_and_mismatched_version_are_rejected(self):
        for tag in ("main", CURRENT_TAG + "-different", CURRENT_TAG + ";echo unexpected"):
            with self.assertRaises(ValueError):
                preflight.preflight(tag, self.root)

    def test_untracked_runtime_source_is_rejected(self):
        (self.root / "nextcloud/vansor_relations/appinfo/extra.php").write_text("<?php /* not part of this tag */")
        with self.assertRaisesRegex(ValueError, "untracked source"):
            preflight.preflight(CURRENT_TAG, self.root)

    def test_ignored_build_output_does_not_change_source_identity(self):
        self.git("config", "core.excludesfile", str(self.root / ".git/test-excludes"))
        (self.root / ".git/test-excludes").write_text("generated.js\n")
        (self.root / "generated.js").write_text("/* compiled output */")
        self.assertEqual(preflight.preflight(CURRENT_TAG, self.root)["tag"], CURRENT_TAG)


class SigningTests(unittest.TestCase):
    """Disposable self-signed certificates test mechanics, never official issuance."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="test-only-signing-")
        self.root = Path(self.temporary.name)
        self.key, self.crt, self.public = (self.root / name for name in ("test-only.key", "test-only.crt", "test-only-public.pem"))
        self.certificate("vansor_relations", self.key, self.crt)

    def certificate(self, common_name, key, certificate):
        signer.command(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-keyout", str(key), "-out", str(certificate), "-subj", "/CN=" + common_name])

    def tearDown(self):
        self.temporary.cleanup()

    def test_app_scope_and_key_mismatch_rejected(self):
        other_key, other_cert = self.root / "other.key", self.root / "other.crt"
        self.certificate("other_app", other_key, other_cert)
        with self.assertRaisesRegex(ValueError, "CN must be exactly"):
            signer.check_key_and_certificate(other_key, other_cert)
        with self.assertRaisesRegex(ValueError, "does not match"):
            signer.check_key_and_certificate(other_key, self.crt)

    def test_archive_signature_verifies_and_detects_changed_bytes(self):
        self.public.write_bytes(signer.check_key_and_certificate(self.key, self.crt))
        signature = signer.sign_bytes(b"Fictional release bytes", self.key, self.public, self.root)
        self.assertGreater(len(signature), 100)
        with self.assertRaisesRegex(ValueError, "verification/signing failed"):
            signer.command(["openssl", "dgst", "-sha512", "-verify", str(self.public), "-signature",
                            str(self.root / "verification.sig")], data=b"Changed bytes")

    def test_missing_signing_secrets_fail_closed(self):
        fake_server = self.root / "nextcloud"
        fake_server.mkdir()
        (fake_server / "occ").write_text("not invoked")
        with patch.object(signer, "load_script", return_value=type("Preflight", (), {"preflight": staticmethod(lambda _: {})})()):
            with patch.dict(os.environ, {}, clear=True):
                with self.assertRaisesRegex(ValueError, "no unsigned fallback"):
                    signer.sign_release(CURRENT_TAG, fake_server, self.root / "out")
        self.assertFalse((self.root / "out").exists())

    @unittest.skipUnless(os.environ.get("NEXTCLOUD_RELEASE_TEST_ROOT"), "Requires an installed disposable Nextcloud for trust rejection")
    def test_real_nextcloud_rejects_self_signed_app_certificate(self):
        server = Path(os.environ["NEXTCLOUD_RELEASE_TEST_ROOT"])
        php = os.environ.get("NEXTCLOUD_RELEASE_TEST_PHP", "php")
        with tarfile.open(ROOT / "tests/native-integration/fixtures/upgrade-alpha16.tar.gz", "r:gz") as archive:
            archive.extractall(self.root, filter="data")
        stage = self.root / "vansor_relations"
        signer.command([php, str(server / "occ"), "integrity:sign-app", "--path", str(stage),
                        "--privateKey", str(self.key), "--certificate", str(self.crt)], cwd=server)
        with self.assertRaisesRegex(ValueError, "Nextcloud rejected"):
            packager.archive(stage, self.root / "out", True, server, php)
        self.assertFalse((self.root / "out").exists())


class PublicApiTests(unittest.TestCase):
    """The boundary guard catches code tokens without flagging documentation comments."""

    def test_private_classes_and_companion_tables_are_rejected(self):
        php = os.environ.get("NEXTCLOUD_RELEASE_TEST_PHP") or shutil.which("php")
        if not php:
            self.skipTest("PHP is required for the runtime dependency guard")
        with tempfile.TemporaryDirectory(prefix="public-api-tests-") as temporary:
            root = Path(temporary)
            for name in ("lib", "appinfo", "templates"):
                (root / name).mkdir()
            path = root / "lib/Example.php"
            path.write_text("<?php\nuse OCP\\Files\\IRootFolder;\nuse OCA\\VansorRelations\\Domain\\Ids;\n// OC\\Private in a comment is not a dependency.\n")
            command = [php, str(ROOT / "scripts/check-public-api.php"), str(root)]
            self.assertEqual(subprocess.run(command, capture_output=True).returncode, 0)
            for source in ("use OC\\PrivateService;", "use OCA\\Mail\\Db\\Message;", "$q->from('mail_accounts');"):
                path.write_text("<?php\n" + source)
                self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
