"""Execute the container's PHP readiness probe against a local HTTP fixture."""

import json
import shutil
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


PROBE = Path(__file__).resolve().parents[1] / 'healthcheck.php'
READY = {'installed': True, 'maintenance': False, 'needsDbUpgrade': False,
         'versionstring': '35.0.3'}


class StatusHandler(BaseHTTPRequestHandler):
    """Provide status.php responses including a redirect to an otherwise valid page."""

    def do_GET(self):
        """Capture each attempted path and respond with the current test status."""
        self.server.requests.append(self.path)
        status, payload = self.server.fixture if self.path == '/status.php' else (200, READY)
        self.send_response(status)
        if status == 302:
            self.send_header('Location', '/redirect-target')
        self.end_headers()
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        self.wfile.write(body)

    def log_message(self, *args):
        """Keep the test suite quiet."""


@unittest.skipUnless(shutil.which('php'), 'PHP CLI is required for HTTP probe fixtures')
class HealthcheckTest(unittest.TestCase):
    """Confirm that HTTP errors and unready server states fail without leaking data."""

    def test_native_review_readiness(self):
        """Bind a temporary loopback port and keep the production probe logic unchanged."""
        with tempfile.TemporaryDirectory() as directory, HTTPServer(('127.0.0.1', 0), StatusHandler) as server:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                probe = Path(directory) / 'probe.php'
                probe.write_text(PROBE.read_text().replace(
                    '127.0.0.1/status.php', f'127.0.0.1:{server.server_port}/status.php'))
                fixtures = [
                    (200, READY, ''),
                    (302, READY, 'did not return 200'),
                    (500, READY, 'did not return 200'),
                    (200, b'private-response', 'invalid JSON'),
                    (200, {}, 'installation incomplete'),
                    (200, {**READY, 'installed': False}, 'installation incomplete'),
                    (200, {**READY, 'maintenance': True}, 'maintenance mode'),
                    (200, {**READY, 'needsDbUpgrade': True}, 'upgrade pending'),
                    (200, {**READY, 'versionstring': 'private-response'}, 'unexpected Nextcloud version'),
                ]
                for status, body, reason in fixtures:
                    with self.subTest(status=status, reason=reason):
                        server.fixture = status, body
                        server.requests = []
                        result = subprocess.run(['php', '-n', str(probe)], timeout=8,
                                                capture_output=True, text=True)
                        self.assertEqual(result.returncode, 1 if reason else 0, result.stderr)
                        self.assertEqual(server.requests, ['/status.php'])
                        self.assertEqual(result.stdout, '')
                        self.assertIn(reason, result.stderr)
                        self.assertNotIn('private-response', result.stderr)
            finally:
                server.shutdown()
                worker.join(2)


if __name__ == '__main__':
    unittest.main()
