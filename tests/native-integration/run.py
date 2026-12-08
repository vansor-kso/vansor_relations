#!/usr/bin/env python3
"""Exercise the app through real Nextcloud sessions, CSRF, routes and database.

Run only against a disposable local Nextcloud installation. Four accounts named
admin/editor/viewer/outsider must exist; their passwords are read from a local
JSON file, never printed. This harness uses Python's standard library only.
"""

from __future__ import annotations

import argparse
import base64
import csv
import html
import http.cookiejar
import io
import json
import re
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path


class Client:
    """Keep one actual Nextcloud browser session and its current CSRF token."""

    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        self.http = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.token = ""
        self.workspace = ""
        self.username = ""
        self.password = ""

    def login(self, username: str, password: str) -> None:
        """Authenticate through Nextcloud's ordinary UI login controller."""
        with self.http.open(self.base + "/index.php/login", timeout=30) as response:
            page = response.read().decode()
        token = re.search(r'data-requesttoken="([^"]+)"', page)
        if token is None:
            raise AssertionError("Login page did not provide a CSRF token")
        payload = urllib.parse.urlencode({
            "user": username, "password": password,
            "requesttoken": html.unescape(token.group(1)),
        }).encode()
        request = urllib.request.Request(
            self.base + "/index.php/login", data=payload,
            headers={"Origin": self.base}, method="POST",
        )
        with self.http.open(request, timeout=30) as response:
            page = response.read().decode()
            if "/login" in urllib.parse.urlparse(response.url).path:
                raise AssertionError(f"Login failed for disposable account {username}")
        token = re.search(r'data-requesttoken="([^"]+)"', page)
        if token is None:
            raise AssertionError("Authenticated page did not provide a CSRF token")
        self.token = html.unescape(token.group(1))
        self.username = username
        self.password = password

    def create_private_file(self) -> int:
        """Create a real private fixture via Nextcloud WebDAV and return its stable file ID."""
        filename = "vansor-integration-" + uuid.uuid4().hex + ".txt"
        url = self.base + "/remote.php/dav/files/" + self.username + "/" + filename
        authorization = "Basic " + base64.b64encode((self.username + ":" + self.password).encode()).decode()
        request = urllib.request.Request(url, data=b"Fictional integration-test document.\n", method="PUT",
                                         headers={"Authorization": authorization, "Content-Type": "text/plain"})
        with urllib.request.urlopen(request, timeout=30) as response:
            assert response.status == 201
        query = b'<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>'
        request = urllib.request.Request(url, data=query, method="PROPFIND",
                                         headers={"Authorization": authorization, "Content-Type": "application/xml", "Depth": "0"})
        with urllib.request.urlopen(request, timeout=30) as response:
            xml = ET.fromstring(response.read())
        return int(xml.findtext(".//{http://owncloud.org/ns}fileid"))

    def request(self, method: str, endpoint: str, body=None, *, csrf=True):
        """Return status/body/headers without hiding expected failure responses."""
        headers = {
            "Accept": "application/json", "X-Requested-With": "XMLHttpRequest",
            "Origin": self.base,
        }
        if csrf and self.token:
            headers["requesttoken"] = self.token
        if self.workspace:
            headers["X-Vansor-Workspace"] = self.workspace
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(
            self.base + "/index.php/apps/vansor_relations/api/v1" + endpoint,
            data=data, headers=headers, method=method,
        )
        try:
            response = self.http.open(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            text = response.read().decode()
            try:
                parsed = json.loads(text)
            except json.JSONDecodeError:
                parsed = text
            return response.status, parsed, dict(response.headers)

    def ok(self, method: str, endpoint: str, body=None, statuses=(200,)):
        """Require the response status before returning its parsed payload."""
        status, value, _ = self.request(method, endpoint, body)
        if status not in statuses:
            message = json.dumps(value, ensure_ascii=False)[:1200]
            raise AssertionError(f"{method} {endpoint}: expected {statuses}, received {status}: {message}")
        return value


def run(base: str, passwords: dict) -> dict:
    """Test persistence, relational consistency, authorization and release-critical errors."""
    checks = []

    def passed(name: str) -> None:
        checks.append(name)
        print("PASS", name, flush=True)

    anonymous = Client(base)
    status, _, _ = anonymous.request("GET", "/bootstrap")
    assert status in (401, 403, 412), f"Anonymous API returned {status}"
    status, _, _ = anonymous.request("GET", "/access")
    assert status in (401, 403, 412), f"Anonymous access administration returned {status}"
    passed("anonymous requests are rejected")

    clients = {}
    for name in ("admin", "editor", "viewer", "outsider"):
        client = Client(base)
        client.login(name, passwords[name])
        clients[name] = client
    admin, editor, viewer, outsider = (clients[k] for k in clients)
    bootstrap = admin.ok("GET", "/bootstrap")
    assert bootstrap["mode"] == "nextcloud"
    assert bootstrap["user"]["id"] == "admin"
    readiness = bootstrap["readiness"]
    assert readiness["native"] is True
    assert readiness["releaseChannel"] == ("prerelease" if "-" in bootstrap["version"].split("+", 1)[0] else "stable")
    assert "appStorePublished" in readiness and readiness["appStorePublished"] is None
    assert "signedRelease" in readiness and readiness["signedRelease"] is None
    passed("real Nextcloud session and native bootstrap")

    workspace = admin.ok("POST", "/workspaces", {
        "name": "Integration " + uuid.uuid4().hex[:8],
    }, statuses=(200, 201))
    workspace_id = workspace.get("workspace", workspace)["id"]
    for client in (admin, editor, viewer, outsider):
        client.workspace = workspace_id
    initial = admin.ok("GET", "/records")
    assert initial["total"] == 0
    passed("new workspace starts empty with no sample data")

    for user, role in (("editor", "editor"), ("viewer", "viewer")):
        admin.ok("POST", "/members", {"userId": user, "role": role}, statuses=(200, 201))
    assert viewer.ok("GET", "/bootstrap")["capabilities"]["canEdit"] is False
    assert editor.ok("GET", "/bootstrap")["capabilities"]["canEdit"] is True
    passed("membership grants intended editor and viewer capabilities")

    access = admin.ok("GET", "/access")
    assert access["role"] == "admin" and access["canManageGrants"] and access["canGrantManager"]
    assert access["grants"] == [] and access["membersComplete"] is True
    viewer_access = viewer.ok("GET", "/access")
    assert viewer_access["canManageGrants"] is False and viewer_access["grants"] == []
    assert viewer.request("GET", "/access/search?kind=user&q=admin")[0] == 403
    assert outsider.request("GET", "/access")[0] == 404
    assert admin.request("POST", "/access/grants", {"kind": "group", "principalId": "admin", "role": "viewer", "revision": access["revision"]}, csrf=False)[0] in (401, 403, 412)
    assert admin.ok("GET", "/access")["grants"] == []
    passed("access endpoints enforce session, workspace, role and CSRF boundaries")

    def create(kind, name, data=None, **extra):
        result = admin.ok("POST", "/records", {
            "kind": kind, "name": name, "data": data or {}, **extra,
        }, statuses=(201,))
        return result["record"]

    organization = create("organization", "Integration Harbour", {
        "email": "contact@example.invalid", "industry": "Maritime",
        "website": "https://example.invalid/harbour",
        "customFields": {},
    }, roles=["Customer", "Partner"], priority="high")
    assert isinstance(organization["data"]["customFields"], dict)
    person = create("person", "Test Contact", {
        "organizationId": organization["id"], "email": "person@example.invalid",
    })
    site = create("site", "Copenhagen office", {
        "organizationId": organization["id"], "city": "Copenhagen", "country": "Denmark",
        "latitude": 55.68, "longitude": 12.57, "precision": "city",
    })
    task = create("task", "Confirm pilot scope", {
        "relatedId": organization["id"], "dueAt": "2026-12-10", "completedAt": None,
    })
    interaction = create("interaction", "Pilot planning", {
        "relatedIds": [organization["id"], person["id"]], "channel": "meeting",
        "occurredAt": "2026-12-07T10:00:00Z", "completed": True, "summary": "Test interaction",
    })
    opportunity = create("opportunity", "Harbour pilot", {
        "organizationId": organization["id"], "stage": "proposal", "amount": 120000,
        "currency": "EUR", "probability": 60,
    })
    project = create("project", "Demonstration", {
        "relatedIds": [organization["id"]],
        "milestones": [{"name": "Scope", "dueAt": "2026-12-12", "done": False}],
    })
    document = create("document", "Requirements reference", {
        "relatedIds": [organization["id"]], "url": "https://example.invalid/requirements",
    })
    agreement = create("agreement", "Pilot agreement", {
        "organizationId": organization["id"], "documentId": document["id"],
        "agreementType": "Pilot", "startAt": "2026-12-07", "endAt": "2027-03-07", "noticeDays": 30,
    })
    relationship = create("relationship", "Primary contact", {
        "sourceId": person["id"], "targetId": organization["id"], "relationshipType": "works_at",
    })
    bounds = {"south": 18, "west": -182, "north": 76, "east": 75}
    saved_view = create("view", "Important customers", {
        "viewType": "map", "filters": {"role": "Customer"}, "mapBounds": bounds,
    })
    assert saved_view["data"]["mapBounds"] == bounds
    create("feedback", "Review note", {"screen": "map", "severity": "idea", "description": "Integration fixture"})
    assert admin.ok("GET", "/records")["total"] == 12
    passed("all twelve canonical record kinds persist with relationships")

    reloaded = admin.ok("GET", "/records?kind=organization")["items"][0]
    assert reloaded["data"]["email"] == "contact@example.invalid"
    assert set(reloaded["roles"]) == {"Customer", "Partner"}
    page = admin.ok("GET", "/records?offset=2&limit=3")
    assert len(page["items"]) == 3 and page["total"] == 12
    passed("record round-trip, role arrays and stable pagination counts")

    updated = admin.ok("PUT", "/records/" + task["id"], {
        **task, "status": "completed",
        "data": {**task["data"], "completedAt": "2026-12-07T12:00:00Z"},
    })["record"]
    assert updated["revision"] == task["revision"] + 1
    status, _, _ = admin.request("PUT", "/records/" + task["id"], task)
    assert status == 409, f"Stale edit returned {status}"
    absent_revision = {k: v for k, v in updated.items() if k != "revision"}
    status, _, _ = admin.request("PUT", "/records/" + task["id"], absent_revision)
    assert status == 428, f"Missing revision returned {status}"
    passed("optimistic concurrency rejects stale and missing revisions")

    status, _, _ = viewer.request("POST", "/records", {"kind": "organization", "name": "Forbidden"})
    assert status == 403
    status, _, _ = viewer.request("PUT", "/settings", {"staleDays": 10})
    assert status == 403
    updated_settings = admin.ok("PUT", "/settings", {"customFields": [
        {"key": "evidenceUrl", "label": "Evidence URL", "type": "url"},
        {"key": "serviceEmail", "label": "Service email", "type": "email"},
    ]})
    assert {field["type"] for field in updated_settings["settings"]["customFields"]} == {"url", "email"}
    passed("viewer cannot mutate records or workspace settings")

    secret_name = "Restricted " + uuid.uuid4().hex
    secret = create("organization", secret_name, visibility="restricted", allowedUserIds=[])
    editor_records = editor.ok("GET", "/records")
    assert editor_records["total"] == 12
    assert all(r["id"] != secret["id"] for r in editor_records["items"])
    assert editor.ok("GET", "/records?q=" + urllib.parse.quote(secret_name))["total"] == 0
    export = editor.ok("GET", "/export?format=json")
    assert secret_name not in json.dumps(export)
    audit = editor.ok("GET", "/audit")
    assert secret_name not in json.dumps(audit)
    status, _, _ = editor.request("PUT", "/records/" + secret["id"], secret)
    assert status in (403, 404)
    passed("record ACL covers lists, counts, search, exports, audit and writes")

    status, _, _ = outsider.request("GET", "/records")
    assert status in (403, 404), f"Non-member records request returned {status}"
    status, _, _ = outsider.request("GET", "/bootstrap")
    assert status in (403, 404), f"Non-member bootstrap returned {status}"
    passed("workspace boundaries reject non-members")

    status, _, _ = editor.request("POST", "/records", {
        "kind": "person", "name": "Hidden reference", "data": {"organizationId": secret["id"]},
    })
    assert status in (400, 403, 404, 422)
    status, _, _ = admin.request("DELETE", "/records/" + organization["id"], {"revision": organization["revision"]})
    assert status == 409
    passed("hidden targets and deletion of referenced records are rejected")

    for bad in (
        {"kind": "site", "name": "Bad latitude", "data": {"organizationId": organization["id"], "latitude": 500, "longitude": 0}},
        {"kind": "document", "name": "Unsafe link", "data": {"url": "javascript:alert(1)"}},
        {"kind": "opportunity", "name": "Bad probability", "data": {"organizationId": organization["id"], "probability": 101}},
    ):
        status, _, _ = admin.request("POST", "/records", bad)
        assert status in (400, 422), f"Invalid field accepted: {bad['name']}"
    passed("typed coordinate, probability and URL validation")

    before_import = admin.ok("GET", "/records")["total"]
    invalid_rows = [
        {"kind": "organization", "name": "Valid half"},
        {"kind": "organization", "name": "", "data": {}},
    ]
    preview = admin.ok("POST", "/import/preview", {"records": invalid_rows})
    assert preview["valid"] is False
    status, _, _ = admin.request("POST", "/import/commit", {"records": invalid_rows, "confirmed": True})
    assert status in (400, 422)
    assert admin.ok("GET", "/records")["total"] == before_import
    imported = admin.ok("POST", "/import/commit", {
        "records": [{"kind": "organization", "name": "Imported A"}, {"kind": "organization", "name": "Imported B"}],
        "confirmed": True,
    }, statuses=(200, 201))
    assert imported["created"] == 2
    assert admin.ok("GET", "/records")["total"] == before_import + 2
    passed("import preview and atomic validation prevent partial imports")

    formula = create("organization", "=2+2")
    status, text, _ = admin.request("GET", "/export?format=csv")
    assert status == 200 and isinstance(text, str)
    rows = list(csv.DictReader(io.StringIO(text)))
    formula_row = next(row for row in rows if row["id"] == formula["id"])
    assert formula_row["name"].startswith("'")
    passed("CSV export neutralizes spreadsheet formulas")

    leaf = create("organization", "Disposable leaf")
    admin.ok("DELETE", "/records/" + leaf["id"], {"revision": leaf["revision"]})
    deleted = admin.ok("GET", "/records?includeDeleted=1")["items"]
    deleted_leaf = next(r for r in deleted if r["id"] == leaf["id"])
    assert deleted_leaf["deletedAt"]
    restored = admin.ok("POST", "/records/" + leaf["id"] + "/restore", {"revision": deleted_leaf["revision"]})["record"]
    assert restored["deletedAt"] is None
    passed("soft deletion and manager restore preserve record identity")

    status, _, _ = admin.request("POST", "/records", {"kind": "organization", "name": "No CSRF"}, csrf=False)
    assert status in (403, 412)
    status, _, _ = admin.request("GET", "/files/999999999")
    assert status == 404
    passed("Nextcloud CSRF and file-access controls remain enforced")

    file_id = admin.create_private_file()
    private_document = create("document", "Private Files attachment", {
        "relatedIds": [organization["id"]], "fileId": file_id,
    })
    metadata = admin.ok("GET", "/files/" + str(file_id))
    resolved_url = urllib.parse.urlparse(metadata["file"]["url"])
    assert resolved_url.scheme in ("http", "https")
    assert resolved_url.netloc == urllib.parse.urlparse(base).netloc
    status, _, _ = viewer.request("GET", "/files/" + str(file_id))
    assert status == 404
    assert all(r["id"] != private_document["id"] for r in viewer.ok("GET", "/records?kind=document")["items"])
    passed("a real private Nextcloud file requires both record and Files access")

    status, _, _ = admin.request("DELETE", "/members/admin")
    assert status in (400, 403, 409)
    status, _, _ = admin.request("POST", "/sample-data", {})
    assert status in (400, 409)
    passed("last-admin and nonempty-workspace sample guards")

    sample_workspace = admin.ok("POST", "/workspaces", {"name": "Sample " + uuid.uuid4().hex[:8]}, statuses=(200, 201))
    admin.workspace = sample_workspace.get("workspace", sample_workspace)["id"]
    seeded = admin.ok("POST", "/sample-data", {}, statuses=(200, 201))
    assert seeded["created"] > 50
    assert admin.ok("GET", "/records?limit=1000")["total"] == seeded["created"]
    passed("explicit sample loading persists the complete linked fictional dataset")

    sample_org = admin.ok("GET", "/records?kind=organization")["items"][0]
    create("document", "Portable file reference", {"relatedIds": [sample_org["id"]], "fileId": file_id})
    source_export = admin.ok("GET", "/export?format=json")["records"]
    assert all(isinstance(row["data"], dict) for row in source_export)
    assert all(isinstance(row["data"].get("customFields", {}), dict) for row in source_export)
    old_ids = {row["id"] for row in source_export}
    target_workspace = admin.ok("POST", "/workspaces", {"name": "Roundtrip " + uuid.uuid4().hex[:8]}, statuses=(200, 201))
    admin.workspace = target_workspace.get("workspace", target_workspace)["id"]
    duplicate_preview = admin.ok("POST", "/import/preview", {"records": [source_export[0], source_export[0]]})
    assert duplicate_preview["valid"] is False
    preview = admin.ok("POST", "/import/preview", {"records": source_export})
    assert preview["valid"] is True, json.dumps(preview)[:1200]
    copied = admin.ok("POST", "/import/commit", {"records": source_export, "confirmed": True}, statuses=(200, 201))
    assert copied["created"] == len(source_export)
    destination = admin.ok("GET", "/records?limit=1000")["items"]
    new_ids = {row["id"] for row in destination}
    assert old_ids.isdisjoint(new_ids)
    reference_fields = ("organizationId", "personId", "relatedId", "sourceId", "targetId", "documentId")
    for row in destination:
        for field in reference_fields:
            target = row["data"].get(field)
            if target:
                assert target in new_ids, f"Unmapped imported reference {field}"
        assert all(target in new_ids for target in row["data"].get("relatedIds", []))
        assert row["ownerId"] == "admin"
    ported_document = next(row for row in destination if row["name"] == "Portable file reference")
    assert not ported_document["data"].get("fileId")
    assert ported_document["data"]["customFields"]["sourceNextcloudFileId"] == file_id
    passed("JSON export/import remaps the complete graph and clears source-server file IDs")

    return {"suite": "native-nextcloud-http", "status": "passed", "checks": checks,
            "workspaceId": workspace_id, "count": len(checks)}


def main() -> None:
    """Start the local PHP test server and always clean up its process."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--php", default="php")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    base = f"http://127.0.0.1:{args.port}"
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([args.php, "-S", f"127.0.0.1:{args.port}", "-t", str(args.server_root)],
                                  stdout=logs, stderr=logs)
        try:
            for attempt in range(50):
                try:
                    with socket.create_connection(("127.0.0.1", args.port), timeout=.2):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("Local PHP server exited during startup")
                    time.sleep(.1)
            report = run(base, json.loads(args.credentials.read_text()))
            access_run = subprocess.run([args.php, str(Path(__file__).with_name("workspace-access.php")), str(args.server_root)], capture_output=True, text=True)
            if access_run.returncode:
                raise RuntimeError("Workspace access acceptance failed: " + access_run.stderr[-4000:])
            report["workspaceAccess"] = json.loads(access_run.stdout)
            report["serverRoot"] = str(args.server_root)
            if args.report:
                args.report.parent.mkdir(parents=True, exist_ok=True)
                args.report.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps({"status": report["status"], "checks": report["count"]}))
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
