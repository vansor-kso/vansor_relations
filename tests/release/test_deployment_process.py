"""Exercise real bounded host processes without Docker or production access."""

import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from deployment.config import DeploymentError
from deployment.process import Runner


class ProcessBoundaryTest(unittest.TestCase):
    """Failures must remain bounded and must not echo command output."""

    def run_python(self, source, **options):
        """Execute a short real child, never a shell or a host mutation."""
        return Runner().run([sys.executable, '-c', source], **options)

    def test_bounded_success_and_json(self):
        """Normal data survives simultaneous harmless diagnostic output."""
        self.assertEqual(self.run_python('import sys; print("ready"); print("private", file=sys.stderr)'), 'ready')
        self.assertEqual(Runner().json([sys.executable, '-c', 'print("{\\"ok\\": true}")']), {'ok': True})

    def test_stdout_and_stderr_are_capped_before_long_running_child_finishes(self):
        """Neither pipe can grow indefinitely while the process is still alive."""
        for descriptor in (1, 2):
            with self.subTest(descriptor=descriptor):
                started = time.monotonic()
                with self.assertRaisesRegex(DeploymentError, 'exceeded its limit'):
                    self.run_python(f'import os,time; os.write({descriptor}, b"private-token"*1000); time.sleep(20)',
                                    limit=128, timeout=5)
                self.assertLess(time.monotonic() - started, 4)

    def test_timeout_remains_uncertain_and_does_not_expose_stdout(self):
        """A timeout must direct an operator to reconciliation, not imply rollback."""
        with self.assertRaisesRegex(DeploymentError, 'reconcile') as raised:
            self.run_python('import time; print("private-password", flush=True); time.sleep(20)', timeout=0.1)
        self.assertNotIn('private-password', str(raised.exception))

    def test_error_and_invalid_output_are_redacted(self):
        """Actual failing children cannot reflect private host output into logs."""
        for program in ('import sys; print("private-token"); sys.exit(7)',
                        'import os; os.write(1, bytes([255]))'):
            with self.subTest(program=program), self.assertRaises(DeploymentError) as raised:
                self.run_python(program)
            self.assertNotIn('private-token', str(raised.exception))

    def test_invalid_json_does_not_echo_response(self):
        """Malformed host data produces a useful generic category."""
        with self.assertRaisesRegex(DeploymentError, 'invalid JSON') as raised:
            Runner().json([sys.executable, '-c', 'print("private-invalid-body")'])
        self.assertNotIn('private-invalid-body', str(raised.exception))


if __name__ == '__main__':
    unittest.main()
