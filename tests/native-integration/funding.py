#!/usr/bin/env python3
"""Verify funding and priority persistence plus real Calendar and Deck round trips.

Run only against a disposable Nextcloud review. Credentials remain in a private
JSON file; test records and connected targets belong to a separate test workspace.
"""

from __future__ import annotations

import argparse
import json
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

from run import Client
from integrations import deck, make_calendar, request


def run(base: str, credentials: dict) -> dict:
    """Exercise the saved canonical records and the companion apps' public APIs."""
    client = Client(base)
    client.login("admin", credentials["admin"])
    suffix = uuid.uuid4().hex[:8]
    workspace = client.ok("POST", "/workspaces", {"name": "Funding integration " + suffix}, statuses=(201,))["workspace"]
    client.workspace = workspace["id"]
    checks = []

    def passed(name: str) -> None:
        checks.append(name)
        print("PASS", name, flush=True)

    funding = client.ok("POST", "/records", {
        "kind": "funding", "name": "Fictional research call", "data": {
            "level": "call", "amountMin": 0, "amountMax": 100000, "currency": "EUR",
            "referenceMin": 5000000, "referenceMax": 10000000,
            "latitude": 0, "longitude": 0, "locationBasis": "representative", "precision": "region",
            "sourceReference": "test/F1", "sourceData": '{"original":"preserved"}', "startAt": "2027-05-01",
            "deadlines": [
                {"id": "full", "name": "Full proposal", "dueAt": "2027-06-10", "dateStatus": "confirmed", "time": "17:00", "timezone": "Etc/GMT-1"},
                {"id": "expected", "name": "Expected opening", "dueAt": "2027-02-01", "dateStatus": "planned"},
                {"id": "rolling", "name": "Rolling review", "dueAt": None, "dateStatus": "rolling", "dateText": "No fixed deadline"},
            ],
        },
    }, statuses=(201,))["record"]
    stored = client.ok("GET", "/records")["items"]
    assert next(item for item in stored if item["id"] == funding["id"])["data"] == funding["data"]
    invalid = {**funding, "data": {"amountMin": 100, "amountMax": 1}}
    assert client.request("PUT", "/records/" + funding["id"], invalid)[0] == 422
    passed("funding ranges, source provenance and phase certainty persist through the native API")

    initiative = client.ok("POST", "/records", {"kind": "initiative", "name": "Fictional product idea", "data": {
        "initiativeType": "product", "relatedId": funding["id"], "valueScore": None, "easeScore": 0, "demandScore": 5,
        "fitScore": 4, "confidenceScore": 2, "valueAmount": 10000, "currency": "EUR", "dueAt": "2027-05-01",
    }}, statuses=(201,))["record"]
    assert initiative["data"]["valueScore"] is None and initiative["data"]["easeScore"] == 0
    weights = {"valueScore": 25, "easeScore": 15, "demandScore": 20, "fitScore": 30, "confidenceScore": 10}
    assert client.ok("PUT", "/settings", {"priorityWeights": weights})["settings"]["priorityWeights"] == weights
    assert client.request("PUT", "/settings", {"priorityWeights": {**weights, "fitScore": 31}})[0] == 422
    passed("linked priority inputs retain zero versus unknown and a validated shared rubric")

    preview = client.ok("POST", "/import/preview", {"records": [{"id": "source-funding", "kind": "funding", "name": "Import programme", "data": {"deadlineStatus": "rolling"}}, {"kind": "initiative", "name": "Import idea", "data": {"relatedId": "source-funding", "valueScore": None}}]})
    assert preview["valid"] and len(preview["rows"]) == 2
    passed("native import preview accepts linked funding and initiative records")

    uri = "funding-test-" + suffix
    calendar = make_calendar(client, "Funding integration " + suffix, uri)
    board = deck(client, "POST", "/boards", {"title": "Funding integration " + suffix, "color": "0082c9"})
    stack = deck(client, "POST", f"/boards/{board['id']}/stacks", {"title": "Preparation", "order": 0})
    client.ok("PUT", "/integrations/settings", {"calendarEnabled": True, "calendarKey": calendar["key"]})
    calendar_path = "/integrations/records/" + funding["id"] + "/calendar"
    plan = client.ok("POST", calendar_path + "/plan", {})
    assert len(plan["operations"]) == 1, "Unconfirmed phases became Calendar events"
    operation = plan["operations"][0]
    assert "DTSTART:20270610T160000Z" in operation["ics"] and "DTEND" not in operation["ics"]
    code, data, _ = request(client, "PUT", operation["url"], operation["ics"].encode(), {"Content-Type": "text/calendar", "If-None-Match": "*"})
    assert code == 201, (code, data[:300])
    code, actual, headers = request(client, "GET", operation["url"])
    etag = headers.get("ETag") or headers.get("Etag")
    assert code == 200 and etag and b"DTSTART:20270610T160000Z" in actual
    comparison = subprocess.run(["node", "--input-type=module", "-e", "import{readFileSync}from'node:fs';import{sameManagedEvent}from'./web/lib/integrations/ical.js';const x=JSON.parse(readFileSync(0,'utf8'));process.exit(sameManagedEvent(x.actual,x.expected)?0:1)"],
        input=json.dumps({"actual": actual.decode(), "expected": operation["ics"]}), text=True, cwd=Path(__file__).resolve().parents[2])
    assert comparison.returncode == 0, "Timed event cannot be recognized after a lost response"
    client.ok("POST", calendar_path + "/result", {"operationId": operation["id"], "status": "synced", "etag": etag})
    assert client.ok("POST", calendar_path + "/plan", {})["operations"] == []
    passed("real CalDAV stores the exact timed cutoff once and leaves uncertain phases unscheduled")

    funding["data"]["deadlines"].reverse()
    funding = client.ok("PUT", "/records/" + funding["id"], funding)["record"]
    reorder = client.ok("POST", calendar_path + "/plan", {})["operations"]
    assert len(reorder) <= 1 and all(item["url"] == operation["url"] for item in reorder)
    passed("editing phase order keeps the same Calendar resource and UID")

    deck_path = "/integrations/records/" + funding["id"] + "/deck"
    plan = client.ok("POST", deck_path + "/plan", {"boardId": board["id"], "stackId": stack["id"]})
    assert plan["duedate"] == "2027-06-10T16:00:00Z" and plan["startdate"] == "2027-05-01T00:00:00Z"
    card = deck(client, "POST", f"/boards/{board['id']}/stacks/{stack['id']}/cards", {"title": plan["title"], "type": "plain", "order": 0, "description": plan["description"], "startdate": plan["startdate"], "duedate": plan["duedate"]})
    assert card.get("startdate") and card.get("duedate"), "Deck did not retain both Gantt bounds"
    client.ok("POST", deck_path + "/result", {"status": "linked", "cardId": card["id"]})
    status = client.ok("GET", "/integrations/records/" + funding["id"])
    assert status["deck"]["status"] == "linked" and status["deck"]["cardId"] == card["id"]
    passed("real Deck card retains planned start, confirmed due date and canonical backlink")

    # Remove only targets made by this run; the isolated workspace remains as an audit fixture.
    assert request(client, "DELETE", f"/remote.php/dav/calendars/admin/{uri}/")[0] == 204
    deck(client, "DELETE", f"/boards/{board['id']}", expected=(200, 204))
    return {"passed": len(checks), "checks": checks, "workspaceId": workspace["id"], "testTargetsRemoved": True}


def main() -> None:
    """Keep the PHP test listener and requests in one disposable process context."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--php", required=True)
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([args.php, "-S", f"127.0.0.1:{args.port}", "-t", str(args.server_root)], stdout=logs, stderr=logs)
        try:
            for _ in range(50):
                try:
                    with socket.create_connection(("127.0.0.1", args.port), timeout=.2):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("Local PHP test server exited during startup")
                    time.sleep(.1)
            result = run(f"http://127.0.0.1:{args.port}", json.loads(args.credentials.read_text()))
            if args.report:
                args.report.write_text(json.dumps(result, indent=2) + "\n")
            print(json.dumps(result, indent=2))
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
