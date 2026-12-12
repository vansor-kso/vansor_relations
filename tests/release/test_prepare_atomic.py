"""Run atomic compare-and-swap ref updates against a disposable bare Git server."""
from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_prepare_support import git
from release_prepare.git import atomic_push, push_environment


class AtomicReleasePushTests(unittest.TestCase):
    """Prove that a failed branch/tag lease cannot partially publish the release."""

    def setUp(self):
        """Create a local-only Git server with push-option support."""
        self.temporary = tempfile.TemporaryDirectory(prefix='atomic-release-test-')
        self.addCleanup(self.temporary.cleanup)
        self.base = Path(self.temporary.name)
        self.root = self.base / 'source'
        self.root.mkdir()
        git(self.root, 'init', '--quiet', '-b', 'main')
        (self.root / 'version.txt').write_text('0.1.5\n')
        git(self.root, 'add', '.')
        git(self.root, 'commit', '--quiet', '-m', 'Base source')
        self.before = git(self.root, 'rev-parse', 'HEAD')
        self.remote = self.base / 'remote.git'
        git(self.base, 'clone', '--quiet', '--bare', str(self.root), str(self.remote))
        git(self.remote, 'config', 'receive.advertisePushOptions', 'true')
        (self.root / 'version.txt').write_text('0.1.6\n')
        git(self.root, 'add', '.')
        git(self.root, 'commit', '--quiet', '-m', 'New release')
        self.plan = {'previousCommit': self.before, 'commit': git(self.root, 'rev-parse', 'HEAD'), 'tag': 'v0.1.6'}

    def push(self):
        """Use the production refspecs with local transport and no credentials."""
        with patch('release_prepare.git.push_environment', return_value=dict(os.environ)):
            return atomic_push(self.root, str(self.remote), 'main', self.plan, 'fictional-test-token')

    def test_branch_and_tag_change_together(self):
        self.assertTrue(self.push())
        self.assertEqual(git(self.remote, 'rev-parse', 'refs/heads/main'), self.plan['commit'])
        self.assertEqual(git(self.remote, 'rev-parse', 'refs/tags/v0.1.6'), self.plan['commit'])

    def test_existing_tag_rejects_branch_update_atomically(self):
        git(self.remote, 'tag', 'v0.1.6', self.before)
        self.assertFalse(self.push())
        self.assertEqual(git(self.remote, 'rev-parse', 'refs/heads/main'), self.before)
        self.assertEqual(git(self.remote, 'rev-parse', 'refs/tags/v0.1.6'), self.before)

    def test_advanced_branch_rejects_tag_creation_atomically(self):
        other = self.base / 'other'
        git(self.base, 'clone', '--quiet', str(self.remote), str(other))
        (other / 'new-work.txt').write_text('Concurrent source work\n')
        git(other, 'add', '.')
        git(other, 'commit', '--quiet', '-m', 'Concurrent update')
        git(other, 'push', '--quiet', 'origin', 'main')
        other_head = git(other, 'rev-parse', 'HEAD')
        self.assertFalse(self.push())
        self.assertEqual(git(self.remote, 'rev-parse', 'refs/heads/main'), other_head)
        self.assertEqual(git(self.remote, 'tag', '--list'), '')

    def test_credentials_are_scoped_in_environment_and_traces_disabled(self):
        with patch.dict(os.environ, {'GIT_TRACE_CURL': '1', 'GIT_CURL_VERBOSE': '1'}):
            env = push_environment('https://gitlab.example.invalid/group/app.git', 'fictional-test-token')
        self.assertNotIn('GIT_TRACE_CURL', env)
        self.assertNotIn('GIT_CURL_VERBOSE', env)
        settings = {env['GIT_CONFIG_KEY_' + str(i)]: env['GIT_CONFIG_VALUE_' + str(i)]
                    for i in range(int(env['GIT_CONFIG_COUNT']))}
        self.assertEqual(settings['http.followRedirects'], 'false')
        self.assertIn('http.https://gitlab.example.invalid/group/app.git.extraHeader', settings)
        self.assertEqual(env['GIT_TERMINAL_PROMPT'], '0')
