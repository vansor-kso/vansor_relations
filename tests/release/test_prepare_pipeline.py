"""Validate protected preparation, stale refs and uncertain-push reconciliation."""
from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock

from test_prepare_support import FakeGitLab, context, git, source_fixture
from release_prepare.errors import PreparationError
from release_prepare.git import candidate
from release_prepare.prepare import prepare


class PreparePipelineTests(unittest.TestCase):
    """Use actual source generation with a controlled remote API/push boundary."""

    @classmethod
    def setUpClass(cls):
        """Make a single immutable fixture from the current generic source."""
        cls.fixture, cls.source = source_fixture()

    @classmethod
    def tearDownClass(cls):
        """Release the disposable source fixture."""
        cls.fixture.cleanup()

    def setUp(self):
        """Isolate each pipeline's Git worktrees and generated object state."""
        self.temporary = tempfile.TemporaryDirectory(prefix='release-pipeline-test-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name) / 'source'
        git(Path(self.temporary.name), 'clone', '--quiet', '--no-hardlinks', str(self.source), str(self.root))
        self.env = context(self.root)
        self.version = json.loads((self.root / 'package.json').read_text())['version']
        plan = candidate(self.root, 'current', public_url='https://gitlab.example.invalid/fixture/workspace')
        self.tag = {'name': 'v' + self.version, 'protected': True, 'commit': {'id': plan['commit']}}

    def test_planning_has_no_remote_reads_or_writes(self):
        api, push = Mock(), Mock()
        report = prepare(self.root, 'current', client=api, push=push)
        self.assertEqual(report['status'], 'planned')
        self.assertFalse(report['remoteVerified'])
        self.assertTrue(report['dryRun'])
        api.assert_not_called()
        self.assertEqual(api.method_calls, [])
        push.assert_not_called()

    def test_protected_manual_default_branch_is_required(self):
        for key, value in [('CI', 'false'), ('CI_COMMIT_REF_PROTECTED', 'false'),
                           ('CI_COMMIT_BRANCH', 'feature'), ('CI_PIPELINE_SOURCE', 'push'),
                           ('CI_COMMIT_SHA', 'a' * 40)]:
            with self.subTest(key=key), self.assertRaises(PreparationError):
                prepare(self.root, 'current', publish=True, env=dict(self.env, **{key: value}), push=Mock())

    def test_atomic_push_follows_all_policy_checks_and_confirms_exact_tag(self):
        api = FakeGitLab(self.env['CI_COMMIT_SHA'], [None, self.tag])
        def push(*args):
            self.assertEqual(api.events, ['project', 'branch', 'policy', 'unambiguous', 'latest', 'tag'])
            api.events.append('push')
            return True
        report = prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
        self.assertEqual(report['status'], 'prepared')
        self.assertTrue(report['repositoryUpdated'])
        self.assertTrue(report['remoteVerified'])
        self.assertFalse(report['dryRun'])
        self.assertEqual(report['projectPath'], 'fixture/workspace')
        self.assertEqual(api.events[-2:], ['push', 'tag'])

    def test_stale_default_branch_is_rejected_without_push(self):
        api, push = FakeGitLab('a' * 40, [None]), Mock()
        with self.assertRaisesRegex(PreparationError, 'default branch advanced'):
            prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
        push.assert_not_called()

    def test_identical_existing_protected_tag_is_reused_without_push(self):
        api, push = FakeGitLab('a' * 40, [self.tag]), Mock()
        report = prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
        self.assertTrue(report['existingTagReused'])
        self.assertFalse(report['repositoryUpdated'])
        self.assertTrue(report['remoteVerified'])
        push.assert_not_called()

    def test_conflicting_or_unprotected_existing_tag_is_never_replaced(self):
        for item in [dict(self.tag, commit={'id': 'b' * 40}), dict(self.tag, protected=False)]:
            with self.subTest(item=item):
                api, push = FakeGitLab(self.env['CI_COMMIT_SHA'], [item]), Mock()
                with self.assertRaisesRegex(PreparationError, 'will not be replaced'):
                    prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
                push.assert_not_called()

    def test_lost_push_acknowledgement_is_reconciled_without_repeating_mutation(self):
        api, push = FakeGitLab(self.env['CI_COMMIT_SHA'], [None, self.tag]), Mock(return_value=False)
        report = prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
        self.assertTrue(report['uncertainPushReconciled'])
        push.assert_called_once()

    def test_unreconciled_push_stops_without_a_second_mutation(self):
        for value in [None, PreparationError('Read unavailable')]:
            with self.subTest(value=value):
                api = FakeGitLab(self.env['CI_COMMIT_SHA'], [None, value])
                push = Mock(return_value=False)
                with self.assertRaises(PreparationError):
                    prepare(self.root, 'current', publish=True, env=self.env, client=api, push=push)
                push.assert_called_once()
