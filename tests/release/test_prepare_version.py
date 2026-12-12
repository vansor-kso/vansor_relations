"""Verify complete version changes and deterministic commits in real Git worktrees."""
from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest
import xml.etree.ElementTree as ET

from test_prepare_support import git, next_version, source_fixture
from release_prepare.errors import PreparationError
from release_prepare.git import candidate
from release_prepare.version import update


class PrepareVersionTests(unittest.TestCase):
    """Exercise actual generators, packages and historical-evidence preservation."""

    @classmethod
    def setUpClass(cls):
        """Create one immutable source fixture shared by read-only test clones."""
        cls.fixture, cls.source = source_fixture()

    @classmethod
    def tearDownClass(cls):
        """Remove only the isolated fixture created by this suite."""
        cls.fixture.cleanup()

    def setUp(self):
        """Use a separate repository so local object writes cannot affect another test."""
        self.temporary = tempfile.TemporaryDirectory(prefix='release-version-test-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name) / 'source'
        git(Path(self.temporary.name), 'clone', '--quiet', '--no-hardlinks', str(self.source), str(self.root))

    def test_current_does_not_change_source_or_refs(self):
        before = git(self.root, 'rev-parse', 'HEAD')
        report = candidate(self.root, 'current')
        self.assertEqual(report['commit'], before)
        self.assertEqual(report['changedFiles'], [])
        self.assertEqual(git(self.root, 'status', '--porcelain'), '')
        self.assertEqual(git(self.root, 'tag', '--list'), '')
        self.assertEqual(git(self.root, 'worktree', 'list', '--porcelain').count('worktree '), 1)

    def test_new_version_updates_every_authoritative_input_and_is_reproducible(self):
        selected = next_version(self.root)
        first = candidate(self.root, selected)
        second = candidate(self.root, selected)
        self.assertEqual(first, second)
        self.assertNotEqual(first['previousCommit'], first['commit'])
        self.assertEqual(git(self.root, 'rev-parse', 'HEAD'), first['previousCommit'])
        def contents(path):
            return git(self.root, 'show', first['commit'] + ':' + path)
        package = json.loads(contents('package.json'))
        lock = json.loads(contents('package-lock.json'))
        self.assertEqual([package['version'], lock['version'], lock['packages']['']['version']], [selected] * 3)
        self.assertIn(f"VERSION = '{selected}'", contents('shared/constants.js'))
        self.assertIn(f"VERSION = '{selected}'", contents('nextcloud/vansor_relations/lib/AppInfo/Application.php'))
        self.assertIn(f'<version>{selected}</version>', contents('nextcloud/vansor_relations/appinfo/info.xml'))
        self.assertEqual(json.loads(contents('docs/import-templates/import-contract.json'))['appVersion'], selected)
        self.assertEqual(contents('AGENTS.md'), contents('nextcloud/vansor_relations/docs/AGENTS.md'))
        self.assertEqual(contents('docs/API_CONTRACT.md'), contents('nextcloud/vansor_relations/docs/API_CONTRACT.md'))
        self.assertEqual(contents('docs/agent-skill/assets/import-contract.json'), contents('docs/import-templates/import-contract.json'))
        status = json.loads(contents('docs/release-status.json'))
        self.assertEqual(status['localValidation'], 'pending')
        self.assertEqual(status['verificationEvidence'], {})
        self.assertFalse(status['appStorePublished'])
        self.assertFalse(any(path.startswith('docs/verification/') for path in first['changedFiles']))
        self.assertIn('docs/downloads/vansor-agent-import-kit-' + selected + '.zip', first['changedFiles'])
        self.assertEqual(git(self.root, 'status', '--porcelain'), '')

    def test_dirty_source_is_rejected_before_preparation(self):
        (self.root / 'private-uncommitted.txt').write_text('Uncommitted changes must never enter a release.')
        with self.assertRaisesRegex(PreparationError, 'clean committed'):
            candidate(self.root, 'current')

    def test_verified_public_source_metadata_is_tagged_without_rewriting_history(self):
        public = 'https://gitlab.example.invalid/gitlab/fixture/workspace'
        first = candidate(self.root, 'current', public_url=public)
        second = candidate(self.root, 'current', public_url=public)
        self.assertEqual(first, second)
        self.assertTrue(first['publicSourceConfigured'])
        self.assertEqual(first['changedFiles'], ['nextcloud/vansor_relations/appinfo/info.xml'])
        xml = ET.fromstring(git(self.root, 'show', first['commit'] + ':nextcloud/vansor_relations/appinfo/info.xml'))
        self.assertEqual(xml.findtext('website'), public)
        self.assertEqual(xml.findtext('repository'), public + '.git')
        self.assertEqual(xml.findtext('bugs'), public + '/-/issues')
        for kind, file in [('user', 'docs/OVERVIEW.md'), ('admin', 'docs/INSTALL.md'), ('developer', 'CONTRIBUTING.md')]:
            self.assertEqual(xml.findtext('documentation/' + kind), public + '/-/blob/' + first['tag'] + '/' + file)
        self.assertEqual(xml.findtext('id'), 'vansor_relations')
        self.assertEqual(git(self.root, 'status', '--porcelain'), '')

    def test_downgrade_and_prerelease_are_rejected(self):
        for value in ['0.0.0', 'v0.1.6', '0.1.6-rc.1', '01.1.6', '0.1.6; echo private', '9' * 50 + '.1.1']:
            with self.subTest(value=value), self.assertRaises(PreparationError):
                candidate(self.root, value)

    def test_stale_lockfile_does_not_get_silently_repaired(self):
        path = self.root / 'package-lock.json'
        value = json.loads(path.read_text())
        value['packages']['']['version'] = '0.0.0'
        path.write_text(json.dumps(value))
        with self.assertRaisesRegex(PreparationError, 'do not agree'):
            update(self.root, next_version(self.root))
