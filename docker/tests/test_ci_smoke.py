"""Protect real cron verification from scheduled-worker overlap and stale evidence."""

import contextlib
import importlib.util
import io
import subprocess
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


if __name__ == "__main__":
    unittest.main()
