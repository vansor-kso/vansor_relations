"""Offline unit tests: no real GitHub or App Store publication."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('publish_appstore', ROOT / 'scripts/publish-appstore.py')
publication = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publication)


class StorePublicationTests(unittest.TestCase):
    def test_only_stable_versions(self):
        self.assertEqual(publication.version_tuple('v0.1.5'), (0, 1, 5))
        for value in ('0.1.5', 'v0.1.5-beta', 'v01.1.5', 'main', 'v0.1.5+test'):
            with self.assertRaises(publication.PublicationError):
                publication.version_tuple(value)

    def test_catalogue_accepts_matching_existing_release_only(self):
        url = 'https://github.com/example/workspace/releases/download/v0.1.5/example.tar.gz'
        def feed(version='0.1.5', download=url, signature='verified'):
            return [{'id': publication.APP_ID, 'releases': [{'version': version, 'download': download, 'signature': signature}]}]
        self.assertEqual(publication.catalogue_release_state(feed(), 'v0.1.5', url, 'verified'), 'already-published')
        self.assertEqual(publication.catalogue_release_state(feed('0.1.4'), 'v0.1.5', url, 'verified'), 'not-observed')
        for payload in (feed(signature='different'), feed(download='https://example.com/other.tar.gz'), feed('0.1.6'), []):
            with self.assertRaises(publication.PublicationError):
                publication.catalogue_release_state(payload, 'v0.1.5', url, 'verified')

    def test_download_must_match_size_and_hash(self):
        content = b'signed example bytes'
        report = {'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()}
        with patch.object(publication, 'public_bytes', return_value=content):
            publication.public_archive_matches('https://example.com/test', report)
        with patch.object(publication, 'public_bytes', return_value=b'wrong content'):
            with self.assertRaises(publication.PublicationError):
                publication.public_archive_matches('https://example.com/test', report)

    def test_missing_token_stops_before_external_request(self):
        with patch.object(publication.urllib.request, 'build_opener') as opener:
            with self.assertRaises(publication.PublicationError):
                publication.post_release('', 'https://example.com/a.tar.gz', 'example')
            opener.assert_not_called()

    def test_no_token_redirect(self):
        with self.assertRaises(publication.PublicationError):
            publication.NoRedirect().redirect_request(None, None, 302, 'redirect', {}, 'https://example.com')


    def test_https_is_required_before_a_public_request(self):
        for url in ('http://example.com/a', 'https://user:password@example.com/a', 'file:///tmp/archive', 'https://example.com/a#fragment'):
            with self.subTest(url=url), patch.object(publication.urllib.request, 'build_opener') as opener:
                with self.assertRaises(publication.PublicationError):
                    publication.public_bytes(url, 20)
                opener.assert_not_called()
        with self.assertRaises(publication.PublicationError):
            publication.HttpsRedirect().redirect_request(None, None, 302, '', {}, 'http://example.com/a')

    def test_store_accepts_both_success_codes_and_posts_only_public_metadata(self):
        for status in (200, 201):
            response = Mock(status=status)
            response.__enter__ = Mock(return_value=response)
            response.__exit__ = Mock(return_value=False)
            opener = Mock()
            opener.open.return_value = response
            with patch.object(publication.urllib.request, 'build_opener', return_value=opener):
                self.assertEqual(publication.post_release('fixture-token', 'https://example.com/a.tar.gz', 'signature'), status)
            request = opener.open.call_args.args[0]
            self.assertEqual(request.full_url, 'https://apps.nextcloud.com/api/v1/apps/releases')
            self.assertEqual(request.get_header('Authorization'), 'Token fixture-token')
            self.assertEqual(json.loads(request.data), {'download': 'https://example.com/a.tar.gz', 'signature': 'signature', 'nightly': False})

    def test_ambiguous_store_failure_is_not_retried_or_exposed(self):
        opener = Mock()
        opener.open.side_effect = TimeoutError('fixture-token must not be logged')
        with patch.object(publication.urllib.request, 'build_opener', return_value=opener):
            with self.assertRaisesRegex(publication.PublicationError, 'outcome is uncertain') as error:
                publication.post_release('fixture-token', 'https://example.com/a.tar.gz', 'signature')
        self.assertNotIn('fixture-token', str(error.exception))
        self.assertEqual(opener.open.call_count, 1)

    def test_identical_catalogue_signature_accepts_transport_whitespace(self):
        feed = [{'id': publication.APP_ID, 'releases': [{'version': '0.1.5', 'download': 'https://example.com/a', 'signature': 'sig\nnature\n'}]}]
        self.assertEqual(publication.catalogue_release_state(feed, 'v0.1.5', 'https://example.com/a', 'signature'), 'already-published')


class GithubPublicationFlowTests(unittest.TestCase):
    """Exercise decisions before a real release or Store mutation can happen."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.archive = 'vansor_relations-0.1.5-signed.tar.gz'
        names = [self.archive, self.archive + '.sig', self.archive + '.json', self.archive + '.sha256', 'vansor_relations.crt', 'app-registration.sig']
        self.assets = [self.directory / name for name in names]
        for asset in self.assets:
            asset.write_text('fictional')
        self.commit = 'a' * 40
        self.report = {'archive': self.archive, 'version': '0.1.5', 'source': {'commit': self.commit}, 'sha256': 'b' * 64, 'bytes': 9, 'files': 10}
        self.release = {'tagName': 'v0.1.5', 'isDraft': True, 'isPrerelease': False,
                        'assets': [{'name': asset.name, 'size': asset.stat().st_size} for asset in self.assets]}
        self.checker = Mock()
        self.checker.validate_candidate.return_value = (self.report, self.assets)
        self.mutations = []
        self.corrupt_asset = False

    def gh(self, *args):
        if args[0] == 'api':
            return self.commit
        if args[:2] == ('release', 'view'):
            return json.dumps(self.release)
        if args[:2] == ('release', 'download'):
            destination = Path(args[args.index('--dir') + 1])
            for asset in self.assets:
                data = b'corrupted' if self.corrupt_asset and asset.name.endswith('.sig') else asset.read_bytes()
                (destination / asset.name).write_bytes(data)
            return ''
        self.mutations.append(args)
        return ''

    def call(self):
        return publication.publish('v0.1.5', self.directory, self.directory, 'example/workspace', 'fixture-token')

    def test_draft_published_only_after_candidate_and_catalogue_checks(self):
        with patch.object(publication, 'upload_checker', return_value=self.checker), \
                patch.object(publication, 'gh', side_effect=self.gh), \
                patch.object(publication.subprocess, 'check_output', return_value=self.commit), \
                patch.object(publication, 'store_state', return_value='not-observed'), \
                patch.object(publication, 'public_archive_matches'), \
                patch.object(publication, 'post_release', return_value=201) as post:
            result = self.call()
        self.checker.verify_trusted_archive.assert_called_once()
        self.assertEqual(self.mutations, [('release', 'edit', 'v0.1.5', '--repo', 'example/workspace', '--draft=false')])
        post.assert_called_once()
        self.assertTrue(result['storeAccepted'])
        self.assertFalse(result['installationVerified'])
        self.assertEqual(result['files'], 10)

    def test_same_length_wrong_draft_bytes_block_both_publications(self):
        self.corrupt_asset = True
        with patch.object(publication, 'upload_checker', return_value=self.checker), \
                patch.object(publication, 'gh', side_effect=self.gh), \
                patch.object(publication.subprocess, 'check_output', return_value=self.commit), \
                patch.object(publication, 'post_release') as post:
            with self.assertRaisesRegex(publication.PublicationError, 'asset bytes differ'):
                self.call()
        self.assertEqual(self.mutations, [])
        post.assert_not_called()

    def test_duplicate_asset_names_stop_before_publication(self):
        self.release['assets'].append(self.release['assets'][0])
        with patch.object(publication, 'upload_checker', return_value=self.checker), \
                patch.object(publication, 'gh', side_effect=self.gh), \
                patch.object(publication.subprocess, 'check_output', return_value=self.commit), \
                patch.object(publication, 'post_release') as post:
            with self.assertRaisesRegex(publication.PublicationError, 'assets differ'):
                self.call()
        self.assertEqual(self.mutations, [])
        post.assert_not_called()

    def test_identical_existing_store_release_does_not_repeat_post(self):
        self.release['isDraft'] = False
        with patch.object(publication, 'upload_checker', return_value=self.checker), \
                patch.object(publication, 'gh', side_effect=self.gh), \
                patch.object(publication.subprocess, 'check_output', return_value=self.commit), \
                patch.object(publication, 'store_state', return_value='already-published'), \
                patch.object(publication, 'public_archive_matches'), \
                patch.object(publication, 'post_release') as post:
            result = self.call()
        post.assert_not_called()
        self.assertEqual(self.mutations, [])
        self.assertTrue(result['cataloguePreviouslyObserved'])

    def test_changed_public_bytes_stop_store_submission(self):
        self.release['isDraft'] = False
        with patch.object(publication, 'upload_checker', return_value=self.checker), \
                patch.object(publication, 'gh', side_effect=self.gh), \
                patch.object(publication.subprocess, 'check_output', return_value=self.commit), \
                patch.object(publication, 'store_state', return_value='not-observed'), \
                patch.object(publication, 'public_archive_matches', side_effect=publication.PublicationError('bytes changed')), \
                patch.object(publication, 'post_release') as post:
            with self.assertRaisesRegex(publication.PublicationError, 'bytes changed'):
                self.call()
        post.assert_not_called()


if __name__ == '__main__':
    unittest.main()
