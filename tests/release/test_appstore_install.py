"""Check Store readiness against Nextcloud's selected release, without a network."""

from __future__ import annotations

import argparse
import importlib.util
import io
import json
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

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
        self.enterContext(redirect_stdout(io.StringIO()))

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
        raw.assert_not_called()
        self.assertEqual(self.clock.sleeps, [900])
        self.assertEqual([item["ready"] for item in report["catalogueWait"]["checks"]], [False, True])
        self.assertEqual(report["catalogueWait"]["status"], "ready")
        self.assertEqual(report["installerCatalogue"]["selectedRelease"]["version"], "0.1.3")

    def test_only_exact_selected_stable_archive_is_ready(self):
        """Wrong versions, nightly builds, alternate URLs and absent selections fail closed."""
        variants = {"older": native_selection("0.1.2"), "newer": native_selection("0.1.4")}
        variants["nightly"] = native_selection()
        variants["nightly"]["selectedRelease"]["isNightly"] = True
        variants["different-archive"] = native_selection()
        variants["different-archive"]["selectedRelease"]["download"] = "https://example.invalid/fixture.tar.gz"
        variants["absent"] = {**native_selection(), "appPresent": False, "selectedRelease": None}
        variants["empty-selection"] = {**native_selection(), "selectedRelease": None}
        variants["custom-store"] = {**native_selection(), "defaultAppStore": False}
        variants["observer-error"] = {**native_selection(), "errorType": "TimeoutExpired"}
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
                self.assertNotIn("selectedRelease", observed)


if __name__ == "__main__":
    unittest.main()
