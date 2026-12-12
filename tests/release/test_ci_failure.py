"""Prove retained CI logs cannot hide failed commands behind a successful tee."""
from pathlib import Path
import importlib.util
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location('ci_native', ROOT / 'scripts/ci-native.py')
native = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(native)


class WorkflowFailureTests(unittest.TestCase):
    """Use GitHub's documented explicit-Bash invocation with a real failed pipe."""

    def test_workflows_select_the_pipefail_shell(self):
        # GitHub's implicit Linux shell is bash -e; only explicit shell: bash
        # supplies -o pipefail. All run steps must inherit that safer default.
        pattern = r'(?m)^defaults:\n  run:\n(?:    #[^\n]*\n)*    shell: bash\n'
        for path in sorted((ROOT / '.github/workflows').glob('*.yml')):
            with self.subTest(workflow=path.name):
                self.assertRegex(path.read_text(), pattern)
                overrides = re.findall(r'(?m)^ {6,}shell:\s*(.+)$', path.read_text())
                self.assertTrue(all(value == 'bash' for value in overrides), overrides)

    @unittest.skipUnless(shutil.which('bash'), 'Bash is required for pipeline acceptance')
    def test_tee_retains_failure_output_and_preserves_nonzero_exit(self):
        with tempfile.TemporaryDirectory(prefix='ci-pipefail-') as temporary:
            directory = Path(temporary)
            script = directory / 'failure.sh'
            script.write_text(
                '(printf "Deliberate fixture failure\\n"; exit 23) | tee evidence.log\n'
                'touch incorrectly-continued\n'
            )
            result = subprocess.run(
                ['bash', '--noprofile', '--norc', '-eo', 'pipefail', str(script)],
                cwd=directory, capture_output=True, text=True, timeout=10,
            )
            self.assertEqual(result.returncode, 23)
            self.assertEqual((directory / 'evidence.log').read_text(), 'Deliberate fixture failure\n')
            self.assertFalse((directory / 'incorrectly-continued').exists())

    def test_gitlab_keeps_failed_suite_evidence_without_losing_its_exit_status(self):
        with tempfile.TemporaryDirectory(prefix='ci-evidence-') as temporary:
            evidence = Path(temporary) / 'native.log'
            with self.assertRaises(subprocess.CalledProcessError) as failure:
                native.command(sys.executable, '-c',
                               'import sys; print("Fixture assertion failed", flush=True); sys.exit(23)',
                               evidence=evidence)
            self.assertEqual(failure.exception.returncode, 23)
            self.assertEqual(evidence.read_text(), 'Fixture assertion failed\n')


if __name__ == '__main__':
    unittest.main()
