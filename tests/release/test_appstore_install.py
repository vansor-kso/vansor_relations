"""Check Store readiness against Nextcloud's selected release, without a network."""

from __future__ import annotations

import argparse
import importlib.util
import io
import json
import subprocess
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("check_appstore_install", ROOT / "scripts/check-appstore-install.py")
checker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(checker)


def native_selection(version="0.1.3"):
    """Describe a fictional release already selected by the native AppFetcher."""
    return {
        "url": checker.STORE_FEED, "source": "nextcloud-app-fetcher", "allowUnstable": False,
        "defaultAppStore": True, "serverVersion": "35.0.3.2", "releaseChannel": "stable",
        "phpVersion": "8.4.28", "appPresent": True,
        "selectedRelease": {
            "version": version, "isNightly": False,
            "download": checker.published_archive_url(version),
            "rawPlatformVersionSpec": ">=35.0.0 <36.0.0", "rawPhpVersionSpec": ">=8.3 <8.6",
        },
    }


class FeedEvidenceTests(unittest.TestCase):
    """Optional raw-feed diagnostics have strict size/time bounds and no private output."""

    def test_body_read_is_capped_and_only_public_app_fields_are_retained(self):
        """The worker reads a bounded body and emits only the requested public release."""
        release = native_selection()["selectedRelease"]
        response = MagicMock()
        response.__enter__.return_value = response
        response.headers = {"ETag": "fictional-feed-version"}
        response.read.return_value = json.dumps([
            {"id": checker.APP_ID, "releases": [{**release, "unrelated": "fictional-private-value"}]},
        ]).encode()
        with patch.object(checker.urllib.request, "urlopen", return_value=response):
            observed = checker._read_feed_evidence("0.1.3", timeout=17)
        response.read.assert_called_once_with(checker.MAX_FEED_BYTES + 1)
        self.assertEqual(observed["expectedReleases"][0]["version"], "0.1.3")
        self.assertEqual(observed["headers"]["ETag"], "fictional-feed-version")
        self.assertNotIn("fictional-private", json.dumps(observed))

    def test_oversized_body_is_rejected_before_json_parsing(self):
        """The worker cannot parse an unbounded catalogue into memory."""
        response = MagicMock()
        response.__enter__.return_value = response
        response.headers = {}
        response.read.return_value = b"x" * 9
        with patch.object(checker, "MAX_FEED_BYTES", 8), \
                patch.object(checker.urllib.request, "urlopen", return_value=response), \
                patch.object(checker.json, "loads") as parse:
            observed = checker._read_feed_evidence("0.1.3", timeout=17)
        response.read.assert_called_once_with(9)
        parse.assert_not_called()
        self.assertEqual(observed, {"url": checker.STORE_FEED, "errorType": "ResponseTooLarge"})

    def test_total_deadline_terminates_a_blocked_worker(self):
        """A blocked child is stopped promptly, without a network request or thread shutdown wait."""
        start = time.monotonic()
        with patch.object(checker, "FEED_WORKER", "import time; time.sleep(10)"):
            observed = checker.feed_evidence("0.1.3", timeout=0.1)
        self.assertLess(time.monotonic() - start, 5)
        self.assertEqual(observed, {"url": checker.STORE_FEED, "errorType": "TimeoutExpired"})

    def test_worker_loads_only_the_reader_and_returns_its_evidence(self):
        """Exercise the real child invocation against a disposable reader without HTTP."""
        with tempfile.TemporaryDirectory(prefix="appstore-feed-worker-") as temporary:
            module = Path(temporary) / "reader.py"
            module.write_text('def _read_feed_evidence(version, timeout):\n'
                              '    """Return a fictional observation without network access."""\n'
                              '    return {"version": version, "timeout": timeout}\n')
            with patch.object(checker, "__file__", str(module)):
                observed = checker.feed_evidence("0.1.3", timeout=5)
        self.assertEqual(observed, {"version": "0.1.3", "timeout": 5.0})

    def test_worker_failure_does_not_expose_stdout_stderr_or_command(self):
        """Failed diagnostics return a safe error type rather than subprocess details."""
        error = subprocess.CalledProcessError(1, ["fictional-private-command"],
                                             output="fictional-private-output", stderr="fictional-private-error")
        with patch.object(checker.subprocess, "run", side_effect=error):
            observed = checker.feed_evidence("0.1.3", timeout=17)
        self.assertEqual(observed, {"url": checker.STORE_FEED, "errorType": "CalledProcessError"})


class FakeClock:
    """Advance bounded wait tests immediately instead of sleeping."""

    def __init__(self):
        """Start at zero with no elapsed polling intervals."""
        self.now = 0
        self.sleeps = []

    def monotonic(self):
        """Return deterministic elapsed time."""
        return self.now

    def sleep(self, seconds):
        """Record the ordinary polling interval and advance time."""
        self.sleeps.append(seconds)
        self.now += seconds


class CatalogueWaitTests(unittest.TestCase):
    """Raw feed visibility cannot substitute for the installer's cached selection."""

    def setUp(self):
        """Isolate report writes and replace wall-clock waits for every test."""
        self.temporary = tempfile.TemporaryDirectory(prefix="appstore-wait-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.args = argparse.Namespace(wait_for_catalogue_minutes=30, app_version="0.1.3",
                                       nextcloud_version="35.0.3", php="php", report=self.root / "report.json")
        self.clock = FakeClock()
        self.enterContext(patch.object(checker.time, "monotonic", self.clock.monotonic))
        self.enterContext(patch.object(checker.time, "sleep", self.clock.sleep))
        self.output = self.enterContext(redirect_stdout(io.StringIO()))
        self.raw_feed = self.enterContext(patch.object(checker, "feed_evidence", return_value={
            "url": checker.STORE_FEED, "appPresent": True,
            "expectedReleases": [native_selection()["selectedRelease"]],
        }))

    def test_new_raw_feed_does_not_override_older_native_selection(self):
        """Keep waiting when another HTTP view is new but the installer's choice is old."""
        raw_feed = {"url": checker.STORE_FEED, "appPresent": True,
                    "expectedReleases": [native_selection()["selectedRelease"]]}
        report = {"canonicalFeed": raw_feed}
        with patch.object(checker, "feed_evidence", return_value=raw_feed) as raw, \
                patch.object(checker, "installer_catalogue_evidence",
                             side_effect=[native_selection("0.1.2"), native_selection()]) as native:
            checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
        self.assertEqual(native.call_count, 2)
        raw.assert_called_once_with(self.args.app_version)
        self.assertEqual(report["canonicalFeedBeforeWait"], raw_feed)
        self.assertEqual(self.clock.sleeps, [900])
        self.assertEqual([item["ready"] for item in report["catalogueWait"]["checks"]], [False, True])
        self.assertEqual(report["catalogueWait"]["status"], "ready")
        self.assertEqual(report["installerCatalogue"]["selectedRelease"]["version"], "0.1.3")
        heartbeat = json.loads(self.output.getvalue().splitlines()[0])
        self.assertEqual(heartbeat["reason"], "selected-version-differs")
        self.assertEqual(heartbeat["expectedVersion"], "0.1.3")
        self.assertEqual(heartbeat["selectedVersion"], "0.1.2")
        self.assertTrue(heartbeat["appPresent"])
        self.assertFalse(heartbeat["downloadUrlMatches"])
        self.assertNotIn("download", heartbeat)

    def test_only_exact_selected_stable_archive_is_ready(self):
        """Wrong versions, nightly builds, alternate URLs and absent selections fail closed."""
        variants = {"older": native_selection("0.1.2"), "newer": native_selection("0.1.4")}
        variants["nightly"] = native_selection()
        variants["nightly"]["selectedRelease"]["isNightly"] = True
        variants["different-archive"] = native_selection()
        variants["different-archive"]["selectedRelease"]["download"] = "https://example.invalid/fixture.tar.gz"
        variants["absent"] = {**native_selection(), "appPresent": False, "selectedRelease": None}
        variants["empty-selection"] = {**native_selection(), "selectedRelease": None}
        variants["observer-timeout"] = {**native_selection(), "errorType": "TimeoutExpired",
                                        "reason": "native-observer-timeout", "fatal": False}
        self.args.wait_for_catalogue_minutes = 1
        for name, selection in variants.items():
            with self.subTest(name=name):
                self.clock.now = 0
                report = {"canonicalFeed": {"expectedReleases": [native_selection()["selectedRelease"]]}}
                with patch.object(checker, "installer_catalogue_evidence", return_value=selection), \
                        self.assertRaises(TimeoutError):
                    checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
                self.assertEqual(report["catalogueWait"]["status"], "timed-out")
                self.assertFalse(any(item["ready"] for item in report["catalogueWait"]["checks"]))
                self.assertEqual(json.loads(self.args.report.read_text())["catalogueWait"]["status"], "timed-out")

    def test_invalid_native_observer_fails_before_any_polling_sleep(self):
        """Bootstrap, malformed output and invariant failures cannot look like propagation."""
        variants = {
            "native-observer-bootstrap-failed": subprocess.CompletedProcess(
                [], 1, "fictional-private-output", "fictional-private-error"),
            "invalid-native-observer-output": subprocess.CompletedProcess([], 0, "not-json", ""),
            "unexpected-release-channel": subprocess.CompletedProcess(
                [], 0, json.dumps({**native_selection(), "releaseChannel": "beta"}), ""),
            "unexpected-server-version": subprocess.CompletedProcess(
                [], 0, json.dumps({**native_selection(), "serverVersion": "34.0.3.2"}), ""),
            "unexpected-app-store": subprocess.CompletedProcess(
                [], 0, json.dumps({**native_selection(), "defaultAppStore": False}), ""),
        }
        for reason, completed in variants.items():
            with self.subTest(reason=reason):
                self.output.seek(0)
                self.output.truncate(0)
                report = {}
                with patch.object(checker.subprocess, "run", return_value=completed) as process, \
                        self.assertRaisesRegex(RuntimeError, reason):
                    checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
                process.assert_called_once()
                self.assertEqual(self.clock.sleeps, [])
                self.assertEqual(report["catalogueWait"]["status"], "failed")
                self.assertEqual(report["phase"], "catalogue-observer-failed")
                heartbeat = json.loads(self.output.getvalue())
                self.assertEqual(heartbeat["reason"], reason)
                self.assertIn("errorType", heartbeat)
                self.assertFalse(heartbeat["ready"])
                self.assertNotIn("fictional-private", self.output.getvalue())
                self.assertNotIn("fictional-private", self.args.report.read_text())

    def test_transient_observer_timeout_can_recover_with_normal_poll_interval(self):
        """A timeout is distinct from invalid output and does not change the cache/poll cadence."""
        timeout = subprocess.TimeoutExpired(["php"], 120, output="fictional-private-output")
        completed = subprocess.CompletedProcess([], 0, json.dumps(native_selection()), "")
        report = {}
        with patch.object(checker.subprocess, "run", side_effect=[timeout, completed]):
            checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
        self.assertEqual(self.clock.sleeps, [900])
        self.assertEqual(report["catalogueWait"]["status"], "ready")
        self.raw_feed.assert_called_once()
        heartbeat = json.loads(self.output.getvalue().splitlines()[0])
        self.assertEqual(heartbeat["reason"], "native-observer-timeout")
        self.assertEqual(heartbeat["errorType"], "TimeoutExpired")
        self.assertNotIn("fictional-private", self.output.getvalue())

    def test_timeout_keeps_raw_feed_before_and_after_without_polling_it(self):
        """Fresh raw metadata diagnoses a timeout but never overrides the native choice."""
        before = {"url": checker.STORE_FEED, "appPresent": True, "expectedReleases": []}
        after = {"url": checker.STORE_FEED, "appPresent": True,
                 "expectedReleases": [native_selection()["selectedRelease"]]}
        self.raw_feed.side_effect = [before, after]
        report = {}
        with patch.object(checker, "installer_catalogue_evidence",
                          return_value=native_selection("0.1.2")) as native, \
                self.assertRaises(TimeoutError):
            checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
        self.assertEqual(native.call_count, 2)
        self.assertEqual(self.raw_feed.call_count, 2)
        self.assertEqual(self.clock.sleeps, [900, 900])
        self.assertEqual(report["catalogueWait"]["status"], "timed-out")
        self.assertEqual(report["canonicalFeedBeforeWait"], before)
        self.assertEqual(report["canonicalFeed"], after)
        self.assertEqual(report["installerCatalogue"]["selectedRelease"]["version"], "0.1.2")

    def test_failed_raw_diagnostics_cannot_block_native_readiness(self):
        """A diagnostic timeout or size rejection does not replace the real native gate."""
        for error in ("TimeoutExpired", "ResponseTooLarge"):
            with self.subTest(error=error):
                self.raw_feed.return_value = {"url": checker.STORE_FEED, "errorType": error}
                report = {}
                with patch.object(checker, "installer_catalogue_evidence", return_value=native_selection()):
                    checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
                self.assertEqual(report["catalogueWait"]["status"], "ready")
                self.assertEqual(report["canonicalFeedBeforeWait"]["errorType"], error)
                self.assertEqual(self.clock.sleeps, [])

    def test_response_after_deadline_cannot_start_installation(self):
        """A matching response arriving after the bound remains a timeout."""
        self.args.wait_for_catalogue_minutes = 1

        def late_response(*args, **kwargs):
            """Model a correct selection returned after the configured deadline."""
            self.clock.now += 61
            return native_selection()

        report = {}
        with patch.object(checker, "installer_catalogue_evidence", side_effect=late_response), \
                self.assertRaisesRegex(TimeoutError, "after the wait deadline"):
            checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
        self.assertEqual(report["catalogueWait"]["status"], "timed-out")
        self.assertEqual(self.clock.sleeps, [])

    def test_zero_disables_polling_without_altering_default_install_mode(self):
        """The existing zero-minute setting still requests no catalogue wait."""
        self.args.wait_for_catalogue_minutes = 0
        report = {}
        with patch.object(checker, "installer_catalogue_evidence") as native:
            checker.wait_for_catalogue(self.args, report, self.root / "nextcloud")
        native.assert_not_called()
        self.assertEqual(report["catalogueWait"]["status"], "disabled")
        self.assertEqual(self.clock.sleeps, [])


class NativeObserverTests(unittest.TestCase):
    """Only selected public metadata may leave the disposable PHP subprocess."""

    def test_observer_limits_report_to_public_selected_release_fields(self):
        """Discard unrelated process output fields instead of copying a catalogue/config."""
        output = native_selection()
        output["unrelatedFixtureValue"] = "fictional-private-value"
        output["selectedRelease"]["unrelatedFixtureValue"] = "fictional-private-value"
        completed = subprocess.CompletedProcess([], 0, json.dumps(output), "")
        with patch.object(checker.subprocess, "run", return_value=completed) as process:
            observed = checker.installer_catalogue_evidence(Path("/fictional/nextcloud"), "php", "35.0.3", timeout=17)
        self.assertEqual(observed["selectedRelease"]["version"], "0.1.3")
        self.assertEqual(observed["source"], "nextcloud-app-fetcher")
        self.assertNotIn("fictional-private-value", json.dumps(observed))
        self.assertEqual(process.call_args.kwargs["cwd"], Path("/fictional/nextcloud"))
        self.assertEqual(process.call_args.kwargs["timeout"], 17)

    def test_bootstrap_failures_do_not_leak_subprocess_output(self):
        """The public report contains an error type, never raw PHP failure output."""
        completed = subprocess.CompletedProcess([], 1, "fictional-private-output", "fictional-private-error")
        with patch.object(checker.subprocess, "run", return_value=completed):
            observed = checker.installer_catalogue_evidence(Path("/fictional/nextcloud"), "php", "35.0.3")
        self.assertEqual(observed["errorType"], "ValueError")
        self.assertTrue(observed["fatal"])
        self.assertEqual(observed["reason"], "native-observer-bootstrap-failed")
        self.assertNotIn("fictional-private", json.dumps(observed))
        self.assertNotIn("selectedRelease", observed)

    def test_default_store_stable_channel_and_server_version_are_required(self):
        """A matching archive cannot excuse a different Store, channel or server."""
        for key, value in (("defaultAppStore", False), ("releaseChannel", "beta"),
                           ("serverVersion", "34.0.3.2"), ("serverVersion", "35.0.30.2")):
            with self.subTest(key=key, value=value):
                output = {**native_selection(), key: value}
                completed = subprocess.CompletedProcess([], 0, json.dumps(output), "")
                with patch.object(checker.subprocess, "run", return_value=completed):
                    observed = checker.installer_catalogue_evidence(Path("/fictional/nextcloud"), "php", "35.0.3")
                self.assertIn("errorType", observed)
                self.assertTrue(observed["fatal"])
                self.assertNotIn("selectedRelease", observed)

    def test_malformed_native_selection_is_a_fatal_observer_error(self):
        """Malformed selection fields must fail immediately rather than wait for a version."""
        variants = [
            {**native_selection(), "appPresent": "yes"},
            {**native_selection(), "selectedRelease": []},
            {**native_selection(), "selectedRelease": {"version": "0.1.3"}},
            {**native_selection(), "selectedRelease": {
                **native_selection()["selectedRelease"], "isNightly": "false"}},
        ]
        for output in variants:
            with self.subTest(output=output):
                completed = subprocess.CompletedProcess([], 0, json.dumps(output), "")
                with patch.object(checker.subprocess, "run", return_value=completed):
                    observed = checker.installer_catalogue_evidence(Path("/fictional/nextcloud"), "php", "35.0.3")
                self.assertTrue(observed["fatal"])
                self.assertEqual(observed["reason"], "invalid-native-observer-output")
                self.assertNotIn("selectedRelease", observed)


if __name__ == "__main__":
    unittest.main()
