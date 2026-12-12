"""Exercise protected configuration and exact-source guards without publishing."""

import contextlib
import importlib.util
import io
import json
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('release_pipeline_tested', ROOT / 'scripts/release-pipeline.py')
pipeline = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pipeline)
COMMIT = 'a' * 40


def environment():
    """Use fictional isolated CI inputs; no connector or stored secret is read."""
    return {'CI': 'true', 'CI_COMMIT_REF_PROTECTED': 'true',
            'CI_COMMIT_TAG': 'v0.1.5', 'CI_COMMIT_SHA': COMMIT, 'CI_PIPELINE_SOURCE': 'pipeline',
            'CI_API_V4_URL': 'https://gitlab.example.invalid/api/v4', 'CI_PROJECT_ID': '17',
            'CI_PROJECT_PATH': 'fixture/workspace', 'APPSTORE_TOKEN': 'fictional-store-token',
            'RELEASE_REPOSITORY_TOKEN': 'fictional-repository-token'}


class ConfigurationGuardTest(unittest.TestCase):
    """Ref protection is checked before any signing secret is accessed."""

    def test_unprotected_run_never_loads_signing_boundary(self):
        env = environment()
        env['CI_COMMIT_REF_PROTECTED'] = 'false'
        with patch.object(pipeline, 'load') as load, self.assertRaises(pipeline.PipelineError):
            pipeline.configuration(True, env)
        load.assert_not_called()

    def test_missing_required_inputs_name_the_missing_variable(self):
        for variable in ('RELEASE_REPOSITORY_TOKEN', 'APPSTORE_TOKEN'):
            env = environment()
            del env[variable]
            with self.subTest(variable=variable), patch.object(pipeline, 'load') as load, \
                    self.assertRaisesRegex(pipeline.PipelineError, variable):
                pipeline.configuration(True, env)
            load.assert_not_called()

    def test_key_check_uses_private_temporary_files_and_exports_no_secret(self):
        paths = []

        def verify(key, certificate):
            paths.extend((key, certificate))
            for path in paths:
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(key.read_text(), 'fictional-private-key\n')

        signer = SimpleNamespace(secret_value=lambda name: 'fictional-private-key' if 'KEY' in name else 'fictional-public-certificate',
                                 check_key_and_certificate=verify)
        with patch.object(pipeline, 'load', return_value=signer):
            report = pipeline.configuration(True, environment())
        self.assertEqual(report['status'], 'passed')
        self.assertTrue(all(not path.exists() for path in paths))
        self.assertNotIn('fictional-private-key', json.dumps(report))
        self.assertFalse(report['publicationAttempted'])

    def test_external_exception_body_is_not_written_or_printed(self):
        with tempfile.TemporaryDirectory() as temporary:
            report = Path(temporary) / 'report.json'
            output = io.StringIO()
            with patch.object(sys, 'argv', ['release-pipeline', 'configuration', '--report', str(report)]), \
                    patch.object(pipeline, 'configuration', side_effect=RuntimeError('secret-response-123')), \
                    contextlib.redirect_stdout(output), self.assertRaises(SystemExit) as raised:
                pipeline.main()
            self.assertEqual(raised.exception.code, 1)
            self.assertNotIn('secret-response-123', report.read_text() + output.getvalue())
            self.assertEqual(json.loads(report.read_text())['status'], 'failed')


class SourceGuardTest(unittest.TestCase):
    """The checkout, selected tag and remotely protected source must agree."""

    def setUp(self):
        """Separate the local source boundary from the read-only provider."""
        self.preflight = SimpleNamespace(preflight=Mock(return_value={'commit': COMMIT, 'version': '0.1.5'}))
        self.provider = SimpleNamespace(project_api=Mock(return_value='https://gitlab.example.invalid/api/v4/projects/17'),
                                        public_json=Mock(return_value={'visibility': 'public', 'path_with_namespace': 'fixture/workspace'}),
                                        verify_tag=Mock())

    def execute(self, env, expected=COMMIT, tag='v0.1.5'):
        """Run the actual source guard against declared provider fixtures."""
        with patch.object(pipeline, 'load', side_effect=lambda name: self.preflight if name == 'release-preflight' else self.provider):
            return pipeline.source(tag, expected, env)

    def test_matching_source_requires_remote_protected_tag_verification(self):
        report = self.execute(environment())
        self.assertTrue(report['protectedPublicTagVerified'])
        self.provider.verify_tag.assert_called_once_with('https://gitlab.example.invalid/api/v4/projects/17', 'v0.1.5', COMMIT)

    def test_mismatched_sha_stops_before_provider_access(self):
        env = environment()
        env['CI_COMMIT_SHA'] = 'b' * 40
        with self.assertRaisesRegex(pipeline.PipelineError, 'source do not match'):
            self.execute(env)
        self.provider.public_json.assert_not_called()

    def test_wrong_prepared_commit_cannot_release_another_tag(self):
        with self.assertRaisesRegex(pipeline.PipelineError, 'Prepared commit'):
            self.execute(environment(), expected='b' * 40)
        self.provider.verify_tag.assert_not_called()

    def test_automatic_push_and_private_provider_are_rejected(self):
        env = environment()
        env['CI_PIPELINE_SOURCE'] = 'push'
        with self.assertRaises(pipeline.PipelineError):
            self.execute(env)
        self.provider.public_json.return_value['visibility'] = 'private'
        with self.assertRaisesRegex(pipeline.PipelineError, 'public GitLab'):
            self.execute(environment())


if __name__ == '__main__':
    unittest.main()
