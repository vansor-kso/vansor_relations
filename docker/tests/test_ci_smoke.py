"""Protect real cron verification from scheduled-worker overlap and stale evidence."""

import contextlib
import importlib.util
import io
import json
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/ci-docker-smoke.py"
SPEC = importlib.util.spec_from_file_location("ci_docker_smoke", SCRIPT)
smoke = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(smoke)


class CronSmokeTest(unittest.TestCase):
    """Model a scheduled daemon sharing the installation with the explicit run."""

    def setUp(self):
        """Use a fresh running scheduler and a timestamp inside the explicit run."""
        self.running = True
        self.restart_succeeds = True
        self.run_error = None
        self.restart_error = None
        self.last_cron = "1700000002"
        self.actions = []

    def compose(self, *arguments, capture=False):
        """Reject overlapping workers while simulating Compose service lifecycle."""
        action = arguments[0]
        self.actions.append(action)
        output = ""
        if action == "stop":
            self.assertEqual(arguments[1:], ("cron",))
            self.running = False
        elif action == "run":
            self.assertFalse(self.running, "The scheduled daemon could overlap the explicit run.")
            self.assertIn("--no-deps", arguments, "A one-off must not restart its scheduled service.")
            self.assertIn("--rm", arguments)
            self.assertEqual(arguments[arguments.index("--user") + 1], "www-data")
            self.assertEqual(arguments[arguments.index("--entrypoint"):],
                             ("--entrypoint", "php", "cron", "-f", "/var/www/html/cron.php"))
            if self.run_error is not None:
                raise self.run_error
        elif action == "exec":
            self.assertEqual(arguments[-3:], ("config:app:get", "core", "lastcron"))
            output = self.last_cron + "\n"
        elif action == "start":
            self.assertEqual(arguments[1:], ("cron",))
            if self.restart_error is not None:
                raise self.restart_error
            self.running = self.restart_succeeds
        elif action == "ps":
            output = "database\nnextcloud\n" + ("cron\n" if self.running else "")
        else:
            self.fail(f"Unexpected Compose action: {action}")
        return subprocess.CompletedProcess(arguments, 0, output, "")

    def verify(self):
        """Run the actual helper against the simulated daemon and host clock."""
        with patch.object(smoke.review, "compose", side_effect=self.compose), \
                patch.object(smoke, "datetime") as clock, \
                contextlib.redirect_stdout(io.StringIO()):
            clock.now.side_effect = [datetime.fromtimestamp(value, timezone.utc)
                                    for value in (1700000001, 1700000003)]
            return smoke.verify_cron()

    def test_explicit_run_is_isolated_and_scheduler_resumes(self):
        """A manual worker must run only while its scheduled counterpart is stopped."""
        self.assertEqual(self.verify(), 1700000002)
        self.assertTrue(self.running)
        self.assertEqual(self.actions, ["stop", "run", "exec", "start", "ps"])

    def test_cron_failure_propagates_after_scheduler_is_restored(self):
        """Restoring service must not convert a failed cron invocation into success."""
        self.run_error = RuntimeError("Synthetic cron failure")
        with self.assertRaisesRegex(RuntimeError, "Synthetic cron failure"):
            self.verify()
        self.assertTrue(self.running)
        self.assertEqual(self.actions, ["stop", "run", "start", "ps"])

    def test_stale_invalid_and_future_timestamps_are_rejected(self):
        """A stored marker outside this invocation is not evidence that it ran."""
        for timestamp in ("", "not-a-number", "0", "1700000000", "1700000004"):
            with self.subTest(timestamp=timestamp):
                self.last_cron = timestamp
                with self.assertRaisesRegex(RuntimeError, "did not record this explicit cron execution"):
                    self.verify()
                self.assertTrue(self.running)

    def test_scheduler_must_actually_be_running_after_restart(self):
        """A successful start command alone does not establish restored scheduling."""
        self.restart_succeeds = False
        with self.assertRaisesRegex(RuntimeError, "scheduled cron service did not resume"):
            self.verify()

    def test_cron_and_restart_errors_are_both_retained(self):
        """An additional recovery failure must not hide the original cron exception."""
        self.run_error = RuntimeError("Synthetic cron failure")
        self.restart_error = RuntimeError("Synthetic restart failure")
        with self.assertRaises(RuntimeError) as raised:
            self.verify()
        self.assertIn("Synthetic cron failure", str(raised.exception))
        self.assertIn("Synthetic restart failure", str(raised.exception))


class FailureDiagnosticsTest(unittest.TestCase):
    """Preserve useful startup evidence without leaking fixture credentials."""

    def test_startup_and_health_are_redacted_before_writing(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            secrets = root / 'state/secrets'
            secrets.mkdir(parents=True)
            (secrets / 'admin_password').write_text('private-admin-fixture')
            (secrets / 'database_password').write_text('private-database-fixture')
            calls = []

            def compose(*arguments, capture=False, timeout=None):
                calls.append(arguments)
                self.assertEqual(timeout, smoke.DIAGNOSTIC_TIMEOUT)
                output = 'a' * 64 if '--quiet' in arguments else 'startup exception private-admin-fixture\npassword=private-database-fixture'
                return subprocess.CompletedProcess(arguments, 0, output, '')

            health = subprocess.CompletedProcess([], 0, 'unhealthy private-database-fixture', '')
            with patch.object(smoke.review, 'STATE', secrets.parent), \
                    patch.object(smoke.review, 'compose', side_effect=compose), \
                    patch.object(smoke.subprocess, 'run', return_value=health) as inspect:
                result = smoke.preserve_failure_diagnostics(root)
            data = (root / result['file']).read_text()
            self.assertNotIn('private-admin-fixture', data)
            self.assertNotIn('private-database-fixture', data)
            self.assertIn('startup exception', data)
            self.assertIn('unhealthy', data)
            command = inspect.call_args.args[0]
            self.assertEqual(command[:3], ['docker', 'inspect', '--format'])
            self.assertIn('{{json .State.Health}}', command[3])
            self.assertIn('{{.RestartCount}}', command[3])
            self.assertNotIn('.Config', command[3])
            self.assertTrue(result['redacted'])
            self.assertFalse(result['fullContainerInspectExported'])
            self.assertIn(('logs', '--no-color', '--tail', '150', 'nextcloud'), calls)
            self.assertIn(('logs', '--no-color', '--tail', '40', 'database'), calls)

    def test_diagnostics_timeout_does_not_leak_private_output(self):
        """Never propagate Docker's partial output if a diagnostic command hangs."""
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            timeout = subprocess.TimeoutExpired(['docker'], 15, output='private timeout output')
            with patch.object(smoke.review, 'compose', side_effect=timeout):
                smoke.preserve_failure_diagnostics(root)
            data = json.loads((root / 'failure-diagnostics.json').read_text())
            self.assertNotIn('private timeout output', str(data))
            self.assertIn('unavailable', data['startup'])
            self.assertIn('unavailable', data['health'])

    def test_unavailable_redaction_secrets_withholds_logs(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            result = subprocess.CompletedProcess([], 0, 'unredactable private contents', '')
            with patch.object(smoke.review, 'STATE', root / 'missing'), \
                    patch.object(smoke.review, 'compose', return_value=result):
                smoke.preserve_failure_diagnostics(root)
            data = json.loads((root / 'failure-diagnostics.json').read_text())
            self.assertNotIn('unredactable private contents', str(data))
            self.assertIn('withheld', data['startup'])


if __name__ == "__main__":
    unittest.main()
