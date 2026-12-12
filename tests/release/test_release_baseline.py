"""Exercise prepublication capture and immutable retry evidence without network writes."""

import copy
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from release_acceptance import baselines


def receipt():
    """Return fictional provenance for a previously published stable package."""
    return {'schemaVersion': 1, 'status': 'captured', 'appId': 'vansor_relations',
            'targetVersion': '0.1.5', 'sourceCommit': 'a' * 40,
            'source': {'kind': 'official-app-store-catalogue', 'url': 'https://apps.nextcloud.com/api/v1/apps.json'},
            'baseline': {'version': '0.1.4', 'download': 'https://example.invalid/vansor_relations-0.1.4-signed.tar.gz',
                         'signature': 'ZmFrZQ==', 'archiveSha256': 'b' * 64, 'files': 3,
                         'trustedIntegrityVerified': True, 'storeArchiveSignatureVerified': True}}


class CapturedBaselineTests(unittest.TestCase):
    """A disappearing old catalogue entry cannot turn a retry into an untested update."""

    def setUp(self):
        self.value = receipt()
        self.store = baselines.helper('publish-appstore.py')
        self.gitlab = baselines.helper('publish-gitlab.py')
        self.base = 'https://gitlab.example.invalid/api/v4'
        self.expected_url = self.base + '/projects/42/packages/generic/vansor_relations/0.1.5/vansor_relations-0.1.5-baseline.json'

    def helper(self, name):
        """Supply the two actual public validators while replacing only network boundaries."""
        return self.store if name == 'publish-appstore.py' else self.gitlab

    def test_wrong_source_version_prior_and_unverified_receipts_fail(self):
        baselines.validate_receipt(self.value, '0.1.5', 'a' * 40)
        changes = [{'sourceCommit': 'c' * 40}, {'targetVersion': '0.1.6'}, {'status': 'failed'},
                   {'schemaVersion': 2}, {'source': {'kind': 'unverified-local-file'}}]
        for change in changes:
            with self.subTest(change=change), self.assertRaises(ValueError):
                baselines.validate_receipt({**self.value, **change}, '0.1.5', 'a' * 40)
        for change in [{'version': '0.1.5'}, {'trustedIntegrityVerified': False},
                       {'storeArchiveSignatureVerified': False}, {'archiveSha256': ''}, {'files': True}]:
            value = copy.deepcopy(self.value); value['baseline'].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                baselines.validate_receipt(value, '0.1.5', 'a' * 40)

    def test_rerun_reuses_original_public_bytes_and_rechecks_prior_crypto(self):
        raw = json.dumps(self.value, indent=4).encode() + b'\n'
        with patch.object(baselines, 'helper', side_effect=self.helper), \
             patch.object(self.store, 'public_bytes', return_value=raw) as public, \
             patch.object(baselines, 'verify_prior_package') as trust:
            value, reused = baselines.capture('0.1.5', 'a' * 40, Path('/fixture'), api_url=self.base, project_id='42')
        self.assertEqual(value, self.value); self.assertEqual(reused, raw)
        public.assert_called_once_with(self.expected_url, 1_000_000)
        trust.assert_called_once_with(self.value['baseline'], Path('/fixture'), 'php')

    def test_wrong_candidate_receipt_stops_before_crypto_or_catalogue_fallback(self):
        self.value['sourceCommit'] = 'c' * 40
        with patch.object(baselines, 'helper', side_effect=self.helper), \
             patch.object(self.store, 'public_bytes', return_value=json.dumps(self.value).encode()) as public, \
             patch.object(baselines, 'verify_prior_package') as trust, self.assertRaises(ValueError):
            baselines.capture('0.1.5', 'a' * 40, Path('/fixture'), api_url=self.base, project_id='42')
        trust.assert_not_called(); self.assertEqual(public.call_count, 1)

    def test_only_missing_immutable_receipt_falls_back_to_live_prepublication_feed(self):
        missing = HTTPError(self.expected_url, 404, 'missing', {}, None)
        release = {key: self.value['baseline'][key] for key in ['version', 'download', 'signature']}
        feed = [{'id': 'vansor_relations', 'releases': [{**release, 'isNightly': False}]}]
        contents = {'sha256': 'b' * 64, 'files': {'one': '', 'two': '', 'three': ''}}
        with patch.object(baselines, 'helper', side_effect=self.helper), \
             patch.object(self.store, 'public_bytes', side_effect=[missing, json.dumps(feed).encode()]) as public, \
             patch.object(baselines, 'verify_prior_package', return_value=contents) as trust:
            value, reused = baselines.capture('0.1.5', 'a' * 40, Path('/fixture'), api_url=self.base, project_id='42')
        self.assertIsNone(reused); self.assertEqual(value['baseline'], self.value['baseline'])
        self.assertEqual(public.call_count, 2); trust.assert_called_once()
        self.assertEqual(value['source']['url'], 'https://apps.nextcloud.com/api/v1/apps.json')

    def test_inaccessible_registry_or_untrusted_prior_package_cannot_be_ignored(self):
        forbidden = HTTPError(self.expected_url, 403, 'private', {}, None)
        with patch.object(baselines, 'helper', side_effect=self.helper), \
             patch.object(self.store, 'public_bytes', side_effect=forbidden) as public, self.assertRaises(ValueError):
            baselines.capture('0.1.5', 'a' * 40, Path('/fixture'), api_url=self.base, project_id='42')
        self.assertEqual(public.call_count, 1)
        with patch.object(baselines, 'helper', side_effect=self.helper), \
             patch.object(self.store, 'public_bytes', return_value=json.dumps(self.value).encode()), \
             patch.object(baselines, 'verify_prior_package', side_effect=RuntimeError('trust refusal')), \
             self.assertRaises(RuntimeError):
            baselines.capture('0.1.5', 'a' * 40, Path('/fixture'), api_url=self.base, project_id='42')


if __name__ == '__main__':
    unittest.main()
