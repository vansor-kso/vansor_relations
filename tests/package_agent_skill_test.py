"""Exercise the portable skill packager with isolated, non-sensitive fixtures."""

from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/package-agent-skill.py"
SPEC = importlib.util.spec_from_file_location("package_agent_skill", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
packager = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(packager)


class AgentSkillPackagingTests(unittest.TestCase):
    """Verify repeatability, exact mirrors, bounded input and safe file handling."""

    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="relations-skill-package-test-")
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.source, self.repo = self.base / "canonical", self.base / "repo"
        self.source.mkdir()
        self.repo.mkdir()
        self.write("SKILL.md", "---\nname: vansor-relations-operator\n---\n# Operator skill\n")
        self.write("references/work.md", "# Work\nUse actual task IDs and current revisions.\n")
        self.write("scripts/check.py", '"""Fixture checker."""\nprint("ok")\n')
        self.write("assets/example.json", '{"placeholder":true}\n')
        self.write("agents/openai.yaml", "display_name: Relations operator\n")
        self.mirror = self.repo / "docs/agent-skill"
        self.native = self.repo / "nextcloud/vansor_relations/docs/agent-skill"
        self.zip_path = self.native.parent / "relations-workspace-skill.zip"

    def write(self, name: str, contents: str | bytes) -> None:
        """Write one fixture source member, creating its parent directories."""
        target = self.source / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(contents.encode("utf-8") if isinstance(contents, str) else contents)

    def build(self, *, check: bool = False) -> dict[str, object]:
        """Invoke the real packaging function only against the temporary repository."""
        return packager.package_skill(self.source, self.repo, check=check)

    def test_deterministic_exact_mirrors_manifest_and_zip(self) -> None:
        self.write(".git/config", "ignored fixture\n")
        self.write("scripts/__pycache__/check.cpython-312.pyc", b"ignored cache")
        self.write("manifest.json", '{"stale":"generated input is ignored"}')
        result = self.build()
        manifest_bytes = (self.mirror / "manifest.json").read_bytes()
        bundle = self.zip_path.read_bytes()
        manifest = json.loads(manifest_bytes)
        self.assertEqual(result["files"], 5)
        self.assertEqual(manifest["contractVersion"], 5)
        self.assertEqual(manifest["bundle"], {"sha256": hashlib.sha256(bundle).hexdigest(), "sizeBytes": len(bundle)})
        self.assertEqual(manifest_bytes, (self.native / "manifest.json").read_bytes())
        with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
            expected_names = ["vansor-relations-operator/" + entry["path"] for entry in manifest["files"]]
            self.assertEqual(archive.namelist(), expected_names)
            for entry in manifest["files"]:
                actual = archive.read("vansor-relations-operator/" + entry["path"])
                self.assertEqual(hashlib.sha256(actual).hexdigest(), entry["sha256"])
                self.assertEqual(len(actual), entry["sizeBytes"])
                self.assertEqual(actual, (self.mirror / entry["path"]).read_bytes())
                self.assertEqual(actual, (self.native / entry["path"]).read_bytes())
            self.assertTrue(all(info.date_time == (1980, 1, 1, 0, 0, 0) for info in archive.infolist()))
        os.utime(self.source / "SKILL.md", (1_700_000_000, 1_700_000_000))
        self.build()
        self.assertEqual(bundle, self.zip_path.read_bytes())
        self.assertEqual(manifest_bytes, (self.mirror / "manifest.json").read_bytes())
        before = self.zip_path.stat().st_mtime_ns
        self.assertTrue(self.build(check=True)["checked"])
        self.assertEqual(before, self.zip_path.stat().st_mtime_ns)

    def test_check_detects_missing_changed_extra_and_stale_artifacts_without_repair(self) -> None:
        self.build()
        cases = [
            (self.mirror / "references/work.md", None),
            (self.native / "SKILL.md", b"modified public skill"),
            (self.mirror / "assets/extra.json", b"{}"),
            (self.zip_path, b"not the generated ZIP"),
        ]
        for path, contents in cases:
            with self.subTest(path=path.name, deleted=contents is None):
                self.build()
                if contents is None:
                    path.unlink()
                else:
                    path.write_bytes(contents)
                with self.assertRaises(packager.PackageError):
                    self.build(check=True)
                self.assertEqual(path.read_bytes() if path.exists() else None, contents)

    def test_source_change_requires_repackaging(self) -> None:
        self.build()
        original = self.zip_path.read_bytes()
        self.write("references/work.md", "# Revised work\nPreserve human approval.\n")
        with self.assertRaises(packager.PackageError):
            self.build(check=True)
        self.assertEqual(original, self.zip_path.read_bytes())
        self.build()
        self.assertNotEqual(original, self.zip_path.read_bytes())
        self.assertTrue(self.build(check=True)["checked"])

    def test_repository_skill_is_an_editable_canonical_source(self) -> None:
        """Rebuild the bundled app guide without requiring a personal skill installation."""
        self.build()
        self.source = self.mirror
        self.write("references/work.md", "# Updated public API\nUse the installed contract.\n")
        self.build()
        self.assertEqual((self.native / "references/work.md").read_bytes(),
                         (self.mirror / "references/work.md").read_bytes())
        self.assertTrue(self.build(check=True)["checked"])

    def test_rejects_unsafe_paths_symlinks_and_private_material(self) -> None:
        cases = [
            ("references/bad name.md", b"unsupported path"),
            ("references/%2e%2e.md", b"encoded path"),
            ("assets/credentials.json", b"{}"),
            ("assets/config.pem", b"private fixture"),
            ("references/private.md", b"-----BEGIN PRIVATE KEY-----\nfixture\n"),
            ("references/not-utf8.md", b"\xff"),
        ]
        for name, contents in cases:
            with self.subTest(path=name):
                self.write(name, contents)
                with self.assertRaises(packager.PackageError):
                    self.build()
                (self.source / name).unlink()
                self.assertFalse(self.mirror.exists())
        target = self.base / "outside.md"
        target.write_text("outside fixture", encoding="utf-8")
        (self.source / "references/linked.md").symlink_to(target)
        with self.assertRaises(packager.PackageError):
            self.build()
        self.assertFalse(self.mirror.exists())
        self.assertEqual(target.read_text(encoding="utf-8"), "outside fixture")

    def test_enforces_size_entrypoint_and_output_boundaries(self) -> None:
        self.write("assets/too-large.txt", b"x" * (packager.MAX_FILE_BYTES + 1))
        with self.assertRaises(packager.PackageError):
            self.build()
        (self.source / "assets/too-large.txt").unlink()
        (self.source / "SKILL.md").unlink()
        with self.assertRaises(packager.PackageError):
            self.build()
        self.write("SKILL.md", "# Restored fixture\n")
        outside = self.base / "outside-output"
        outside.mkdir()
        (self.repo / "docs").symlink_to(outside, target_is_directory=True)
        with self.assertRaises(packager.PackageError):
            self.build()
        self.assertEqual(list(outside.iterdir()), [])
        with self.assertRaises(packager.PackageError):
            packager.package_skill(self.repo, self.repo)


if __name__ == "__main__":
    unittest.main()
