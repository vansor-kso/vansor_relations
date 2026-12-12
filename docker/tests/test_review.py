"""Check credential handling and explicit seeding without needing a Docker daemon."""

import base64
import contextlib
import importlib.util
import io
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/docker-review.py"
SPEC = importlib.util.spec_from_file_location("docker_review", SCRIPT)
review = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(review)


class ReviewSecurityTest(unittest.TestCase):
    """Protect persistent credentials and prevent accidental remote mutations."""

    def test_initialization_is_private_and_never_rotates_existing_secrets(self):
        """Restarting a review must preserve the password of its existing database."""
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory) / "state"
            review.initialize(8808, state)
            paths = [state / "secrets/admin_password", state / "secrets/database_password"]
            first = [path.read_text() for path in paths]
            self.assertNotEqual(first[0], first[1])
            self.assertTrue(all(len(password.strip()) >= 40 for password in first))
            review.initialize(8808, state)
            self.assertEqual(first, [path.read_text() for path in paths])
            if os.name == "posix":
                self.assertEqual(state.stat().st_mode & 0o777, 0o700)
                self.assertEqual((state / "secrets").stat().st_mode & 0o777, 0o700)
                self.assertEqual((state / "credentials.json").stat().st_mode & 0o777, 0o600)
                self.assertEqual(paths[0].stat().st_mode & 0o777, 0o444)
            with self.assertRaises(ValueError):
                review.initialize(8809, state)

    def test_partial_initialization_does_not_replace_secrets(self):
        """Interrupted state is an error, never an invitation to rotate a password."""
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory)
            marker = state / "existing-secret"
            marker.write_text("previous-data")
            with self.assertRaises(ValueError):
                review.initialize(8808, state)
            self.assertEqual(marker.read_text(), "previous-data")

    def test_credential_values_cannot_be_parsed_as_occ_options(self):
        """Exercise data that formerly produced a leading dash in both arguments."""
        samples = [bytes([prefix]) + bytes(31) for prefix in (248, 249)]
        self.assertTrue(all(base64.urlsafe_b64encode(raw).startswith(b'-') for raw in samples))
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(review.secrets, 'token_bytes', side_effect=samples):
            state = Path(directory)
            review.initialize(8808, state)
            for name, raw in zip(('admin_password', 'database_password'), samples):
                password = (state / 'secrets' / name).read_text().strip()
                self.assertFalse(password.startswith('-'))
                self.assertEqual(bytes.fromhex(password), raw)

    def test_compose_uses_the_saved_port_despite_ambient_environment(self):
        """The container port and the subsequent local HTTP checks must agree."""
        with patch.object(review.shutil, "which", return_value="/usr/bin/docker"), \
                patch.object(review, "load_config", return_value={"port": 8808}), \
                patch.object(review.subprocess, "run") as run, \
                patch.dict(os.environ, {"VANSOR_REVIEW_PORT": "9999"}):
            run.return_value.returncode = 0
            review.compose("config", "--quiet")
            self.assertEqual(run.call_args.kwargs["env"]["VANSOR_REVIEW_PORT"], "8808")

    def test_stdout_only_failure_is_reported_bounded_and_without_secrets(self):
        """Nextcloud cron writes caught exceptions to stdout before exiting one."""
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory)
            (state / "secrets").mkdir()
            private_values = ("fixture-admin-credential", "fixture-database-credential")
            for name, value in zip(("admin_password", "database_password"), private_values):
                (state / "secrets" / name).write_text(value + "\n", encoding="utf-8")
            output = ("SYNTHETIC_CRON_EXCEPTION\n" + "\n".join(private_values)
                      + '\n"token": "fixture-api-token"\n'
                      + "URL=postgresql://fixture-user:fixture-url-password@localhost/database\n"
                      + "x" * (review.MAX_DIAGNOSTIC_CHARS * 2)
                      + "\nTERMINAL_FAILURE " + private_values[1])
            result = subprocess.CompletedProcess(["private-command-argument"], 1, output, "")
            with patch.object(review, "STATE", state), \
                    patch.object(review.shutil, "which", return_value="/usr/bin/docker"), \
                    patch.object(review, "load_config", return_value={"port": 8808}), \
                    patch.object(review.subprocess, "run", return_value=result) as run, \
                    patch.dict(os.environ, {"DIAGNOSTIC_TEST_SECRET": "private-environment-value"}):
                with self.assertRaises(RuntimeError) as raised:
                    review.compose("private-command-argument", capture=True)
            message = str(raised.exception)
            self.assertIn("exit 1", message)
            self.assertIn("stdout:\nSYNTHETIC_CRON_EXCEPTION", message)
            self.assertIn("[truncated]", message)
            self.assertIn("TERMINAL_FAILURE [redacted]", message)
            self.assertLessEqual(len(message), review.MAX_DIAGNOSTIC_CHARS + 100)
            for private_value in (*private_values, "fixture-api-token", "fixture-url-password",
                                  "private-command-argument", "private-environment-value"):
                self.assertNotIn(private_value, message)
            run.assert_called_once()

    def test_external_server_and_redirects_are_rejected(self):
        """This helper must never send a local review login to the production server."""
        for origin in ("https://cloud.example.invalid", "http://example.invalid", "http://user:pass@localhost",
                       "http://127.0.0.1:8080/path", "file:///tmp/nextcloud"):
            with self.assertRaises(ValueError):
                review.ReviewClient(origin)
        redirect = review.SameOriginRedirect("http://127.0.0.1:8080")
        with self.assertRaises(ValueError):
            redirect.redirect_request(None, None, 302, "Found", {}, "https://cloud.example.invalid/login")

    def test_state_directory_cannot_be_a_symlink(self):
        """Credential setup must not follow a substituted state directory."""
        if os.name != "posix":
            self.skipTest("Symlink permissions vary on this platform")
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "target"
            target.mkdir()
            link = Path(directory) / "link"
            link.symlink_to(target, target_is_directory=True)
            with self.assertRaises(ValueError):
                review.initialize(8808, link)
            self.assertEqual(list(target.iterdir()), [])

    def test_nonempty_workspace_is_never_seeded(self):
        """The seed action refuses to mix sample data into an existing workspace."""
        with patch.object(review, "signed_in_client") as factory:
            client = factory.return_value
            client.api.return_value = {"total": 1}
            with self.assertRaises(ValueError):
                review.seed({"port": 8808})
            client.api.assert_called_once_with("GET", "/records")

    def test_empty_workspace_is_seeded_through_authenticated_api(self):
        """The explicit seed action uses the app endpoint and reports its real count."""
        with patch.object(review, "signed_in_client") as factory:
            client = factory.return_value
            client.api.side_effect = [{"total": 0}, {"created": 102}]
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                review.seed({"port": 8808})
            self.assertEqual(client.api.call_args_list[-1].args, ("POST", "/sample-data", {}))
            self.assertIn("Created 102 fictional records", output.getvalue())


if __name__ == "__main__":
    unittest.main()
