"""Test the one-dispatch GitHub workflow and release decisions without live writes."""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml

from test_artifact_equivalence import archive, native_files

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
SPEC = importlib.util.spec_from_file_location('prepare_store', SCRIPTS / 'prepare-store-release.py')
prepare = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(prepare)
COMMIT, TAG = 'a' * 40, 'v0.1.5'
SOURCE = {'commit': COMMIT, 'tag': TAG, 'version': '0.1.5'}
ENV = {'GITHUB_REPOSITORY': prepare.REPO, 'GITHUB_REF': 'refs/heads/main',
       'GITHUB_EVENT_NAME': 'workflow_dispatch', 'GITHUB_SHA': COMMIT,
       'SOURCE_COMMIT': COMMIT, 'RELEASE_TAG': TAG}


@patch.dict(os.environ, ENV)
class ReleasePreflightTests(unittest.TestCase):
    """A release is bound to the dispatched stable source and immutable tag."""

    def test_metadata_disagreement_stops_preflight(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'package.json').write_text('{"version":"0.1.5"}')
            (root / 'package-lock.json').write_text('{"version":"0.1.5","packages":{"":{"version":"0.1.5"}}}')
            info = root / 'nextcloud/vansor_relations/appinfo/info.xml'
            info.parent.mkdir(parents=True)
            info.write_text('<info><id>vansor_relations</id><version>0.1.5</version></info>')
            self.assertEqual(prepare.source_version(root), '0.1.5')
            info.write_text('<info><id>vansor_relations</id><version>0.1.4</version></info>')
            with self.assertRaisesRegex(ValueError, 'must agree'):
                prepare.source_version(root)

    def test_fork_branch_and_event_rejected_before_any_command(self):
        for key, value in [('GITHUB_REF', 'refs/heads/test'), ('GITHUB_EVENT_NAME', 'push'),
                           ('GITHUB_REPOSITORY', 'fork/other')]:
            with patch.dict(os.environ, {key: value}), patch.object(prepare, 'command') as cmd:
                with self.assertRaises(ValueError):
                    prepare.resolve()
                cmd.assert_not_called()

    def test_fresh_version_and_retry_existing(self):
        for latest, resume, ok in [('v0.1.4', False, True), (TAG, False, False),
                                   (TAG, True, True), ('v0.1.6', True, False)]:
            with patch.object(prepare, 'source_version', return_value='0.1.5'), \
                    patch.object(prepare, 'command', side_effect=[COMMIT, '', latest]):
                if ok:
                    self.assertEqual(prepare.resolve(resume=resume), SOURCE)
                else:
                    with self.assertRaisesRegex(ValueError, 'published or older'):
                        prepare.resolve(resume=resume)

    def test_dirty_or_wrong_checkout_stops(self):
        for responses in [['b' * 40], [COMMIT, ' M tracked']]:
            with patch.object(prepare, 'command', side_effect=responses), self.assertRaises(ValueError):
                prepare.resolve()

    def test_create_missing_tag_once(self):
        with patch.object(prepare, 'command', side_effect=[COMMIT, '', '', '', COMMIT, COMMIT, 'v0.1.4']) as cmd:
            self.assertFalse(prepare.create_tag(SOURCE))
            writes = [call.args for call in cmd.call_args_list if 'POST' in call.args]
            self.assertEqual(len(writes), 1)
            self.assertIn('ref=refs/tags/' + TAG, writes[0])
            self.assertIn('sha=' + COMMIT, writes[0])

    def test_existing_tag_and_draft_are_recovered(self):
        values = [COMMIT, 'existing', '', COMMIT, COMMIT, TAG + '\nv0.1.4']
        with patch.object(prepare, 'command', side_effect=values) as cmd:
            self.assertTrue(prepare.create_tag(SOURCE))
            self.assertFalse(any('POST' in call.args for call in cmd.call_args_list))

    def test_changed_main_local_or_remote_tag_stops(self):
        wrong = 'b' * 40
        for values in [[wrong], [COMMIT, 'existing', '', wrong, COMMIT],
                       [COMMIT, 'existing', '', COMMIT, wrong]]:
            with patch.object(prepare, 'command', side_effect=values) as cmd:
                with self.assertRaises(ValueError):
                    prepare.create_tag(SOURCE)
                self.assertFalse(any('POST' in call.args for call in cmd.call_args_list))


class NativeEvidenceTests(unittest.TestCase):
    """Use the same archive and report shapes as the native job."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.app = self.root / 'nextcloud/vansor_relations'
        self.package = self.root / 'nested/artifacts/vansor_relations-0.1.5-unsigned.tar.gz'
        self.package.parent.mkdir(parents=True)
        files = native_files()
        archive(self.package, files)
        for key, value in files.items():
            if not key.startswith('js/'):
                path = self.app / key
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(value)
        self.manifest = self.package.with_name(self.package.name + '.json')
        self.manifest.write_text(json.dumps({
            'archive': self.package.name, 'version': '0.1.5', 'sha256': prepare.sha256(self.package),
            'appId': 'vansor_relations', 'distributionStatus': 'unsigned-review-build'}))

    def test_only_generated_files_restored_from_nested_ci_archive(self):
        path = prepare.unsigned_archive(self.root, '0.1.5')
        prepare.restore_generated(path, '0.1.5', self.root)
        self.assertEqual((self.app / 'js/app.js').read_bytes(), native_files()['js/app.js'])

    def test_refuse_manifest_mismatch_and_extra_archive(self):
        self.package.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'manifest'):
            prepare.unsigned_archive(self.root, '0.1.5')
        (self.root / 'other-unsigned.tar.gz').write_bytes(b'extra')
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            prepare.unsigned_archive(self.root, '0.1.5')

    def test_source_never_overwritten_by_ci_files(self):
        path = self.app / 'lib/Application.php'
        path.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'checkout'):
            prepare.restore_generated(self.package, '0.1.5', self.root)
        self.assertEqual(path.read_bytes(), b'changed')

    def test_signed_receipt_must_identify_exact_version_commit_and_bytes(self):
        signed = self.root / 'vansor_relations-0.1.5-signed.tar.gz'
        archive(signed, native_files(), signed=True)
        receipt = signed.with_name(signed.name + '.json')
        receipt.write_text(json.dumps({'source': {'commit': COMMIT}, 'sha256': prepare.sha256(signed), 'files': 5}))
        self.assertTrue(prepare.signed_evidence(self.package, self.root, SOURCE)['allTestedRuntimeFilesUnchanged'])
        with self.assertRaisesRegex(ValueError, 'identity'):
            prepare.signed_evidence(self.package, self.root, {**SOURCE, 'commit': 'b' * 40})


class WorkflowTests(unittest.TestCase):
    """Protect the one-click action and dependency graph from silent regressions."""

    def setUp(self):
        self.workflow = yaml.load((ROOT / '.github/workflows/deploy-nextcloud.yml').read_text(), Loader=yaml.BaseLoader)
        self.jobs = self.workflow['jobs']

    def test_only_manual_and_native_success_required(self):
        self.assertEqual(self.workflow['on'], {'workflow_dispatch': {}})
        self.assertEqual(self.jobs['verify']['uses'], './.github/workflows/native-ci.yml')
        self.assertEqual(self.jobs['verify']['with']['ref'], '${{ needs.prepare.outputs.commit }}')
        self.assertEqual(self.jobs['release']['needs'], ['prepare', 'verify'])
        for name in ['verify-store-installation', 'verify-store-upgrade']:
            self.assertIn('release', self.jobs[name]['needs'])
        self.assertEqual(self.workflow['permissions']['contents'], 'read')
        for name, job in self.jobs.items():
            if job.get('permissions', {}).get('contents') == 'write':
                self.assertEqual(name, 'release')
            self.assertNotIn('continue-on-error', job)
            for step in job.get('steps', []):
                self.assertNotIn('continue-on-error', step)
                if 'uses' in step:
                    self.assertRegex(step['uses'], r'@[a-f0-9]{40}$')

    def test_missing_configuration_stops_before_matrix(self):
        self.assertEqual(self.jobs['prepare']['environment'], 'release')
        step = next(s for s in self.jobs['prepare']['steps'] if 'HAS_KEY' in s.get('env', {}))
        for secret in step['env']:
            env = {name: str(name != secret).lower() for name in step['env']}
            result = subprocess.run(['bash', '-ec', step['run']], capture_output=True, env=env, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertIn('::error::', result.stdout)
        subprocess.run(['bash', '-ec', step['run']], env={key: 'true' for key in step['env']}, check=True)

    def test_release_sequence_and_secret_separation(self):
        steps = self.jobs['release']['steps']
        commands = '\n'.join(s.get('run', '') for s in steps)
        sequence = ['--restore-ci', 'cmp ', 'capture-release-baseline.py', '--create-tag',
                    'sign-release.py', '--verify-signed', 'draft-release.py', 'publish-appstore.py']
        positions = [commands.index(name) for name in sequence]
        self.assertEqual(positions, sorted(positions))
        for step in steps:
            for name, command in [('APP_PRIVATE_KEY', 'sign-release.py'), ('APPSTORE_TOKEN', 'publish-appstore.py')]:
                if name in step.get('env', {}):
                    self.assertIn(command, step['run'])


if __name__ == '__main__':
    unittest.main()
