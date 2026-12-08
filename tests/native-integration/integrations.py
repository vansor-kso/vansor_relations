#!/usr/bin/env python3
"""Exercise real Files, CalDAV and Deck APIs on a disposable Nextcloud instance."""

from __future__ import annotations

import argparse
import json
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path

from run import Client


def request(client: Client, method: str, path: str, body=None, headers=None):
    """Use the real Nextcloud session and retain error responses for assertions."""
    actual_headers = {"requesttoken": client.token, "Origin": client.base, **(headers or {})}
    if isinstance(body, dict):
        body = json.dumps(body).encode()
        actual_headers["Content-Type"] = "application/json"
    req = urllib.request.Request(client.base + path, data=body, method=method, headers=actual_headers)
    try:
        response = client.http.open(req, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        data = response.read()
        return response.status, data, dict(response.headers)


def deck(client: Client, method: str, path: str, body=None, expected=(200,)):
    """Call Deck's supported public REST API, never its internal service classes."""
    status, data, _ = request(client, method, "/index.php/apps/deck/api/v1.0" + path, body,
                              {"OCS-APIRequest": "true", "Content-Type": "application/json"})
    assert status in expected, f"Deck {method} {path}: {status}: {data[:300]!r}"
    return json.loads(data) if data else None


def make_calendar(client: Client, name: str, uri: str) -> dict:
    """Create a calendar through CalDAV and identify it through the public app API."""
    calendars = client.ok("GET", "/integrations/calendars")["items"]
    matching = next((item for item in calendars if item["name"] == name), None)
    if matching:
        return matching
    path = f"/remote.php/dav/calendars/{client.username}/{uri}/"
    body = ('<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
            f'<d:set><d:prop><d:displayname>{name}</d:displayname></d:prop></d:set></c:mkcalendar>').encode()
    status, data, _ = request(client, "MKCALENDAR", path, body, {"Content-Type": "application/xml"})
    assert status == 201, f"MKCALENDAR failed: {status}: {data[:300]!r}"
    return next(item for item in client.ok("GET", "/integrations/calendars")["items"] if item["name"] == name)


def ensure_review_targets(base: str, credentials: dict) -> dict:
    """Prepare empty review targets without enabling integration preferences."""
    client = Client(base)
    client.login(credentials["username"], credentials["password"])
    calendar = make_calendar(client, "Relations review", "relations-review")
    board = next((item for item in deck(client, "GET", "/boards") if item["title"] == "Relations review"), None)
    if board is None:
        board = deck(client, "POST", "/boards", {"title": "Relations review", "color": "0082c9"})
    stacks = deck(client, "GET", f"/boards/{board['id']}/stacks")
    stack = next((item for item in stacks if item["title"] == "To do"), None)
    if stack is None:
        stack = deck(client, "POST", f"/boards/{board['id']}/stacks", {"title": "To do", "order": 0})
    settings = client.ok("GET", "/integrations/status")["settings"]
    return {"user": client.username, "calendar": calendar, "boardId": board["id"], "stackId": stack["id"], "settingsChanged": False,
            "calendarEnabled": settings["calendarEnabled"], "deckEnabled": settings["deckEnabled"]}


def run(base: str, passwords: dict) -> dict:
    """Verify target permissions, conditional idempotency, privacy and optional failures."""
    checks = []

    def passed(name):
        checks.append(name)
        print("PASS", name, flush=True)

    admin, viewer = Client(base), Client(base)
    admin.login("admin", passwords["admin"])
    viewer.login("viewer", passwords["viewer"])
    workspace = admin.ok("POST", "/workspaces", {"name": "Integration APIs " + uuid.uuid4().hex[:8]}, statuses=(201,))["workspace"]
    admin.workspace = viewer.workspace = workspace["id"]
    admin.ok("POST", "/members", {"userId": "viewer", "role": "viewer"}, statuses=(200, 201))
    status = admin.ok("GET", "/integrations/status")
    assert status["files"]["available"] and status["calendar"]["appEnabled"] and status["deck"]["available"]
    assert not status["settings"]["calendarEnabled"] and not status["settings"]["deckEnabled"]
    passed("optional apps detected and synchronization starts disabled")

    uri = "relations-test-" + uuid.uuid4().hex[:10]
    calendar = make_calendar(admin, "Relations integration " + uri, uri)
    assert calendar["uri"] == uri and calendar["writable"] and not calendar["shared"]
    admin.ok("PUT", "/integrations/settings", {"calendarEnabled": True, "calendarKey": calendar["key"]})
    assert viewer.ok("GET", "/integrations/status")["settings"]["calendarEnabled"] is False
    assert viewer.request("PUT", "/integrations/settings", {"calendarEnabled": True, "calendarKey": calendar["key"]})[0] == 403
    assert admin.request("PUT", "/integrations/settings", {"deckBoardId": "1"})[0] == 422
    passed("calendar selection is writable-user scoped and preference IDs are typed")

    task = admin.ok("POST", "/records", {"kind": "task", "name": "Private deadline example", "visibility": "restricted", "data": {"dueAt": "2026-12-10"}}, statuses=(201,))["record"]
    path = "/integrations/records/" + task["id"] + "/calendar"
    plan = admin.ok("POST", path + "/plan", {})
    assert len(plan["operations"]) == 1
    operation = plan["operations"][0]
    assert "Private deadline example" not in operation["ics"] and "ATTENDEE" not in operation["ics"] and "ORGANIZER" not in operation["ics"]
    assert viewer.request("POST", path + "/plan", {})[0] == 404
    assert admin.request("POST", path + "/plan", {}, csrf=False)[0] in (403, 412)
    code, data, headers = request(admin, "PUT", operation["url"], operation["ics"].encode(), {"Content-Type": "text/calendar", "If-None-Match": "*"})
    assert code == 201, (code, data[:300])
    code, data, headers = request(admin, "GET", operation["url"])
    etag = headers.get("ETag") or headers.get("Etag")
    assert code == 200 and etag
    equivalence = subprocess.run(["node", "--input-type=module", "-e",
        "import {readFileSync} from 'node:fs'; import {sameManagedEvent} from './web/lib/integrations/ical.js'; const d=JSON.parse(readFileSync(0,'utf8')); process.exit(sameManagedEvent(d.actual,d.expected)?0:1);"],
        input=json.dumps({"actual": data.decode(), "expected": operation["ics"]}), text=True, cwd=Path(__file__).resolve().parents[2])
    assert equivalence.returncode == 0, "Actual CalDAV event cannot be recognized by the browser's lost-response recovery"
    admin.ok("POST", path + "/result", {"operationId": operation["id"], "status": "synced", "etag": etag})
    assert admin.ok("POST", path + "/plan", {})["operations"] == []
    passed("real CalDAV creation preserves restricted privacy, CSRF and idempotent retry")

    task["data"]["dueAt"] = "2026-12-12"
    task = admin.ok("PUT", "/records/" + task["id"], task)["record"]
    update = admin.ok("POST", path + "/plan", {})["operations"][0]
    assert update["url"] == operation["url"] and update["uid"] == operation["uid"] and update["etag"] == etag
    code, data, _ = request(admin, "PUT", update["url"], update["ics"].encode(), {"Content-Type": "text/calendar", "If-Match": etag})
    assert code in (200, 204), (code, data[:300])
    code, data, headers = request(admin, "GET", update["url"])
    new_etag = headers.get("ETag") or headers.get("Etag")
    admin.ok("POST", path + "/result", {"operationId": update["id"], "status": "synced", "etag": new_etag})
    propfind = b'<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>'
    code, listing, _ = request(admin, "PROPFIND", f"/remote.php/dav/calendars/admin/{uri}/", propfind, {"Content-Type": "application/xml", "Depth": "1"})
    assert code == 207
    hrefs = [node.text for node in ET.fromstring(listing).findall(".//{DAV:}href")]
    assert sum(operation["url"].split("/")[-1] in href for href in hrefs) == 1
    passed("deadline edits update one stable UID/resource without duplicate events")

    manual = data.decode().replace("SUMMARY:", "SUMMARY:Manual calendar edit ", 1)
    code, _, _ = request(admin, "PUT", update["url"], manual.encode(), {"Content-Type": "text/calendar", "If-Match": new_etag})
    assert code in (200, 204)
    task["data"]["dueAt"] = "2026-12-14"
    task = admin.ok("PUT", "/records/" + task["id"], task)["record"]
    conflicting = admin.ok("POST", path + "/plan", {})["operations"][0]
    code, _, _ = request(admin, "PUT", conflicting["url"], conflicting["ics"].encode(), {"Content-Type": "text/calendar", "If-Match": conflicting["etag"]})
    assert code == 412
    admin.ok("POST", path + "/result", {"operationId": conflicting["id"], "status": "error", "error": "Manual Calendar change; not overwritten."})
    assert admin.ok("GET", "/integrations/records/" + task["id"])["calendar"]["status"] == "error"
    assert task["id"] in admin.ok("GET", "/integrations/pending")["recordIds"]
    passed("manual Calendar changes are protected and partial failure remains retryable")

    project = admin.ok("POST", "/records", {"kind": "project", "name": "Deletion cleanup", "data": {"endAt": "2026-12-20"}}, statuses=(201,))["record"]
    cleanup_path = "/integrations/records/" + project["id"] + "/calendar"
    first = admin.ok("POST", cleanup_path + "/plan", {})["operations"][0]
    code, _, _ = request(admin, "PUT", first["url"], first["ics"].encode(), {"Content-Type": "text/calendar", "If-None-Match": "*"})
    assert code == 201
    _, _, headers = request(admin, "GET", first["url"])
    cleanup_etag = headers.get("ETag") or headers.get("Etag")
    admin.ok("POST", cleanup_path + "/result", {"operationId": first["id"], "status": "synced", "etag": cleanup_etag})
    admin.ok("DELETE", "/records/" + project["id"], {"revision": project["revision"]})
    deletion = admin.ok("POST", cleanup_path + "/plan", {})["operations"][0]
    assert deletion["method"] == "DELETE" and deletion["url"] == first["url"]
    code, _, _ = request(admin, "DELETE", deletion["url"], headers={"If-Match": deletion["etag"]})
    assert code == 204
    admin.ok("POST", cleanup_path + "/result", {"operationId": deletion["id"], "status": "synced", "etag": None})
    assert admin.ok("POST", cleanup_path + "/plan", {})["operations"] == []
    assert request(admin, "GET", deletion["url"])[0] == 404
    passed("deleted records remove only their managed Calendar event and cleanup is idempotent")

    boundary = "vansor" + uuid.uuid4().hex
    multipart = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"relations-integration.txt\"\r\nContent-Type: text/plain\r\n\r\nFictional integration document.\r\n--{boundary}--\r\n").encode()
    code, body, _ = request(admin, "POST", "/index.php/apps/vansor_relations/api/v1/integrations/files/upload", multipart,
                             {"Content-Type": "multipart/form-data; boundary=" + boundary, "X-Vansor-Workspace": admin.workspace})
    assert code == 201, (code, body[:300])
    file = json.loads(body)["file"]
    assert file["id"] > 0 and file["mimeType"] == "text/plain" and file["url"].startswith(base)
    assert admin.ok("GET", "/integrations/files/" + str(file["id"]))["file"]["id"] == file["id"]
    assert viewer.request("GET", "/integrations/files/" + str(file["id"]))[0] == 404
    doc = admin.ok("POST", "/records", {"kind": "document", "name": "Linked integration file", "data": {"fileId": file["id"]}}, statuses=(201,))["record"]
    assert doc["id"] not in {row["id"] for row in viewer.ok("GET", "/records")["items"]}
    assert admin.ok("GET", "/integrations/files")["folder"]["canUpload"]
    passed("real Files upload and selection preserve both record and file permissions")

    board = deck(admin, "POST", "/boards", {"title": "Relations API test " + uuid.uuid4().hex[:8], "color": "0082c9"})
    stack = deck(admin, "POST", f"/boards/{board['id']}/stacks", {"title": "To do", "order": 0})
    admin.ok("PUT", "/integrations/settings", {"deckEnabled": True, "deckBoardId": board["id"], "deckStackId": stack["id"]})
    connection_path = "/integrations/records/" + task["id"] + "/deck"
    connection = admin.ok("POST", connection_path + "/plan", {"boardId": board["id"], "stackId": stack["id"], "cardId": None})
    assert connection["title"] == "Private Relations record" and connection["marker"] in connection["description"]
    card = deck(admin, "POST", f"/boards/{board['id']}/stacks/{stack['id']}/cards", {"title": connection["title"], "type": "plain", "order": 999, "description": connection["description"], "duedate": connection["duedate"]})
    result = admin.ok("POST", connection_path + "/result", {"status": "linked", "cardId": card["id"]})
    assert result["deck"]["cardId"] == card["id"] and result["deck"]["url"]
    retry = admin.ok("POST", connection_path + "/plan", {"boardId": board["id"], "stackId": stack["id"], "cardId": None})
    assert retry["cardId"] == card["id"]
    actual_stack = deck(admin, "GET", f"/boards/{board['id']}/stacks/{stack['id']}")
    assert sum(connection["marker"] in (item.get("description") or "") for item in actual_stack["cards"]) == 1
    code, _, _ = request(viewer, "GET", f"/index.php/apps/deck/api/v1.0/boards/{board['id']}", headers={"OCS-APIRequest": "true", "Content-Type": "application/json"})
    assert code in (403, 404)
    passed("real Deck card connection retains its identity and Deck permissions")

    return {"suite": "native-nextcloud-integrations", "status": "passed", "count": len(checks), "checks": checks,
            "runtime": {"nextcloud": "35.0.3", "calendar": "6.7.1", "deck": "1.19.0", "docker": False}}


def main():
    """Launch an isolated local test server; credentials are never written to reports."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--php", required=True)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--review-credentials", type=Path)
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    with tempfile.TemporaryFile() as logs:
        base = f"http://127.0.0.1:{args.port}"
        server = subprocess.Popen([args.php, "-S", f"127.0.0.1:{args.port}", "-t", str(args.server_root)], stdout=logs, stderr=logs)
        try:
            for _ in range(60):
                try:
                    with socket.create_connection(("127.0.0.1", args.port), timeout=.2):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("Local Nextcloud test server failed to start")
                    time.sleep(.1)
            result = run(base, json.loads(args.credentials.read_text()))
            if args.review_credentials:
                result["reviewTargets"] = ensure_review_targets(base, json.loads(args.review_credentials.read_text()))
            args.report.write_text(json.dumps(result, indent=2) + "\n")
            print(json.dumps(result, indent=2))
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
