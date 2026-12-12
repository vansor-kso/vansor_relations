"""Verify source-gate failures using actual subprocess exits and persisted receipts."""

import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('ci_source_tested', ROOT / 'scripts/ci-source.py')
source = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(source)


class SourceExecutionTest(unittest.TestCase):
    """Partial execution must never become a passing release receipt."""

    def test_actual_nonzero_exit_and_log_are_preserved(self):
        """The wrapper records the child's status rather than only its own exit."""
        with tempfile.TemporaryDirectory() as temporary:
            reports = Path(temporary)
            row = source.execute('fixture', [sys.executable, '-c', 'print("fixture failed"); raise SystemExit(7)'], reports)
            self.assertEqual((row['status'], row['exitCode']), ('failed', 7))
            self.assertIn('fixture failed', (reports / row['log']).read_text())

    def test_timeout_is_an_explicit_failed_check(self):
        """An interrupted command remains visible in the check list."""
        with tempfile.TemporaryDirectory() as temporary, \
                patch.object(source.subprocess, 'run', side_effect=subprocess.TimeoutExpired(['fixture'], 1800)):
            row = source.execute('timeout', ['fixture'], Path(temporary))
        self.assertEqual(row['exitCode'], 124)
        self.assertTrue(row['timedOut'])
        self.assertEqual(row['status'], 'failed')

    def test_failure_stops_following_commands_and_persists_partial_report(self):
        """A later successful command cannot erase the failed gate."""
        checks = [('first', [sys.executable, '-c', 'raise SystemExit(9)']),
                  ('must-not-run', [sys.executable, '-c', 'raise RuntimeError("unexpected")'])]
        with tempfile.TemporaryDirectory() as temporary, patch.object(source, 'commands', return_value=checks), \
                contextlib.redirect_stdout(io.StringIO()):
            report = source.run(Path(temporary))
            saved = json.loads((Path(temporary) / 'source.json').read_text())
        self.assertEqual(saved, report)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual([row['check'] for row in report['checks']], ['first'])
        self.assertNotIn('unsignedArchive', report)


if __name__ == '__main__':
    unittest.main()
