"""Verify GitLab release reconciliation offline, without publishing any artifact."""
import importlib.util
import json
import os
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]


def load(name):
    """Import release helpers without running their command-line entrypoints."""
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gitlab = load('publish-gitlab')
signer = load('sign-release')
acceptance = load('check-appstore-install')


class GitlabPublicationTests(unittest.TestCase):
    """Check immutable assets, exact tags and constrained API credentials."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.asset = self.directory / 'vansor_relations-0.1.5-signed.tar.gz'
        self.asset.write_bytes(b'fictional signed package')
        self.base = 'https://gitlab.example.com/api/v4/projects/42'

    def test_api_prefix_rejects_credentials_and_unscoped_destinations(self):
        self.assertEqual(gitlab.project_api('https://gitlab.example.com/api/v4', '42'), self.base)
        for origin, identifier in (('http://gitlab.example.com/api/v4', '42'),
                                   ('https://user:token@gitlab.example.com/api/v4', '42'),
                                   ('https://gitlab.example.com/elsewhere', '42'),
                                   ('https://gitlab.example.com/api/v4?token=secret', '42'),
                                   ('https://gitlab.example.com/api/v4', '../1')):
            with self.assertRaises(gitlab.store.PublicationError):
                gitlab.project_api(origin, identifier)

    def test_identical_public_package_is_not_uploaded_again(self):
        with patch.object(gitlab.store, 'public_bytes', return_value=self.asset.read_bytes()), \
                patch.object(gitlab, 'api_request') as api:
            links = gitlab.publish_assets(self.base, '0.1.5', [self.asset], 'job-token')
        api.assert_not_called()
        self.assertEqual(links[0]['url'], self.base + '/packages/generic/vansor_relations/0.1.5/' + self.asset.name)

    def test_conflicting_package_is_never_replaced(self):
        with patch.object(gitlab.store, 'public_bytes', return_value=b'changed'), \
                patch.object(gitlab, 'api_request') as api:
            with self.assertRaisesRegex(gitlab.store.PublicationError, 'use a new version'):
                gitlab.publish_assets(self.base, '0.1.5', [self.asset], 'job-token')
        api.assert_not_called()

    def test_missing_package_is_uploaded_once_and_anonymously_verified(self):
        missing = urllib.error.HTTPError('https://gitlab.example.com/fixture', 404, 'missing', {}, None)
        with patch.object(gitlab.store, 'public_bytes', side_effect=[missing, self.asset.read_bytes()]) as public, \
                patch.object(gitlab, 'api_request') as api:
            gitlab.publish_assets(self.base, '0.1.5', [self.asset], 'job-token')
        self.assertEqual(public.call_count, 2)
        api.assert_called_once()
        self.assertEqual(api.call_args.args[3:], ('PUT', self.asset.read_bytes()))

    def test_inaccessible_package_is_not_treated_as_missing(self):
        forbidden = urllib.error.HTTPError('https://gitlab.example.com/fixture', 403, 'private', {}, None)
        with patch.object(gitlab.store, 'public_bytes', side_effect=forbidden), patch.object(gitlab, 'api_request') as api:
            with self.assertRaisesRegex(gitlab.store.PublicationError, 'anonymously readable'):
                gitlab.publish_assets(self.base, '0.1.5', [self.asset], 'job-token')
        api.assert_not_called()

    def test_tag_must_be_existing_protected_and_exact(self):
        commit = 'a' * 40
        for tag in ({'name': 'v0.1.5', 'protected': False, 'commit': {'id': commit}},
                    {'name': 'v0.1.5', 'protected': True, 'commit': {'id': 'b' * 40}},
                    {'name': 'v0.1.6', 'protected': True, 'commit': {'id': commit}}):
            with patch.object(gitlab, 'public_json', return_value=tag):
                with self.assertRaises(gitlab.store.PublicationError):
                    gitlab.verify_tag(self.base, 'v0.1.5', commit)

    def test_existing_release_is_reconciled_without_update(self):
        report = {'version': '0.1.5', 'source': {'commit': 'a' * 40}, 'sha256': 'b' * 64}
        links = [{'name': self.asset.name, 'url': 'https://gitlab.example.com/archive', 'link_type': 'package'}]
        existing = {'tag_name': 'v0.1.5', 'commit': {'id': 'a' * 40}, 'assets': {'links': links}}
        with patch.object(gitlab, 'api_request', return_value=existing) as api:
            gitlab.ensure_release(self.base, 'v0.1.5', report, links, 'job-token')
        api.assert_called_once()
        existing['commit']['id'] = 'c' * 40
        with patch.object(gitlab, 'api_request', return_value=existing) as api:
            with self.assertRaisesRegex(gitlab.store.PublicationError, 'differs'):
                gitlab.ensure_release(self.base, 'v0.1.5', report, links, 'job-token')
        api.assert_called_once()

    def test_job_token_is_used_only_on_selected_project(self):
        response = Mock()
        response.read.return_value = b'{}'
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        opener = Mock()
        opener.open.return_value = response
        with patch.object(gitlab.urllib.request, 'build_opener', return_value=opener):
            gitlab.api_request(self.base, '/releases', 'fixture-job-token', 'POST', {'tag_name': 'v0.1.5'})
        request = opener.open.call_args.args[0]
        self.assertEqual(request.full_url, self.base + '/releases')
        self.assertEqual(request.get_header('Job-token'), 'fixture-job-token')
        self.assertIsNone(request.get_header('Authorization'))
        self.assertEqual(json.loads(request.data), {'tag_name': 'v0.1.5'})

    def publish_candidate(self, baseline=None, *, trust_error=None):
        """Exercise the publisher flow while mocking authenticated and crypto boundaries."""
        report = {'version': '0.1.5', 'archive': self.asset.name, 'source': {'commit': 'a' * 40}, 'sha256': 'b' * 64}
        (self.directory / (self.asset.name + '.sig')).write_text('fictional-signature')
        assets = [self.asset]
        for index in range(5):
            path = self.directory / f'candidate-{index}.txt'; path.write_text('fictional evidence')
            assets.append(path)
        checker = Mock(); checker.validate_candidate.return_value = (report, assets)
        observed = {}

        def uploaded(base, version, paths, token):
            observed['paths'] = [path.name for path in paths]
            observed['bytes'] = {path.name: path.read_bytes() for path in paths}
            return [{'name': path.name, 'url': base + '/packages/generic/vansor_relations/' + version + '/' + path.name,
                     'link_type': 'package'} for path in paths]

        with patch.object(gitlab, 'public_json', return_value={'id': 42, 'visibility': 'public'}), \
             patch.object(gitlab.store, 'upload_checker', return_value=checker), \
             patch.object(gitlab.subprocess, 'check_output', return_value='a' * 40), \
             patch.object(gitlab, 'verify_tag'), patch.object(gitlab.store, 'store_state'), \
             patch.object(gitlab, 'verify_receipt', side_effect=trust_error) as trust, \
             patch.object(gitlab, 'publish_assets', side_effect=uploaded) as upload, \
             patch.object(gitlab, 'ensure_release') as release, \
             patch.object(gitlab.store, 'submit_verified', return_value={'storeAccepted': True}) as submit:
            if trust_error:
                with self.assertRaises(RuntimeError):
                    gitlab.publish('v0.1.5', self.directory, self.directory / 'nextcloud',
                                   'https://gitlab.example.com/api/v4', '42', 'job-token', 'store-token', baseline)
                upload.assert_not_called(); release.assert_not_called(); submit.assert_not_called()
                return
            result = gitlab.publish('v0.1.5', self.directory, self.directory / 'nextcloud',
                                    'https://gitlab.example.com/api/v4', '42', 'job-token', 'store-token', baseline)
        checker.validate_candidate.assert_called_once_with(self.directory, 'v0.1.5')
        observed['links'] = release.call_args.args[3]
        return result, observed, trust

    def test_baseline_is_seventh_public_asset_outside_exact_signed_candidate(self):
        baseline = self.directory.parent / (self.directory.name + '-baseline.json')
        self.addCleanup(baseline.unlink, missing_ok=True)
        baseline.write_text('{"fixture":"public captured evidence"}\n')
        result, observed, trust = self.publish_candidate(baseline)
        name = 'vansor_relations-0.1.5-baseline.json'
        self.assertEqual(len(observed['paths']), 7); self.assertEqual(len(observed['links']), 7)
        self.assertEqual(observed['bytes'][name], baseline.read_bytes())
        self.assertEqual(result['baselineReceipt']['name'], name)
        self.assertFalse((self.directory / name).exists())
        trust.assert_called_once_with(baseline, '0.1.5', 'a' * 40, self.directory / 'nextcloud')

    def test_legacy_six_asset_candidate_remains_six_without_baseline_input(self):
        result, observed, trust = self.publish_candidate()
        self.assertEqual(len(observed['links']), 6); self.assertNotIn('baselineReceipt', result)
        trust.assert_not_called()

    def test_baseline_trust_failure_prevents_all_publication_writes(self):
        self.publish_candidate(self.directory / 'baseline.json', trust_error=RuntimeError('trust refusal'))


class SharedReleaseInputTests(unittest.TestCase):
    """Support File variables and provider URLs without weakening release identity."""

    def test_secret_file_variable_and_conflicting_sources(self):
        with tempfile.TemporaryDirectory() as temporary:
            secret = Path(temporary) / 'fictional-key'
            secret.write_text('fictional key fixture\n')
            with patch.dict(os.environ, {'APP_PRIVATE_KEY_FILE': str(secret)}, clear=True):
                self.assertEqual(signer.secret_value('APP_PRIVATE_KEY'), 'fictional key fixture\n')
            with patch.dict(os.environ, {'APP_PRIVATE_KEY_FILE': str(secret), 'APP_PRIVATE_KEY': 'second source'}, clear=True):
                with self.assertRaisesRegex(ValueError, 'not both'):
                    signer.secret_value('APP_PRIVATE_KEY')

    def test_acceptance_url_must_match_expected_signed_version(self):
        url = 'https://gitlab.example.com/api/v4/projects/42/packages/generic/vansor_relations/0.1.5/vansor_relations-0.1.5-signed.tar.gz'
        self.assertEqual(acceptance.published_archive_url('0.1.5', url), url)
        for invalid in (url.replace('https:', 'http:'), url.replace('0.1.5-signed', '0.1.4-signed'), url + '?token=secret', url.replace('https://', 'https://user:pass@')):
            with self.assertRaises(ValueError):
                acceptance.published_archive_url('0.1.5', invalid)


if __name__ == '__main__':
    unittest.main()
