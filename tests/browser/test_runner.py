"""Ensure incomplete Playwright evidence cannot pass native browser acceptance."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('ci_browser', Path(__file__).resolve().parents[2] / 'scripts/ci-browser.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


def result(name, status):
    """Model only the documented report fields consumed by the evidence filter."""
    return {'title': name, 'tests': [{'results': [{'status': status}]}]}


class BrowserEvidenceTests(unittest.TestCase):
    """Check actual status aggregation rather than synthesizing a browser success."""

    def test_exact_two_passes_produce_the_complete_gate_count(self):
        data = {'suites': [{'specs': [result(name, 'passed') for name in runner.SUITES]}]}
        counts, passed = runner.summarize_tests(data)
        self.assertEqual(counts, {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0})
        self.assertEqual(passed, runner.SUITES)

    def test_empty_skipped_failed_or_unknown_suites_do_not_pass(self):
        cases = [{}, {'specs': [result(name, 'skipped') for name in runner.SUITES]},
                 {'specs': [result(name, 'failed') for name in runner.SUITES]},
                 {'specs': [result('unrelated', 'passed'), result('unrelated', 'passed')]}]
        for data in cases:
            with self.subTest(data=data):
                counts, _ = runner.summarize_tests(data)
                self.assertNotEqual(counts, {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0})

    def test_runner_errors_override_apparently_passing_test_results(self):
        data = {'specs': [result(name, 'passed') for name in runner.SUITES], 'errors': [{'message': 'Private diagnostic'}]}
        counts, passed = runner.summarize_tests(data)
        self.assertGreater(counts['failed'], 0)
        self.assertNotIn('Private diagnostic', str((counts, passed)))

    def test_unexpected_retries_cannot_hide_a_first_failure(self):
        data = {'specs': [result(name, 'passed') for name in runner.SUITES]}
        data['specs'][0]['tests'][0]['results'].insert(0, {'status': 'failed'})
        counts, _ = runner.summarize_tests(data)
        self.assertEqual(counts['passed'], 1)
        self.assertEqual(counts['failed'], 1)

    def test_cleanup_false_cannot_leave_the_browser_job_green(self):
        report = {'status': 'passed', 'sourceDirty': False, 'browserExecuted': True, 'fixtureCreated': True,
                  'nativePersistenceVerified': True, 'cleanupVerified': False, 'passedSuites': runner.SUITES,
                  'tests': {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0}}
        self.assertEqual(runner.finalize_report(report)['status'], 'failed')

    def test_dirty_source_or_missing_execution_evidence_cannot_pass(self):
        complete = {'status': 'passed', 'sourceDirty': False, 'browserExecuted': True, 'fixtureCreated': True,
                    'nativePersistenceVerified': True, 'cleanupVerified': True, 'passedSuites': runner.SUITES,
                    'tests': {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0}}
        self.assertEqual(runner.finalize_report(dict(complete))['status'], 'passed')
        for key, value in [('sourceDirty', True), ('browserExecuted', False), ('fixtureCreated', False),
                           ('nativePersistenceVerified', False), ('passedSuites', []), ('tests', {})]:
            with self.subTest(key=key):
                self.assertEqual(runner.finalize_report(dict(complete, **{key: value}))['status'], 'failed')
