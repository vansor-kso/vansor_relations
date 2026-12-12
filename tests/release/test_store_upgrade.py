"""Test prior-release selection, provenance and failed-update/restore boundaries."""

import copy
import io
import json
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
from release_acceptance import store_upgrade as upgrade
from release_acceptance.artifacts import inspect_archive


def release(version, **changes):
    """Build public metadata for fictional signed archives only."""
    return {'version': version, 'isNightly': False,
            'download': f'https://example.invalid/{version}/vansor_relations-{version}-signed.tar.gz',
            'signature': 'ZmFrZQ==', **changes}


def feed(*releases):
    """Wrap releases in the official public feed's application-list shape."""
    return [{'id': 'vansor_relations', 'releases': list(releases)}]


def write_archive(path, version):
    """Make a harmless package used only where cryptographic trust is separately mocked."""
    files = {'appinfo/info.xml': f'<info><id>vansor_relations</id><version>{version}</version></info>'.encode(),
             'appinfo/signature.json': json.dumps({'hashes': {}, 'certificate': 'fake', 'signature': 'fake'}).encode(),
             'js/app.js': b'fictional asset'}
    with tarfile.open(path, 'w:gz') as packed:
        for name, value in files.items():
            member = tarfile.TarInfo('vansor_relations/' + name); member.size = len(value)
            packed.addfile(member, io.BytesIO(value))


class PreviousReleaseTests(unittest.TestCase):
    """Automatic selection does not invent a baseline or choose an unstable/newer release."""

    def test_selects_numerically_latest_older_stable_version(self):
        chosen = upgrade.select_previous(feed(release('0.1.9'), release('0.1.10'), release('0.2.0'),
                                              release('0.1.11', isNightly=True), release('0.1.12-rc.1')), '0.2.0')
        self.assertEqual(chosen['version'], '0.1.10')

    def test_explicit_baseline_is_respected_and_must_be_older(self):
        metadata = feed(release('0.1.3'), release('0.1.4'))
        self.assertEqual(upgrade.select_previous(metadata, '0.1.5', '0.1.3')['version'], '0.1.3')
        for version in ['0.1.5', '0.1.6']:
            with self.assertRaisesRegex(ValueError, 'older'):
                upgrade.select_previous(metadata, '0.1.5', version)

    def test_missing_or_conflicting_prior_release_fails(self):
        for metadata in [[], feed(release('0.1.5')), feed(release('0.1.4', signature='')),
                         feed(release('0.1.4'), release('0.1.4', download='https://example.invalid/other'))]:
            with self.subTest(metadata=metadata), self.assertRaises(ValueError):
                upgrade.select_previous(metadata, '0.1.5')

    def test_publication_requires_accepted_exact_version_hash_and_source(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / 'publication.json'
            baseline = {'storeAccepted': True, 'version': '0.1.5', 'sha256': 'a' * 64,
                        'sourceCommit': 'b' * 40, 'files': 3, 'download': release('0.1.5')['download']}
            path.write_text(json.dumps(baseline)); self.assertEqual(upgrade.publication_inputs(path), baseline)
            for change in [{'storeAccepted': False}, {'sourceCommit': ''}, {'files': True},
                           {'sha256': 'wrong'}, {'download': release('0.1.4')['download']}]:
                path.write_text(json.dumps({**baseline, **change}))
                with self.subTest(change=change), self.assertRaises(ValueError):
                    upgrade.publication_inputs(path)

    def test_another_app_change_is_not_hidden_by_target_change(self):
        before = {'enabled': {'vansor_relations': '0.1.4', 'files': '2.0'}, 'disabled': {'notes': '1.0'}}
        after = copy.deepcopy(before); after['enabled']['vansor_relations'] = '0.1.5'
        self.assertTrue(upgrade.same_other_apps(before, after))
        after['enabled']['files'] = '2.1'
        self.assertFalse(upgrade.same_other_apps(before, after))

    def test_empty_php_arrays_are_supported_but_missing_inventory_is_not(self):
        before = {'enabled': {'vansor_relations': '0.1.4'}, 'disabled': []}
        after = {'enabled': {'vansor_relations': '0.1.5'}, 'disabled': {}}
        self.assertTrue(upgrade.same_other_apps(before, after))
        with self.assertRaisesRegex(ValueError, 'incomplete'):
            upgrade.same_other_apps({}, {})


class UpgradeProtocolTests(unittest.TestCase):
    """Exercise sequencing and failure propagation around the real archive checks."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(); self.root = Path(self.temporary.name)
        self.archive = self.root / 'package.tar.gz'; write_archive(self.archive, '0.1.5')
        self.package = inspect_archive(self.archive, signed=True)
        self.publication = {'storeAccepted': True, 'version': '0.1.5', 'sourceCommit': 'b' * 40,
                            'download': release('0.1.5')['download'], 'sha256': self.package['sha256'], 'files': 3}
        self.events = []; self.fail_update = False; self.changed_record = False; self.wrong_file = False
        self.fail_restore = False
        self.report = {'checks': []}
        test = self

        class FakeFixture:
            """Model one disposable fixture without starting processes or networking."""
            def __init__(self, target, php, report):
                self.target, self.server, self.report = target, target / 'nextcloud', report
                self.password = 'fictional'; self.manifest = target / 'manifest.json'; self.version = '0.1.4'
                self.before = {'records': {str(i): {'name': f'Fictional {i}'} for i in range(5)},
                               'fileHash': 'before', 'settings': {'calendar': False}}
            def initialize(self, version, server_archive=None):
                self.target.mkdir(); self.manifest.write_text('{"workspaceId":"fictional"}')
            def occ(self, phase, *args):
                test.events.append(phase); self.report['phase'] = phase
                if phase == 'ordinary-store-app-update':
                    if test.fail_update: raise RuntimeError('fictional update failure')
                    self.version = '0.1.5'
                if args[0] == 'config:app:get': return self.version
                if args[0] == 'status': return json.dumps({'versionstring': '35.0.3', 'installed': True,
                                                          'maintenance': False, 'needsDbUpgrade': False})
                if args[0] == 'app:list': return json.dumps({'enabled': {'vansor_relations': self.version, 'files': '2'}, 'disabled': {}})
                return ''
            def snapshot(self, phase):
                if phase == 'mutate': return {'records': {'changed': True}, 'fileHash': 'changed'}
                state = copy.deepcopy(self.before)
                if phase == 'read' and self.version == '0.1.5' and test.changed_record:
                    state['records']['0']['name'] = 'unexpected change'
                return state
            def backup(self): test.events.append('backup')
            def restore(self):
                test.events.append('restore')
                if not test.fail_restore: self.version = '0.1.4'

        self.fixture_class = FakeFixture
        self.store = SimpleNamespace(STORE='https://apps.nextcloud.com', MAX_FEED_BYTES=100000,
             public_bytes=lambda url, limit: json.dumps(feed(release('0.1.4'))).encode()
             if url.endswith('apps.json') else self.archive.read_bytes())
        self.installer = SimpleNamespace(
            wait_for_catalogue=lambda args, report, server: self.events.append('catalogue'),
            installer_catalogue_evidence=lambda *args: {'selectedRelease': {'version': '0.1.5',
                'download': self.publication['download'], 'isNightly': False}},
            http_smoke=lambda *args: {'status': 'passed', 'bootstrapVersion': '0.1.5', 'initialWorkspaceRecords': args[4]})

    def tearDown(self): self.temporary.cleanup()

    def execute(self):
        """Mock only external processes/trust; retain package hash/metadata gate behavior."""
        with patch.object(upgrade, 'Fixture', self.fixture_class), \
             patch.object(upgrade, 'helper', side_effect=lambda name: self.store if name == 'publish-appstore.py' else self.installer), \
             patch.object(upgrade, 'verify_baseline', return_value={'version': '0.1.4'}), \
             patch.object(upgrade, 'installed_hashes', side_effect=lambda path: {} if self.wrong_file else self.package['files']):
            upgrade.run(self.publication, self.root / 'fixture', self.report,
                        report_path=self.root / 'report.json', baseline=release('0.1.4'), wait_minutes=0)

    def test_update_follows_backup_and_catalogue_then_restores_full_fixture(self):
        self.execute()
        self.assertEqual(self.report['status'], 'passed')
        self.assertTrue(self.report['coordinatedRestoreVerified'])
        self.assertEqual(self.report['nativeHttp']['initialWorkspaceRecords'], 5)
        self.assertLess(self.events.index('backup'), self.events.index('ordinary-store-app-update'))
        self.assertLess(self.events.index('catalogue'), self.events.index('ordinary-store-app-update'))
        self.assertGreater(self.events.index('restore'), self.events.index('verify-integrity-after-http'))

    def test_update_failure_does_not_attempt_a_second_mutation_or_claim_restore(self):
        self.fail_update = True
        with self.assertRaises(RuntimeError): self.execute()
        self.assertEqual(self.events.count('ordinary-store-app-update'), 1)
        self.assertNotIn('restore', self.events)
        self.assertNotIn('status', self.report)

    def test_wrong_store_selection_stops_before_updating(self):
        self.installer.installer_catalogue_evidence = lambda *args: {'selectedRelease': release('0.1.4')}
        with self.assertRaisesRegex(ValueError, 'catalogue'): self.execute()
        self.assertNotIn('ordinary-store-app-update', self.events)

    def test_changed_file_or_existing_record_fails_acceptance(self):
        self.wrong_file = True
        with self.assertRaisesRegex(ValueError, 'runtime differs'): self.execute()
        self.assertNotIn('restore', self.events)

    def test_changed_record_cannot_pass_a_matching_archive(self):
        self.changed_record = True
        with self.assertRaisesRegex(ValueError, 'fictional records'): self.execute()

    def test_incomplete_restore_cannot_be_reported_as_successful(self):
        self.fail_restore = True
        with self.assertRaisesRegex(ValueError, 'Coordinated restore'): self.execute()
        self.assertNotIn('coordinatedRestoreVerified', self.report)

    def test_untrusted_prior_package_is_never_copied_into_native_apps(self):
        archive = self.root / 'prior.tar.gz'; write_archive(archive, '0.1.4')
        fixture = SimpleNamespace(target=self.root, server=self.root / 'server', php='php', report={}, occ=Mock())
        with patch.object(upgrade.shutil, 'copytree') as copy_tree, \
             patch.object(upgrade, 'verify_prior_package', side_effect=RuntimeError('trust refusal')), \
             self.assertRaises(RuntimeError):
            upgrade.verify_baseline(fixture, release('0.1.4'), archive, self.root / 'prior-stage')
        copy_tree.assert_not_called()
        fixture.occ.assert_not_called()


if __name__ == '__main__':
    unittest.main()
