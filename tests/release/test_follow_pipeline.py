"""Verify one-write triggering, retry reconciliation and truthful terminal outcomes."""
from __future__ import annotations

import unittest

from test_follow_support import Clock, FakeRelease, environment, receipt
from release_follow.follow import follow
from release_follow.request import request
from release_prepare.errors import PreparationError


class FollowPipelineTests(unittest.TestCase):
    """Exercise real orchestration while keeping HTTP writes inside explicit fakes."""

    def run_follow(self, api, *, env=None, action='release', previous='auto', timeout=60, progress=lambda value: None):
        """Run one bounded observation with an immediately advancing fixture clock."""
        clock = Clock()
        return follow(receipt(), action, previous, env=env or environment(), client=api,
                      timeout_seconds=timeout, poll_seconds=10, reconcile_seconds=20,
                      clock=clock.now, sleep=clock.sleep, progress=progress)

    def test_exact_tag_trigger_has_only_five_validated_inputs_and_waits_for_success(self):
        api = FakeRelease(states=['pending', 'running', 'success'])
        updates = []
        result = self.run_follow(api, progress=updates.append)
        self.assertEqual(result['status'], 'succeeded')
        self.assertEqual(len(api.trigger_calls), 1)
        tag, inputs, token = api.trigger_calls[0]
        self.assertEqual(tag, 'v0.1.6')
        self.assertEqual(token, environment()['CI_JOB_TOKEN'])
        self.assertEqual(inputs, {'action': 'release', 'release_version': 'current', 'expected_commit': 'b' * 40,
                                 'previous_version': 'auto', 'release_request': result['requestNonce']})
        self.assertEqual([x['pipelineStatus'] for x in updates if x['status'] == 'following'], ['pending', 'running', 'success'])
        self.assertIn('attempts', api.events[:api.events.index('trigger')])

    def test_retry_reuses_same_named_tagged_pipeline_even_if_it_failed(self):
        api = FakeRelease(matches=[[{'id': 201}]], states=['failed'])
        result = self.run_follow(api, env=dict(environment(), CI_JOB_ID='152'))
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(result['pipelineStatus'], 'failed')
        self.assertTrue(result['existingPipelineReused'])
        self.assertEqual(api.trigger_calls, [])

    def test_job_retry_without_existing_pipeline_fails_uncertain_without_post(self):
        api = FakeRelease()
        api.jobs.insert(0, {'id': 150, 'name': 'follow_full_release', 'status': 'failed'})
        result = self.run_follow(api)
        self.assertEqual(result['status'], 'uncertain')
        self.assertEqual(api.trigger_calls, [])

    def test_timeout_after_post_reconciles_by_nonce_without_duplicate_write(self):
        api = FakeRelease(matches=[[], [], [{'id': 201}]], trigger_error=PreparationError('Timeout'))
        result = self.run_follow(api)
        self.assertEqual(result['status'], 'succeeded')
        self.assertTrue(result['uncertainTriggerReconciled'])
        self.assertEqual(len(api.trigger_calls), 1)

    def test_unconfirmed_post_remains_uncertain_and_never_repeats(self):
        for matches in [[[]], [[], PreparationError('Read failed')]]:
            with self.subTest(matches=matches):
                api = FakeRelease(matches=matches, trigger_error=PreparationError('Timeout'))
                result = self.run_follow(api)
                self.assertEqual(result['status'], 'uncertain')
                self.assertEqual(len(api.trigger_calls), 1)

    def test_multiple_matching_pipelines_never_choose_one_arbitrarily(self):
        api = FakeRelease(matches=[[{'id': 201}, {'id': 202}]])
        result = self.run_follow(api)
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(api.trigger_calls, [])

    def test_unfinished_or_manual_pipeline_times_out_instead_of_passing(self):
        for state in ['running', 'manual', 'waiting_for_resource']:
            with self.subTest(state=state):
                api = FakeRelease(states=[state])
                result = self.run_follow(api, timeout=21)
                self.assertEqual(result['status'], 'timed_out')
                self.assertEqual(result['pipelineStatus'], state)
                self.assertEqual(len(api.trigger_calls), 1)

    def test_failed_canceled_or_skipped_pipeline_is_never_success(self):
        for state in ['failed', 'canceled', 'skipped']:
            with self.subTest(state=state):
                self.assertEqual(self.run_follow(FakeRelease(states=[state]))['status'], 'failed')

    def test_exact_pipeline_identity_and_tag_protection_are_checked(self):
        for field, value in [('project_id', 18), ('ref', 'main'), ('sha', 'c' * 40), ('name', 'another-request'),
                             ('source', 'web'), ('tag', False), ('web_url', 'https://other.example.invalid/x')]:
            with self.subTest(field=field):
                api = FakeRelease(matches=[[{'id': 201}]])
                api.downstream[field] = value
                self.assertEqual(self.run_follow(api)['status'], 'failed')
                self.assertEqual(api.trigger_calls, [])
        api = FakeRelease()
        api.tag_value['protected'] = False
        self.assertEqual(self.run_follow(api)['status'], 'failed')
        self.assertEqual(api.trigger_calls, [])

    def test_wrong_parent_identity_and_missing_current_job_block_post(self):
        api = FakeRelease()
        api.parent['sha'] = 'c' * 40
        self.assertEqual(self.run_follow(api)['status'], 'failed')
        self.assertEqual(api.trigger_calls, [])
        api = FakeRelease()
        api.jobs = []
        self.assertEqual(self.run_follow(api)['status'], 'failed')
        self.assertEqual(api.trigger_calls, [])

    def test_request_nonce_survives_job_retry_but_changes_with_release_intent(self):
        original = request(receipt(), 'release', 'auto', environment())['requestNonce']
        self.assertEqual(original, request(receipt(), 'release', 'auto', dict(environment(), CI_JOB_ID='152'))['requestNonce'])
        self.assertNotEqual(original, request(receipt(), 'release-and-update', 'auto', environment())['requestNonce'])
        self.assertNotEqual(original, request(receipt(), 'release', '0.1.4', environment())['requestNonce'])
        self.assertNotEqual(original, request(receipt(), 'release', 'auto', dict(environment(), CI_PIPELINE_ID='92'))['requestNonce'])

    def test_untrusted_receipts_modes_baselines_and_unprotected_context_are_rejected(self):
        for patch in [{'remoteVerified': False}, {'dryRun': True}, {'projectPath': 'other/workspace'},
                      {'previousCommit': 'c' * 40}, {'commit': 'bad'}, {'tag': 'v0.1.5'}]:
            with self.subTest(patch=patch), self.assertRaises(PreparationError):
                request(dict(receipt(), **patch), 'release', 'auto', environment())
        for action, previous in [('verify', 'auto'), ('release', '0.1.6'), ('release', '0.1.7'), ('release', 'nonsense')]:
            with self.subTest(action=action, previous=previous), self.assertRaises(PreparationError):
                request(receipt(), action, previous, environment())
        for key, value in [('CI_COMMIT_REF_PROTECTED', 'false'), ('CI_COMMIT_BRANCH', 'feature'), ('CI_PIPELINE_SOURCE', 'push')]:
            with self.subTest(key=key), self.assertRaises(PreparationError):
                request(receipt(), 'release', 'auto', dict(environment(), **{key: value}))
