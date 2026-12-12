"""Exercise real disposable state cleanup with Docker CLI/HTTP responses simulated."""

import contextlib
import html
import importlib.util
import io
import json
import shutil
import subprocess
import tempfile
import unittest
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


class Response(io.BytesIO):
    """Represent an HTTP response from the simulated Docker review server."""

    def __init__(self, value, url, status=200):
        super().__init__(value if isinstance(value, bytes) else value.encode())
        self.url, self.status = url, status


class DisposableCleanupTests(unittest.TestCase):
    """Keep initialization, credentials, snapshots and removal on the real filesystem."""

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        scripts = self.root / 'scripts'; scripts.mkdir()
        # Importing a temporary copy gives the real helpers private default paths
        # without replacing initialize(), load_config(), check() or shutil.rmtree().
        for name in ['ci-docker-smoke.py', 'docker-review.py']:
            shutil.copyfile(ROOT / 'scripts' / name, scripts / name)
        spec = importlib.util.spec_from_file_location('temporary_ci_cleanup', scripts / 'ci-docker-smoke.py')
        self.smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(self.smoke)
        self.smoke.ROOT = ROOT  # Read the actual checkout identity; never fake a Git result.
        self.state = self.smoke.review.STATE
        self.reports = self.root / 'reports'
        self.volumes = self.root / 'docker-owned-volumes'
        self.foreign = self.root / 'unrelated-volume'; self.foreign.mkdir()
        (self.foreign / 'keep.txt').write_text('unrelated state must survive')
        self.actions = []; self.running = False; self.cron_running = False
        self.existing_resource = None; self.up_failure = False; self.cleanup_failure = False; self.config_failure = False
        self.replace_state_before_cleanup = False
        self.fixture_secrets = []
        self.real_run = subprocess.run

    def run_docker(self, command, **kwargs):
        """Model only the Docker process boundary with real backing fixture directories."""
        if command[0] != 'docker':
            return self.real_run(command, **kwargs)
        if command[1] == 'ps':
            output = 'existing-container\n' if self.existing_resource == 'container' else ''
            return subprocess.CompletedProcess(command, 0, output, '')
        if command[1] == 'volume':
            output = 'existing-volume\n' if self.existing_resource == 'volume' else ''
            return subprocess.CompletedProcess(command, 0, output, '')
        if command[1] == 'inspect':
            return subprocess.CompletedProcess(command, 0, '{"Status":"exited"}', '')
        self.assertEqual(command[:2], ['docker', 'compose'])
        arguments = tuple(command[command.index('-f') + 2:])
        self.actions.append(arguments)
        action, output, code = arguments[0], '', 0
        if action == 'up':
            self.fixture_secrets = [(self.state / 'secrets' / name).read_text().strip()
                                    for name in ['admin_password', 'database_password']]
            self.volumes.mkdir(exist_ok=True)
            for name in ['database', 'files']:
                (self.volumes / name).mkdir(exist_ok=True)
            records = self.volumes / 'database/records.json'
            if not records.exists(): records.write_text('[]')
            self.running = self.cron_running = True
            if self.up_failure:
                # The ordinary Compose boundary emits this generic failure;
                # diagnostics contain a credential to exercise real redaction.
                code = 17
        elif action == 'down':
            if '--volumes' in arguments and self.cleanup_failure:
                code = 29
            else:
                self.running = self.cron_running = False
                if '--volumes' in arguments:
                    if self.volumes.exists(): shutil.rmtree(self.volumes)
                    if self.replace_state_before_cleanup:
                        self.state.rename(self.root / 'retained-private-state')
                        self.state.symlink_to(self.foreign, target_is_directory=True)
        elif action == 'exec' and 'status' in arguments:
            output = json.dumps({'versionstring': '35.0.3', 'installed': True,
                                 'maintenance': False, 'needsDbUpgrade': False})
        elif action == 'exec' and 'lastcron' in arguments:
            output = str(int(datetime.now(timezone.utc).timestamp()))
        elif action == 'stop': self.cron_running = False
        elif action == 'start': self.cron_running = True
        elif action == 'run': self.assertFalse(self.cron_running)
        elif action == 'ps':
            output = 'a' * 64 if '--quiet' in arguments else 'database\nnextcloud\n' + ('cron\n' if self.cron_running else '')
        elif action == 'logs':
            output = 'synthetic Docker startup details ' + (self.state / 'secrets/admin_password').read_text()
        else:
            self.assertEqual(action, 'config')
            if self.config_failure: code = 13
        return subprocess.CompletedProcess(command, code, output, '')

    def open(self, request, timeout=0):
        """Supply the Docker server's HTTP boundary; preserve real client/check logic."""
        url = request if isinstance(request, str) else request.full_url
        method = 'GET' if isinstance(request, str) else request.get_method()
        path = urllib.parse.urlsplit(url).path
        self.assertTrue(self.running, 'HTTP requires the simulated stack to be running')
        if path == '/index.php/login':
            if method == 'POST':
                form = urllib.parse.parse_qs(request.data.decode())
                self.assertEqual(form['password'][0], (self.state / 'secrets/admin_password').read_text().strip())
                url = url.replace('/login', '/apps/files/')
            return Response('<html data-requesttoken="fictional-csrf-token">', url)
        if path == '/index.php/apps/vansor_relations/':
            return Response('<div data-vansor-config="' + html.escape('{"mode":"nextcloud"}', quote=True) + '">', url)
        if path.endswith('/bootstrap'):
            return Response(json.dumps({'mode': 'nextcloud', 'workspace': {'id': 'fictional'}}), url)
        if path.endswith('/records'):
            return Response(json.dumps({'total': len(json.loads((self.volumes / 'database/records.json').read_text()))}), url)
        if path.endswith('/sample-data'):
            self.assertEqual(method, 'POST')
            (self.volumes / 'database/records.json').write_text(json.dumps(['fictional-1', 'fictional-2']))
            return Response('{"created":2}', url)
        if path.endswith('/ci-persistence-fixture.txt'):
            file = self.volumes / 'files/ci-persistence-fixture.txt'
            if method == 'PUT':
                file.write_bytes(request.data); return Response(b'', url, 201)
            return Response(file.read_bytes(), url)
        self.fail(f'Unexpected Docker fixture HTTP request: {path}')

    def execute(self, cleanup=True):
        """Run the complete smoke lifecycle with only external Docker operations replaced."""
        with patch.object(self.smoke.shutil, 'which', return_value='/fixture/docker'), \
             patch.object(self.smoke.subprocess, 'run', side_effect=self.run_docker), \
             patch.object(self.smoke.review.urllib.request, 'build_opener', return_value=self), \
             contextlib.redirect_stdout(io.StringIO()):
            self.smoke.run(self.reports, cleanup_volumes=cleanup)

    def report(self):
        """Read the actual public report produced by the cleanup finally block."""
        return json.loads((self.reports / 'smoke.json').read_text())

    def assert_foreign_untouched(self):
        """Require every cleanup path to leave resources outside the owned fixture intact."""
        self.assertEqual((self.foreign / 'keep.txt').read_text(), 'unrelated state must survive')

    def test_existing_state_is_rejected_without_changing_credentials(self):
        self.smoke.review.initialize(8080)
        before = {p.relative_to(self.state): p.read_bytes() for p in self.state.rglob('*') if p.is_file()}
        with self.assertRaisesRegex(ValueError, 'fresh checkout'):
            self.execute()
        self.assertEqual(before, {p.relative_to(self.state): p.read_bytes() for p in self.state.rglob('*') if p.is_file()})
        self.assertEqual(self.actions, []); self.assertFalse(self.reports.exists())
        self.assert_foreign_untouched()

    def test_existing_container_or_volume_is_rejected_before_private_state_creation(self):
        for resource in ['container', 'volume']:
            with self.subTest(resource=resource):
                self.existing_resource = resource
                with self.assertRaisesRegex(ValueError, 'existing Docker review'):
                    self.execute()
                self.assertEqual(self.actions, []); self.assertFalse(self.state.exists())
                self.assertFalse(self.reports.exists()); self.assert_foreign_untouched()

    def test_success_removes_owned_volumes_and_credentials_and_retains_reports(self):
        self.execute()
        report = self.report()
        self.assertEqual(report['status'], 'passed')
        self.assertTrue(report['containersStopped'] and report['fixtureVolumesRemoved'] and report['fixtureCredentialsRemoved'])
        self.assertFalse(self.state.exists()); self.assertFalse(self.volumes.exists())
        self.assertTrue((self.reports / 'before-recreate.json').is_file())
        self.assertTrue((self.reports / 'after-recreate.json').is_file())
        self.assertEqual([a for a in self.actions if a[0] == 'down'],
                         [('down', '--remove-orphans'), ('down', '--remove-orphans', '--volumes')])
        self.assert_foreign_untouched()

    def test_ordinary_startup_failure_still_removes_owned_state_and_keeps_redacted_evidence(self):
        self.up_failure = True
        with self.assertRaisesRegex(RuntimeError, 'exit 17'):
            self.execute()
        report = self.report()
        self.assertEqual(report['status'], 'failed')
        self.assertTrue(report['fixtureVolumesRemoved'] and report['fixtureCredentialsRemoved'])
        self.assertFalse(self.state.exists()); self.assertFalse(self.volumes.exists())
        details = (self.reports / 'failure-diagnostics.json').read_text()
        self.assertIn('synthetic Docker startup details', details); self.assertIn('[redacted]', details)
        for secret in self.fixture_secrets:
            self.assertNotIn(secret, details)
        self.assert_foreign_untouched()

    def test_setup_failure_cleans_new_credentials_without_requesting_or_removing_containers(self):
        self.config_failure = True
        with self.assertRaisesRegex(RuntimeError, 'exit 13'):
            self.execute()
        self.assertEqual(self.report()['status'], 'failed')
        self.assertTrue(self.report()['fixtureCredentialsRemoved'])
        self.assertFalse(self.state.exists()); self.assertFalse(self.volumes.exists())
        self.assertEqual(self.actions, [('config', '--quiet')])
        self.assertIn('before Docker resources', self.report()['failureDiagnostics']['reason'])
        self.assert_foreign_untouched()

    def test_failed_volume_cleanup_keeps_credentials_and_cannot_report_success(self):
        self.cleanup_failure = True
        with self.assertRaisesRegex(RuntimeError, 'exit 29'):
            self.execute()
        report = self.report()
        self.assertEqual(report['status'], 'failed')
        self.assertFalse(report['fixtureVolumesRemoved'] or report['fixtureCredentialsRemoved'])
        self.assertTrue(report['cleanupFailure']['stateRetained'])
        self.assertTrue((self.state / 'credentials.json').is_file()); self.assertTrue(self.volumes.exists())
        self.assert_foreign_untouched()

    def test_cleanup_failure_does_not_replace_the_original_verification_failure(self):
        self.up_failure = self.cleanup_failure = True
        with self.assertRaisesRegex(RuntimeError, 'exit 17'):
            self.execute()
        self.assertEqual(self.report()['status'], 'failed')
        self.assertEqual(self.report()['cleanupFailure']['phase'], 'stop-disposable-containers')
        self.assertTrue((self.state / 'secrets/admin_password').is_file())
        self.assert_foreign_untouched()

    def test_real_filesystem_cleanup_error_cannot_leave_a_passed_report_or_follow_a_symlink(self):
        self.replace_state_before_cleanup = True
        with self.assertRaises(OSError):
            self.execute()
        report = self.report()
        self.assertEqual(report['status'], 'failed')
        self.assertTrue(report['containersStopped'] and report['fixtureVolumesRemoved'])
        self.assertFalse(report['fixtureCredentialsRemoved'])
        self.assertEqual(report['cleanupFailure']['phase'], 'remove-disposable-credentials')
        self.assertTrue(report['cleanupFailure']['stateRetained'])
        self.assertTrue((self.root / 'retained-private-state/credentials.json').is_file())
        self.assert_foreign_untouched()

    def test_default_preserves_fixture_volumes_and_private_state(self):
        self.execute(cleanup=False)
        report = self.report()
        self.assertEqual(report['status'], 'passed'); self.assertTrue(report['containersStopped'])
        self.assertFalse(report['fixtureVolumesRemoved'] or report['fixtureCredentialsRemoved'])
        self.assertTrue((self.state / 'credentials.json').is_file()); self.assertTrue(self.volumes.exists())
        self.assertFalse(any('--volumes' in arguments for arguments in self.actions))
        self.assert_foreign_untouched()


if __name__ == '__main__':
    unittest.main()
