"""Exercise upload verification and source export without accessing a remote repo."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
CURRENT_VERSION = json.loads((ROOT / "package.json").read_text())["version"]


def load(name):
    """Import neighboring release helpers without executing their CLI."""
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


uploader = load("draft-release")
signer = load("sign-release")
source = load("release-source")


class UploadTests(unittest.TestCase):
    """Cryptographic checks use disposable keys, never production app credentials."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="upload-verification-")
        self.root = Path(self.temporary.name)
        self.output = self.root / "output"
        self.output.mkdir()
        self.tag = "v" + CURRENT_VERSION
        self.name = f"vansor_relations-{CURRENT_VERSION}-signed.tar.gz"
        self.key = self.root / "test-only.key"
        certificate = self.output / "vansor_relations.crt"
        signer.command(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
                        "-keyout", str(self.key), "-out", str(certificate), "-subj", "/CN=vansor_relations"])
        public = self.root / "public.pem"
        public.write_bytes(signer.check_key_and_certificate(self.key, certificate))
        payload = b"Fictional package bytes: upload crypto tests do not assert Nextcloud trust"
        (self.output / self.name).write_bytes(payload)
        (self.output / (self.name + ".sig")).write_text(signer.sign_bytes(payload, self.key, public, self.root))
        (self.output / "app-registration.sig").write_text(signer.sign_bytes(b"vansor_relations", self.key, public, self.root))
        self.report = {
            "appId": "vansor_relations", "version": CURRENT_VERSION, "archive": self.name,
            "source": {"tag": self.tag, "version": CURRENT_VERSION, "commit": "a" * 40, "prerelease": "-" in CURRENT_VERSION},
            "fileIntegritySignatureVerified": True, "archiveSignatureCreated": True, "archiveSignatureVerified": True,
            "sha256": hashlib.sha256(payload).hexdigest(), "bytes": len(payload),
            "certificateSha256": hashlib.sha256(certificate.read_bytes()).hexdigest(),
        }
        self.write_report()

    def tearDown(self):
        self.temporary.cleanup()

    def write_report(self):
        """Write internally consistent report/checksum fixtures for the current bytes."""
        (self.output / (self.name + ".json")).write_text(json.dumps(self.report))
        (self.output / (self.name + ".sha256")).write_text(f"{self.report['sha256']}  {self.name}\n")

    def test_exact_files_and_valid_signatures_pass_crypto_stage(self):
        report, assets = uploader.validate_candidate(self.output, self.tag)
        self.assertEqual(report["sha256"], self.report["sha256"])
        self.assertEqual(len(assets), 6)

    def test_changed_archive_is_detected_before_upload(self):
        (self.output / self.name).write_bytes(b"Changed bytes")
        with self.assertRaisesRegex(ValueError, "changed after verification"):
            uploader.validate_candidate(self.output, self.tag)

    def test_rewritten_report_cannot_hide_invalid_archive_signature(self):
        data = b"Changed bytes with rewritten report and checksum"
        (self.output / self.name).write_bytes(data)
        self.report.update(sha256=hashlib.sha256(data).hexdigest(), bytes=len(data))
        self.write_report()
        with self.assertRaisesRegex(ValueError, "candidate verification failed"):
            uploader.validate_candidate(self.output, self.tag)

    def test_unexpected_files_and_symlinks_are_not_uploaded(self):
        unexpected = self.output / "private-maintainer-notes.txt"
        unexpected.write_text("Not a public release artifact")
        with self.assertRaisesRegex(ValueError, "exactly the six"):
            uploader.validate_candidate(self.output, self.tag)
        unexpected.unlink()
        checksum = self.output / (self.name + ".sha256")
        target = self.root / "checksum.txt"
        target.write_bytes(checksum.read_bytes())
        checksum.unlink()
        checksum.symlink_to(target)
        with self.assertRaisesRegex(ValueError, "exactly the six"):
            uploader.validate_candidate(self.output, self.tag)

    def test_registration_signature_is_independently_verified(self):
        (self.output / "app-registration.sig").write_bytes((self.output / (self.name + ".sig")).read_bytes())
        with self.assertRaisesRegex(ValueError, "candidate verification failed"):
            uploader.validate_candidate(self.output, self.tag)

    def test_wrong_tag_or_channel_cannot_be_promoted(self):
        with self.assertRaisesRegex(ValueError, "must match exactly"):
            uploader.validate_candidate(self.output, self.tag + "-different")
        self.report["source"]["prerelease"] = not self.report["source"]["prerelease"]
        self.write_report()
        with self.assertRaisesRegex(ValueError, "release channel"):
            uploader.validate_candidate(self.output, self.tag)


class SourceExportTests(unittest.TestCase):
    """Source packages exclude host configuration and runtime secret filenames."""

    def test_zip_source_preserves_editable_files_excludes_private_data_and_is_immutable(self):
        with tempfile.TemporaryDirectory(prefix="source-export-") as temporary:
            root = Path(temporary)
            (root / "package.json").write_text('{"version":"0.1.5"}\n')
            (root / ".gitlab-ci.yml").write_text('stages: [verify]\n')
            (root / "credentials.json").write_text('{"fixture":"private"}\n')
            (root / "build").mkdir()
            (root / "build/ignored.txt").write_text('Generated output\n')
            with patch.object(source, "ROOT", root), patch.object(source, "OUTPUT", root / "build/releases"):
                report = source.package("zip")
                archive_path = Path(report["archive"])
                first = archive_path.read_bytes()
                with zipfile.ZipFile(archive_path) as archive:
                    self.assertEqual(set(archive.namelist()), {'vansor-relations/package.json', 'vansor-relations/.gitlab-ci.yml'})
                    self.assertEqual(archive.read('vansor-relations/.gitlab-ci.yml'), b'stages: [verify]\n')
                with self.assertRaisesRegex(ValueError, 'already exist'):
                    source.package("zip")
                archive_path.unlink()
                archive_path.with_name(archive_path.name + '.sha256').unlink()
                self.assertEqual(Path(source.package("zip")["archive"]).read_bytes(), first)

    def test_pem_screening_distinguishes_security_test_literals_from_keys(self):
        literal = b'fixture = b"-----BEGIN PRIVATE KEY-----\\nfixture\\n"\n'
        self.assertIsNone(source.PRIVATE_KEY_HEADER.search(literal))
        for header in (b"PRIVATE KEY", b"RSA PRIVATE KEY", b"EC PRIVATE KEY",
                       b"OPENSSH PRIVATE KEY", b"ENCRYPTED PRIVATE KEY"):
            contents = b"Public prose\n-----BEGIN " + header + b"-----\nfixture\n"
            self.assertIsNotNone(source.PRIVATE_KEY_HEADER.search(contents))

    def test_sensitive_filenames_and_private_host_metadata_are_excluded(self):
        with tempfile.TemporaryDirectory(prefix="source-export-") as temporary:
            root = Path(temporary)
            with patch.object(source, "ROOT", root):
                for name in ("credentials.json", "config.php", "PRIVATE.KEY", "database.sqlite-wal", "data.db", ".env.production", ".openai/hosting.json", ".codex/config.toml", ".npm/cache-index"):
                    file = root / name
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_text("Fictional private configuration")
                    self.assertFalse(source.included(file), name)
                for name in ("README.md", ".env.example", "web/data/map.json"):
                    file = root / name
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_text("Public source fixture")
                    self.assertTrue(source.included(file), name)


if __name__ == "__main__":
    unittest.main()
