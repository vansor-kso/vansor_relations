#!/usr/bin/env python3
"""Check real multipart uploads, concurrent names and lock cleanup in an isolated folder."""

from __future__ import annotations

import argparse
import concurrent.futures
import contextlib
import json
import os
import select
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.parse
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path

from integrations import request
from run import Client


def upload(client: Client, folder_id: int, name: str, contents: bytes):
    """Send the same multipart contract as Relations' native upload field."""
    boundary = "relations-" + uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="folderId"\r\n\r\n{folder_id}\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
            'Content-Type: text/plain\r\n\r\n').encode() + contents + f'\r\n--{boundary}--\r\n'.encode()
    status, data, _ = request(client, "POST", "/index.php/apps/vansor_relations/api/v1/integrations/files/upload", body,
                              {"Content-Type": "multipart/form-data; boundary=" + boundary, "X-Vansor-Workspace": client.workspace})
    return status, json.loads(data)


@contextlib.contextmanager
def held_lock(php: str, server_root: Path, folder_id: int, folder_name: str, mode: str):
    """Hold a real OCP lock in another process, then release it on every exit path."""
    program = r"""<?php
define('OC_CONSOLE', 1);
require $argv[1] . '/lib/base.php';
$type = \OCP\Lock\ILockingProvider::LOCK_EXCLUSIVE;
$locks = \OCP\Server::get(\OCP\Lock\ILockingProvider::class);
$folder = \OCP\Server::get(\OCP\Files\IRootFolder::class)->getUserFolder('admin')->get($argv[3]);
$key = 'vansor-files-upload:' . $argv[2];
$native = $argv[4] === 'native';
if ($native) { $folder->lock($type); } else { $locks->acquireLock($key, $type); }
try {
    echo "LOCKED\n"; fflush(STDOUT);
    stream_set_timeout(STDIN, 20);
    fgets(STDIN);
} finally {
    if ($native) { $folder->unlock($type); } else { $locks->releaseLock($key, $type); }
}
"""
    with tempfile.TemporaryDirectory(prefix="relations-file-lock-") as temporary, tempfile.TemporaryFile() as logs:
        script = Path(temporary) / "hold-lock.php"
        script.write_text(program)
        process = subprocess.Popen([php, str(script), str(server_root), str(folder_id), folder_name, mode],
                                   cwd=server_root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=logs)
        try:
            ready, _, _ = select.select([process.stdout], [], [], 15)
            assert ready and process.stdout.readline() == b"LOCKED\n", "The isolated native lock was not acquired"
            yield
        finally:
            try:
                process.communicate(b"release\n", timeout=10)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=10)
            assert process.returncode == 0, "The isolated lock holder did not exit cleanly"


def run(base: str, credentials: dict, php: str, server_root: Path) -> dict:
    """Use separate authenticated sessions so concurrent requests can overlap."""
    clients = [Client(base) for _ in range(3)]
    for client in clients:
        client.login("admin", credentials["admin"])
        client.workspace = client.ok("GET", "/bootstrap")["workspace"]["id"]
    admin = clients[0]
    folder_name = "Relations-upload-test-" + uuid.uuid4().hex
    prefix = "/remote.php/dav/files/admin/" + folder_name + "/"
    assert request(admin, "MKCOL", prefix)[0] == 201
    checks = []

    def passed(name: str):
        checks.append(name)
        print("PASS", name, flush=True)

    def content(name: str) -> bytes:
        status, body, _ = request(admin, "GET", prefix + urllib.parse.quote(name, safe=""))
        assert status == 200
        return body

    def retry(client: Client, name: str, body: bytes):
        status, result = upload(client, folder_id, name, body)
        assert status == 201, f"Upload retry failed: {status}: {result}"
        assert content(result["file"]["name"]) == body
        return result["file"]

    concurrent_statuses = []
    try:
        query = b'<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>'
        status, body, _ = request(admin, "PROPFIND", prefix, query, {"Content-Type": "application/xml", "Depth": "0"})
        assert status == 207
        folder_id = int(ET.fromstring(body).findtext(".//{http://owncloud.org/ns}fileid"))

        with held_lock(php, server_root, folder_id, folder_name, "app"):
            status, body = upload(admin, folder_id, "app-contention.txt", b"Retry after contention.\n")
            assert status == 423 and body["error"]["code"] == "file_busy", (status, body)
        assert request(admin, "GET", prefix + "app-contention.txt")[0] == 404
        retry(admin, "app-contention.txt", b"Retry after contention.\n")
        passed("an overlapping upload lock returns safe retryable 423 and the retry succeeds")

        with held_lock(php, server_root, folder_id, folder_name, "native"):
            status, body = upload(admin, folder_id, "native-contention.txt", b"Retry after a native Files lock.\n")
            assert status == 423 and body["error"]["code"] == "file_busy", (status, body)
        retry(admin, "native-contention.txt", b"Retry after a native Files lock.\n")
        passed("a native Files failure releases the app lock and upload stream before retry")

        original = b"Original document; these bytes must remain unchanged.\n"
        assert request(admin, "PUT", prefix + "duplicate.txt", original, {"Content-Type": "text/plain"})[0] == 201
        payloads = [(f"Concurrent synthetic document {index}\n".encode() * 2048) for index in range(2)]
        barrier = threading.Barrier(2)

        def concurrent_upload(index: int):
            barrier.wait(timeout=10)
            return upload(clients[index + 1], folder_id, "duplicate.txt", payloads[index])

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(concurrent_upload, range(2)))
        files = []
        for index, (status, body) in enumerate(results):
            concurrent_statuses.append(status)
            assert status in (201, 423), (status, body)
            if status == 423:
                assert body["error"]["code"] == "file_busy"
                file = retry(clients[index + 1], "duplicate.txt", payloads[index])
            else:
                file = body["file"]
            assert file["name"] != "duplicate.txt" and content(file["name"]) == payloads[index]
            files.append(file)
        assert files[0]["id"] != files[1]["id"] and files[0]["name"] != files[1]["name"]
        assert content("duplicate.txt") == original
        passed("concurrent same-name uploads preserve the existing file and both distinct uploaded contents")
    finally:
        # WebDAV deletion moves only this UUID-named test folder to recoverable trash.
        status, body, _ = request(admin, "DELETE", prefix)
        assert status == 204, f"Isolated folder cleanup failed: {status}: {body[:200]!r}"

    return {"suite": "native-files-upload-concurrency", "passed": len(checks), "failed": 0, "checks": checks,
            "concurrentInitialStatuses": concurrent_statuses, "isolatedFolderRemoved": True,
            "existingFilePreserved": True, "productionAccessed": False}


def main() -> None:
    """Own a separate four-worker listener; never stop the interactive review server."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--php", required=True)
    parser.add_argument("--port", type=int, default=8775)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([args.php, "-S", f"127.0.0.1:{args.port}", "-t", str(args.server_root)],
                                  cwd=args.server_root, stdout=logs, stderr=logs, start_new_session=True,
                                  env={**os.environ, "PHP_CLI_SERVER_WORKERS": "4"})
        try:
            for _ in range(50):
                try:
                    with socket.create_connection(("127.0.0.1", args.port), timeout=.2):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("The disposable Files test listener exited")
                    time.sleep(.1)
            report = run(f"http://127.0.0.1:{args.port}", json.loads(args.credentials.read_text()), args.php, args.server_root)
            args.report.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps({"passed": report["passed"], "failed": report["failed"]}))
        finally:
            if server.poll() is None:
                os.killpg(server.pid, signal.SIGTERM)
                server.wait(timeout=10)


if __name__ == "__main__":
    main()
