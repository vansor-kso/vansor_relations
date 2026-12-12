"""Check GitLab identity, pagination, protection and credential boundaries."""
from __future__ import annotations

import io
import json
import unittest
import urllib.error
from unittest.mock import Mock, patch

from test_prepare_support import ROOT
from release_prepare.errors import PreparationError
from release_prepare.gitlab import GitLab, https_url
from release_prepare.transport import NoRedirect


class GitLabPreparationTests(unittest.TestCase):
    """Use explicit fake API responses; no repository or network mutations occur."""

    def setUp(self):
        """Construct the client with reserved example infrastructure."""
        self.api = GitLab('https://gitlab.example.invalid/gitlab/api/v4', '17', 'fictional-test-token')
        self.project = {'id': 17, 'visibility': 'public', 'default_branch': 'main',
                        'path_with_namespace': 'fixture/workspace',
                        'http_url_to_repo': 'https://gitlab.example.invalid/gitlab/fixture/workspace.git'}

    def test_project_identity_and_same_origin_are_required(self):
        with patch.object(self.api, 'get', return_value=self.project):
            self.assertEqual(self.api.project('main', 'fixture/workspace'), self.project['http_url_to_repo'])
        for key, value in [('id', 18), ('visibility', 'private'), ('default_branch', 'other'),
                           ('path_with_namespace', 'different/project'),
                           ('http_url_to_repo', 'https://gitlab.example.invalid/gitlab/other/project.git'),
                           ('http_url_to_repo', 'https://different.example.invalid/fixture/workspace.git')]:
            with self.subTest(key=key), patch.object(self.api, 'get', return_value=dict(self.project, **{key: value})):
                with self.assertRaises(PreparationError):
                    self.api.project('main', 'fixture/workspace')

    def test_unsafe_urls_and_malformed_credentials_are_rejected(self):
        for value in ['http://gitlab.example.invalid/api/v4', 'https://user:secret@gitlab.example.invalid/api/v4',
                      'https://gitlab.example.invalid/api/v4?token=secret', 'https://gitlab.example.invalid/../api/v4', None]:
            with self.subTest(value=value), self.assertRaises(PreparationError):
                https_url(value)
        for token in ['', 'token with spaces', 'token\x00value', '\nsecret']:
            with self.subTest(token=token), self.assertRaises(PreparationError):
                GitLab('https://gitlab.example.invalid/api/v4', '17', token)

    def test_existing_protected_tag_rule_is_required_without_mutation(self):
        grant = {'name': 'v*', 'create_access_levels': [{'access_level': 40}]}
        with patch.object(self.api, 'collection', return_value=[grant]):
            self.api.require_tag_policy('v0.1.6')
        for rules in [[], [dict(grant, name='test-*')], [dict(grant, create_access_levels=[{'access_level': 0}])]]:
            with self.subTest(rules=rules), patch.object(self.api, 'collection', return_value=rules):
                with self.assertRaisesRegex(PreparationError, r'protected v\*'):
                    self.api.require_tag_policy('v0.1.6')

    def test_tag_inventory_reads_later_pages_before_allowing_a_version(self):
        pages = [[{'name': 'v0.1.4'}] * 100, [{'name': 'v0.1.9'}]]
        with patch.object(self.api, 'get', side_effect=pages) as get:
            with self.assertRaisesRegex(PreparationError, 'newer stable'):
                self.api.require_latest('0.1.6')
            self.assertEqual(get.call_count, 2)
            self.assertTrue(get.call_args.args[0].endswith('page=2'))

    def test_same_named_branch_blocks_tag_pipeline_preparation(self):
        with patch.object(self.api, 'get', return_value=None):
            self.api.require_unambiguous_tag('v0.1.6')
        with patch.object(self.api, 'get', return_value={'name': 'v0.1.6'}):
            with self.assertRaisesRegex(PreparationError, 'unambiguously'):
                self.api.require_unambiguous_tag('v0.1.6')

    def test_unbounded_inventory_cannot_be_treated_as_complete(self):
        with patch.object(self.api, 'get', return_value=[{'name': 'v0.1.4'}] * 100):
            with self.assertRaisesRegex(PreparationError, '10,000-entry'):
                self.api.require_latest('0.1.6')

    def test_branch_must_have_effective_protection_and_valid_commit(self):
        branch = {'name': 'main', 'protected': True, 'commit': {'id': 'a' * 40}}
        with patch.object(self.api, 'get', return_value=branch):
            self.assertEqual(self.api.branch('main'), branch)
        for value in [dict(branch, protected=False), dict(branch, commit=None), dict(branch, commit={'id': 42})]:
            with self.subTest(value=value), patch.object(self.api, 'get', return_value=value):
                with self.assertRaises(PreparationError):
                    self.api.branch('main')

    def test_http_errors_never_expose_response_body_or_credentials(self):
        error = urllib.error.HTTPError(self.api.base, 403, 'fictional-sensitive-diagnostic', {}, io.BytesIO(b'private diagnostic'))
        opener = Mock()
        opener.open.side_effect = error
        with patch('urllib.request.build_opener', return_value=opener), self.assertRaises(PreparationError) as caught:
            self.api.get()
        self.assertIn('HTTP 403', str(caught.exception))
        self.assertNotIn('private', str(caught.exception))
        self.assertNotIn('fictional-sensitive-diagnostic', str(caught.exception))
        self.assertNotIn('fictional-test-token', str(caught.exception))

    def test_missing_tag_is_distinct_from_authentication_failure(self):
        opener = Mock()
        opener.open.side_effect = urllib.error.HTTPError(self.api.base, 404, 'Missing', {}, None)
        with patch('urllib.request.build_opener', return_value=opener):
            self.assertIsNone(self.api.tag('v0.1.6'))
            with self.assertRaises(PreparationError):
                self.api.get()

    def test_authenticated_redirects_are_not_followed(self):
        self.assertIsNone(NoRedirect().redirect_request(None, None, 302, 'Found', {}, 'https://other.example.invalid'))
