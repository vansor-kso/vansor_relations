"""Assert credential routing, bounded discovery and sanitized trigger failures."""
from __future__ import annotations

import io
import json
import unittest
import urllib.error
from unittest.mock import Mock, patch

from test_follow_support import environment
from release_follow.client import ReleaseClient
from release_prepare.errors import PreparationError


class FollowClientTests(unittest.TestCase):
    """Mock the HTTP transport, not the request construction or pagination logic."""

    def setUp(self):
        self.api = ReleaseClient(environment()['CI_API_V4_URL'], '17', 'fictional-read-token')

    def test_trigger_body_has_job_token_but_never_repository_credentials_or_variables(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.read.return_value = b'{"id": 201}'
        opener = Mock()
        opener.open.return_value = response
        with patch('urllib.request.build_opener', return_value=opener):
            self.assertEqual(self.api.trigger('v0.1.6', {'action': 'release'}, 'fictional-job-token'), {'id': 201})
        request = opener.open.call_args.args[0]
        self.assertEqual(request.method, 'POST')
        self.assertEqual(request.full_url, self.api.base + '/trigger/pipeline')
        body = json.loads(request.data)
        self.assertEqual(body['token'], 'fictional-job-token')
        self.assertNotIn('variables', body)
        self.assertNotIn('fictional-read-token', str(request.headers) + str(body))
        self.assertNotIn('fictional-job-token', request.full_url)
        self.assertEqual(opener.open.call_count, 1)

    def test_failed_post_never_retries_or_exposes_error_body(self):
        opener = Mock()
        opener.open.side_effect = urllib.error.HTTPError(self.api.base, 422, 'private-response', {}, io.BytesIO(b'sensitive'))
        with patch('urllib.request.build_opener', return_value=opener), self.assertRaises(PreparationError) as caught:
            self.api.trigger('v0.1.6', {}, 'fictional-job-token')
        self.assertIn('HTTP 422', str(caught.exception))
        for secret in ['private-response', 'sensitive', 'fictional-job-token', 'fictional-read-token']:
            self.assertNotIn(secret, str(caught.exception))
        self.assertEqual(opener.open.call_count, 1)

    def test_discovery_uses_exact_name_ref_sha_source_and_paginates(self):
        with patch.object(self.api, 'get', side_effect=[[{'id': 1}] * 100, [{'id': 201}]]) as get:
            self.assertEqual(len(self.api.matching('VANSOR release nonce', 'v0.1.6', 'b' * 40)), 101)
        self.assertIn('name=VANSOR+release+nonce', get.call_args_list[0].args[0])
        self.assertIn('source=pipeline', get.call_args_list[0].args[0])
        self.assertTrue(get.call_args.args[0].endswith('page=2'))

    def test_prior_job_attempts_are_explicitly_included(self):
        with patch.object(self.api, 'get', return_value=[]) as get:
            self.api.attempts('91')
        self.assertIn('/pipelines/91/jobs?include_retried=true', get.call_args.args[0])

    def test_inventory_and_pipeline_identifiers_fail_closed(self):
        with patch.object(self.api, 'get', return_value=[{'id': 1}] * 100):
            with self.assertRaisesRegex(PreparationError, '10,000-entry'):
                self.api.matching('request', 'v0.1.6', 'b' * 40)
        for value in [None, True, 0, '201', -1]:
            with self.subTest(value=value), self.assertRaises(PreparationError):
                self.api.pipeline(value)
