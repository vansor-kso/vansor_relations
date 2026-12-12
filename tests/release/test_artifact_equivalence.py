"""Exercise complete release-byte equality and hostile native archive boundaries."""

import io
import importlib.util
import json
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from release_acceptance.artifacts import compare_runtime, inspect_archive, sha256

SPEC = importlib.util.spec_from_file_location('artifact_equivalence', SCRIPTS / 'verify-release-artifact.py')
equivalence = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(equivalence)


def native_files(version='0.1.5'):
    """Use small fictional files with distinct schema and compiled-asset bytes."""
    return {'appinfo/info.xml': f'<info><id>vansor_relations</id><version>{version}</version></info>'.encode(),
            'lib/Application.php': b'<?php // fictional release fixture',
            'resources/detail-schema.json': b'{"fields":["name","deadline"]}',
            'js/app.js': b'console.log("fictional built asset");'}


def archive(path, files, *, signed=False, extra_members=()):
    """Create exact tar test bytes without executing any package content."""
    files = dict(files)
    if signed:
        files['appinfo/signature.json'] = json.dumps({
            'hashes': {}, 'certificate': 'fictional certificate', 'signature': 'fictional signature'}).encode()
    with tarfile.open(path, 'w:gz') as packed:
        for name, value in files.items():
            member = tarfile.TarInfo('vansor_relations/' + name)
            member.size = len(value)
            packed.addfile(member, io.BytesIO(value))
        for member, value in extra_members:
            packed.addfile(member, io.BytesIO(value) if value is not None else None)


class ArtifactEquivalenceTests(unittest.TestCase):
    """Signing may add one signature, never alter the tested runtime."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.before, self.after = self.root / 'before.tar.gz', self.root / 'after.tar.gz'
        archive(self.before, native_files())
        archive(self.after, native_files(), signed=True)

    def tearDown(self):
        self.temporary.cleanup()

    def test_exact_runtime_with_only_signature_addition_passes(self):
        report = compare_runtime(self.before, self.after, '0.1.5')
        self.assertEqual(report['status'], 'passed')
        self.assertEqual(report['unsignedFiles'], 4)
        self.assertEqual(report['signedFiles'], 5)
        self.assertTrue(report['allTestedRuntimeFilesUnchanged'])

    def test_changed_compiled_asset_or_schema_cannot_be_signed_as_tested(self):
        for name in ['js/app.js', 'resources/detail-schema.json']:
            with self.subTest(name=name):
                files = native_files(); files[name] += b' changed'
                archive(self.after, files, signed=True)
                with self.assertRaisesRegex(ValueError, 'differs from the tested'):
                    compare_runtime(self.before, self.after, '0.1.5')

    def test_missing_and_unexpected_runtime_files_are_rejected(self):
        for operation in ['missing', 'extra']:
            with self.subTest(operation=operation):
                files = native_files()
                if operation == 'missing': files.pop('lib/Application.php')
                else: files['unexpected.php'] = b'<?php'
                archive(self.after, files, signed=True)
                with self.assertRaises(ValueError):
                    compare_runtime(self.before, self.after, '0.1.5')

    def test_versions_and_app_identity_must_match(self):
        archive(self.after, native_files('0.1.6'), signed=True)
        with self.assertRaisesRegex(ValueError, 'versions'):
            compare_runtime(self.before, self.after, '0.1.5')
        files = native_files(); files['appinfo/info.xml'] = files['appinfo/info.xml'].replace(b'vansor_relations', b'other_app')
        archive(self.after, files, signed=True)
        with self.assertRaisesRegex(ValueError, 'identity'):
            compare_runtime(self.before, self.after, '0.1.5')

    def test_preexisting_signature_cannot_be_the_unsigned_reference(self):
        archive(self.before, native_files(), signed=True)
        with self.assertRaisesRegex(ValueError, 'already has a signature'):
            compare_runtime(self.before, self.after, '0.1.5')

    def test_unsigned_candidate_is_rejected(self):
        archive(self.after, native_files())
        with self.assertRaisesRegex(ValueError, 'Expected a signed'):
            compare_runtime(self.before, self.after, '0.1.5')

    def test_traversal_absolute_paths_and_links_are_rejected(self):
        for name, kind in [('vansor_relations/../../escape', tarfile.REGTYPE),
                           ('/vansor_relations/escape', tarfile.REGTYPE),
                           ('vansor_relations/link', tarfile.SYMTYPE),
                           ('vansor_relations/hardlink', tarfile.LNKTYPE)]:
            with self.subTest(name=name):
                member = tarfile.TarInfo(name); member.type = kind; member.linkname = '/outside'
                archive(self.after, native_files(), signed=True, extra_members=[(member, b'')])
                with self.assertRaisesRegex(ValueError, 'unsafe path|unsupported member'):
                    inspect_archive(self.after, signed=True)

    def test_duplicate_normalized_paths_are_rejected(self):
        for name in ['vansor_relations/js/app.js', 'vansor_relations/./js/app.js']:
            member = tarfile.TarInfo(name); member.size = 0
            archive(self.after, native_files(), signed=True, extra_members=[(member, b'')])
            with self.assertRaisesRegex(ValueError, 'duplicate'):
                inspect_archive(self.after, signed=True)

    def test_incomplete_signature_metadata_is_rejected(self):
        files = native_files(); files['appinfo/signature.json'] = b'{}'
        archive(self.after, files)
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            inspect_archive(self.after, signed=True)

    def test_file_cannot_also_be_a_directory_for_another_member(self):
        files = native_files(); files['js'] = b'conflicting parent file'
        archive(self.after, files, signed=True)
        with self.assertRaisesRegex(ValueError, 'parent directory'):
            inspect_archive(self.after, signed=True)

    def test_source_receipt_binds_actual_unsigned_bytes_commit_and_version(self):
        source = self.root / 'source.json'
        receipt = {'status': 'passed', 'sourceCommit': 'a' * 40, 'version': '0.1.5',
                   'unsignedArchive': {'name': self.before.name, 'sha256': sha256(self.before)}}
        source.write_text(json.dumps(receipt))
        self.assertEqual(equivalence.verify_source_report(source, self.before, '0.1.5', 'a' * 40), receipt)
        for change in [{'status': 'failed'}, {'sourceCommit': 'b' * 40}, {'version': '0.1.4'},
                       {'unsignedArchive': {'name': self.before.name, 'sha256': 'c' * 64}},
                       {'unsignedArchive': {'name': 'other.tar.gz', 'sha256': sha256(self.before)}}]:
            source.write_text(json.dumps({**receipt, **change}))
            with self.subTest(change=change), self.assertRaises(ValueError):
                equivalence.verify_source_report(source, self.before, '0.1.5', 'a' * 40)

    def test_modified_unsigned_package_cannot_reuse_successful_source_receipt(self):
        source = self.root / 'source.json'
        source.write_text(json.dumps({'status': 'passed', 'sourceCommit': 'a' * 40, 'version': '0.1.5',
            'unsignedArchive': {'name': self.before.name, 'sha256': sha256(self.before)}}))
        files = native_files(); files['js/app.js'] += b' changed after source gates'
        archive(self.before, files)
        with self.assertRaisesRegex(ValueError, 'exact artifact recorded'):
            equivalence.verify_source_report(source, self.before, '0.1.5', 'a' * 40)


if __name__ == '__main__':
    unittest.main()
