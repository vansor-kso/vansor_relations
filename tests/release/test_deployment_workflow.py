"""Verify backup truth, app-only scope, cancellation recovery and host serialization."""

import copy
import json
import os
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from deployment.aio import AIO_PROFILE, Aio, compatible
from deployment.backup import ARCHIVE_LIST, backup, verify_backup
from deployment.config import Config, DeploymentError
from deployment.journal import Journal
from deployment.workflow import deploy, preflight


def snapshot(version="0.1.4"):
    """Keep fictional app inventory separate from live data."""
    return {"coreVersion": "35.0.3.0", "coreVersionString": "35.0.3", "appVersion": version,
            "apps": {"enabled": {"vansor_relations": version, "calendar": "6.7.1"}, "disabled": {"example": "1.0.0"}}}


class FixtureAio:
    """Control only host boundaries while executing the real deployment coordinator."""

    def __init__(self, config, version="0.1.4"):
        self.config = config
        self.current = snapshot(version)
        self.events = []
        self.fail_verify = False
        self.unrelated_change = False

    def profile(self): self.events.append("profile-read")
    def snapshot(self): return copy.deepcopy(self.current)
    def compatibility(self, version, state): self.events.append("compatibility-read")
    def storage(self): self.events.append("storage-read"); return "/mnt/ncdata"
    def docker(self, *args, **kwargs): return "20261208_010203-nextcloud-aio,2026-12-08T01:02:03"
    def selected_release(self, release): self.events.append("catalogue-read")
    def require_unchanged(self, before, after, **kwargs): Aio.require_unchanged(self, before, after, **kwargs)
    def update(self):
        self.events.append("app-update")
        self.current = snapshot("0.1.5")
        if self.unrelated_change:
            self.current["apps"]["enabled"]["calendar"] = "6.8.0"
    def verify_app(self, release, manifest):
        self.events.append("verify-runtime")
        if self.fail_verify:
            raise DeploymentError("Simulated integrity check failed")


def healthy(config, password, version):
    """Represent a successful authorized read, without creating any records."""
    return {"status": "passed", "bootstrapVersion": version, "readOnly": True}


def successful_backup(aio, directory, run_id, save):
    """Represent a real backup success boundary while retaining the durable evidence flow."""
    aio.events.append("backup")
    save(phase="backup-verified", backupArchive="20261209_010203-nextcloud-aio",
         backupVerified=True, markerCreated=False)
    return {"verified": True}


class BackupEvidenceTests(unittest.TestCase):
    """A wrapper exit or an old successful backup must never authorize an update."""

    def setUp(self):
        self.started = datetime.now(timezone.utc) - timedelta(seconds=2)
        self.state = {"Running": False, "Status": "exited", "ExitCode": 0, "OOMKilled": False, "Error": "",
                      "StartedAt": self.started.isoformat(),
                      "FinishedAt": (self.started + timedelta(seconds=1)).isoformat()}
        self.before = {"20261208_010203-nextcloud-aio"}
        self.after = self.before | {"20261209_010203-nextcloud-aio"}

    def test_only_new_successful_backup_is_accepted(self):
        self.assertEqual(verify_backup(self.before, self.after, self.state, "backup", self.started),
                         "20261209_010203-nextcloud-aio")

    def test_prior_success_no_archive_wrong_mode_and_running_fail(self):
        variants = [
            (self.before, self.state, "backup"),
            (self.after, self.state, "restore"),
            (self.after, {**self.state, "Running": True}, "backup"),
            (self.after, {**self.state, "ExitCode": 1}, "backup"),
            (self.after, {**self.state, "StartedAt": (self.started - timedelta(days=1)).isoformat()}, "backup"),
        ]
        for after, state, mode in variants:
            with self.subTest(state=state, mode=mode), self.assertRaises(DeploymentError):
                verify_backup(self.before, after, state, mode, self.started)

    def test_backup_runner_disables_updates_and_does_not_read_full_environment(self):
        class Adapter:
            config = Config("https://example.com", "workspace", "viewer", Path("/unused"))
            def __init__(self): self.calls = []; self.reads = 0
            def docker(self, *args, **kwargs):
                self.calls.append(args)
                if args[-1] == ARCHIVE_LIST:
                    self.reads += 1
                    prior = "20261208_010203-nextcloud-aio,old"
                    return prior if self.reads == 1 else prior + "\n20261209_010203-nextcloud-aio,new"
                if args[0] == "inspect": return "backup"
                return ""
            def php(self, code, directory, token): self.token = token; return {"created": True}
            def inspect(self, container, field):
                now = datetime.now(timezone.utc).isoformat()
                return {"Running": False, "Status": "exited", "ExitCode": 0,
                        "OOMKilled": False, "Error": "", "StartedAt": now, "FinishedAt": now}
            def wait_ready(self): return snapshot()
        adapter, journal = Adapter(), {}
        result = backup(adapter, "/mnt/ncdata", "fixture-run", lambda **changes: journal.update(changes))
        command = next(c for c in adapter.calls if c[-1] == "/daily-backup.sh")
        self.assertIn("AUTOMATIC_UPDATES=0", command)
        self.assertIn("DAILY_BACKUP=1", command)
        self.assertIn("START_CONTAINERS=1", command)
        self.assertTrue(result["verified"])
        self.assertFalse(journal["markerCreated"])
        self.assertTrue(all("{{json .Config.Env}}" not in call for call in adapter.calls))

    def test_only_one_app_specific_update_command_is_used(self):
        class Recorder:
            def __init__(self): self.commands = []
            def run(self, args, **kwargs): self.commands.append(args); return ""
        runner = Recorder()
        Aio(Config("https://example.com", "workspace", "viewer", Path("/unused")), runner).update()
        self.assertEqual(len(runner.commands), 1)
        self.assertEqual(runner.commands[0][-2:], ["app:update", "vansor_relations"])
        self.assertNotIn("--all", runner.commands[0])

    def test_unknown_aio_script_fails_before_backup(self):
        class WrongProfile:
            def run(self, args, **kwargs): return "0" * 64 + "  /entrypoint.sh"
        with self.assertRaisesRegex(DeploymentError, "reviewed"):
            Aio(Config("https://example.com", "workspace", "viewer", Path("/unused")), WrongProfile()).profile()

    def test_metadata_ranges_allow_patches_but_reject_other_major_or_php_minor(self):
        dependency = ET.fromstring('<php min-version="8.3" max-version="8.5" />')
        self.assertTrue(compatible("8.5.12", dependency))
        self.assertTrue(compatible("8.3.0", dependency))
        self.assertFalse(compatible("8.6.0", dependency))
        self.assertFalse(compatible("8.2.28", dependency))
        dependency = ET.fromstring('<nextcloud min-version="35" max-version="35" />')
        self.assertTrue(compatible("35.0.8", dependency))
        self.assertFalse(compatible("36.0.0", dependency))

    def test_backup_storage_requires_the_actual_data_mount(self):
        class Adapter(Aio):
            def __init__(self):
                super().__init__(Config("https://example.com", "workspace", "viewer", Path("/unused")))
                self.actual_source = "/managed/data"
                self.borg_source = "/managed/data"
                self.object_store = False
                self.marker_directory = "/mnt/ncdata"
            def php(self, code, *args):
                return {"objectStore": self.object_store, "configuredDirectory": "/mnt/ncdata",
                        "dataDirectory": "/mnt/ncdata", "markerDirectory": self.marker_directory}
            def occ(self, *args, **kwargs): return "/mnt/ncdata"
            def docker(self, *args, **kwargs): return ""
            def inspect(self, container, field):
                if container == self.config.nextcloud:
                    return [{"Destination": "/mnt/ncdata", "Source": self.actual_source}]
                names = ["nextcloud_aio_nextcloud", "nextcloud_aio_database", "nextcloud_aio_database_dump",
                         "nextcloud_aio_mastercontainer", "nextcloud_aio_nextcloud_data"]
                return [{"Destination": "/nextcloud_aio_volumes/" + name,
                         "Source": self.borg_source if name.endswith("_data") else "/managed/" + name}
                        for name in names]
        adapter = Adapter()
        self.assertEqual(adapter.storage(), "/mnt/ncdata")
        for marker in ("/other/data", False, None):
            adapter.marker_directory = marker
            with self.assertRaisesRegex(DeploymentError, "marker directory"):
                adapter.storage()
        adapter.marker_directory = "/mnt/ncdata"
        adapter.borg_source = "/another/installation"
        with self.assertRaisesRegex(DeploymentError, "actual data mount"):
            adapter.storage()
        adapter.object_store = True
        with self.assertRaisesRegex(DeploymentError, "object storage"):
            adapter.storage()


class WorkflowTests(unittest.TestCase):
    """Exercise the real coordinator with controlled backup, Docker and HTTP boundaries."""

    def setUp(self):
        # These fictional host boundaries exercise a local operator invocation;
        # the caller's branch protection must not change this unit-test fixture.
        environment = patch.dict(os.environ, {"GITLAB_CI": "false"})
        environment.start()
        self.addCleanup(environment.stop)
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        os.chmod(self.directory, 0o700)
        self.config = Config("https://cloud.example.com", "fixture-workspace", "viewer", self.directory)
        self.aio = FixtureAio(self.config)
        self.release = {"version": "0.1.5", "sha256": "a" * 64, "sourceCommit": "b" * 40,
                        "files": 3, "download": "https://example.com/app.tar.gz"}

    def tearDown(self):
        self.temporary.cleanup()

    def run_deploy(self, **kwargs):
        return deploy(self.config, "fictional-password", self.release, {"appinfo/signature.json": "c" * 64},
                      aio=self.aio, health=healthy, backup_runner=kwargs.pop("backup_runner", successful_backup),
                      **kwargs)

    def test_read_only_preflight_has_no_backup_marker_or_update(self):
        result = preflight(self.config, "fictional-password", "v0.1.5", aio=self.aio, health=healthy)
        self.assertEqual(result["checks"]["status"], "passed")
        self.assertFalse(result["checks"]["productionMutations"])
        self.assertFalse(any("backup" == event or "app-update" == event for event in self.aio.events))
        self.assertFalse((self.directory / "active.json").exists())

    def test_preflight_catches_unfinished_recovery_before_publication(self):
        (self.directory / "active.json").write_text('{"status":"failed"}')
        with self.assertRaisesRegex(DeploymentError, "unfinished"):
            preflight(self.config, "fictional-password", "0.1.5", aio=self.aio, health=healthy)
        self.assertEqual(self.aio.events, [])

    def test_success_orders_backup_before_one_update_and_keeps_private_receipt(self):
        result = self.run_deploy()
        self.assertEqual(result["status"], "passed")
        self.assertLess(self.aio.events.index("backup"), self.aio.events.index("app-update"))
        self.assertEqual(self.aio.events.count("app-update"), 1)
        self.assertFalse((self.directory / "active.json").exists())
        private = list(self.directory.glob("deployment-*.json"))
        self.assertEqual(len(private), 1)
        self.assertEqual(json.loads(private[0].read_text())["backupArchive"], "20261209_010203-nextcloud-aio")
        public = json.dumps(result)
        for secret in ("fictional-password", "cloud.example.com", str(self.directory), "20261209_010203-nextcloud-aio"):
            self.assertNotIn(secret, public)

    def test_backup_failure_prevents_app_update_and_retains_recovery_journal(self):
        def failed(*args):
            raise DeploymentError("Simulated backup failure")
        result = self.run_deploy(backup_runner=failed)
        self.assertEqual(result["status"], "failed")
        self.assertNotIn("app-update", self.aio.events)
        self.assertEqual(json.loads((self.directory / "active.json").read_text())["status"], "failed")
        self.assertFalse(result["recovery"]["automaticRestorePerformed"])

    def test_empty_successful_backup_hook_cannot_authorize_an_update(self):
        result = self.run_deploy(backup_runner=lambda *_: {"verified": True})
        self.assertEqual(result["status"], "failed")
        self.assertIn("verified backup checkpoint", result["error"])
        self.assertNotIn("app-update", self.aio.events)

    def test_failed_postcheck_is_not_retried_and_can_reconcile_exact_healthy_target(self):
        self.aio.fail_verify = True
        self.assertEqual(self.run_deploy()["status"], "failed")
        self.assertEqual(self.aio.events.count("app-update"), 1)
        self.assertEqual(self.run_deploy()["status"], "failed")
        self.assertEqual(self.aio.events.count("app-update"), 1)
        self.aio.fail_verify = False
        result = self.run_deploy(reconcile=True)
        self.assertEqual(result["status"], "passed")
        self.assertTrue(result["reconciledWithoutUpdate"])
        self.assertEqual(self.aio.events.count("backup"), 1)
        self.assertEqual(self.aio.events.count("app-update"), 1)

    def test_other_app_change_fails_final_acceptance(self):
        self.aio.unrelated_change = True
        result = self.run_deploy()
        self.assertEqual(result["status"], "failed")
        self.assertIn("unrelated app", result["error"])
        self.assertTrue((self.directory / "active.json").exists())

    def test_already_current_is_verified_without_new_backup_or_mutation(self):
        self.aio.current = snapshot("0.1.5")
        result = self.run_deploy()
        self.assertEqual(result["phase"], "already-current")
        self.assertFalse(result["productionMutations"])
        self.assertNotIn("backup", self.aio.events)
        self.assertNotIn("app-update", self.aio.events)

    def test_downgrade_and_reconcile_without_journal_fail(self):
        self.aio.current = snapshot("0.1.6")
        self.assertEqual(self.run_deploy()["status"], "failed")
        self.assertEqual(self.run_deploy(reconcile=True)["status"], "failed")
        self.assertNotIn("app-update", self.aio.events)

    def test_another_process_lock_prevents_any_host_action(self):
        with Journal(self.directory):
            result = self.run_deploy()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(self.aio.events, [])


if __name__ == "__main__":
    unittest.main()
