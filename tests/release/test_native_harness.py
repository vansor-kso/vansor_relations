"""Prove native assertion failures cannot be hidden by a host exception handler."""
from pathlib import Path
import json
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class NativeHarnessTests(unittest.TestCase):
    """Use a real PHP process and a fictional exception; no server or data needed."""

    @unittest.skipUnless(shutil.which('php'), 'PHP is required for native harness acceptance')
    def test_uncaught_failure_overrides_a_successful_host_exception_handler(self):
        bootstrap = ROOT / 'nextcloud/vansor_relations/tests/bootstrap.php'
        code = ('set_exception_handler(static function () { exit(0); }); '
                f'require {json.dumps(str(bootstrap))}; '
                'throw new RuntimeException("Deliberate fictional fixture failure");')
        # Use a script file, matching the native suites. PHP -r has different
        # uncaught-exception handling for errors raised in its top-level code.
        with tempfile.TemporaryDirectory(prefix='native-harness-') as temporary:
            script = Path(temporary) / 'failure.php'
            script.write_text('<?php\n' + code + '\n')
            result = subprocess.run(['php', str(script)], capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 1)
        self.assertIn('Deliberate fictional fixture failure', result.stderr)
        self.assertEqual(result.stdout, '')


if __name__ == '__main__':
    unittest.main()
