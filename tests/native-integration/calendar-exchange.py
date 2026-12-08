#!/usr/bin/env python3
"""Verify Calendar round trips through real native APIs in a new disposable workspace."""

from __future__ import annotations

import argparse
import json
import urllib.parse
import uuid
import socket
import subprocess
import tempfile
import time
import importlib.util
import hashlib
from pathlib import Path

from run import Client
from integrations import make_calendar, request, deck


def adapter(client, action, **parameters):
    """Pass test-session credentials through stdin to the actual browser adapter."""
    jar = next(handler.cookiejar for handler in client.http.handlers if hasattr(handler, "cookiejar"))
    cookie = "; ".join(f"{item.name}={item.value}" for item in jar)
    payload = dict(base=client.base, token=client.token, cookie=cookie, workspace=client.workspace, action=action, **parameters)
    result = subprocess.run(["node", "tests/native-integration/calendar-adapter.mjs"], input=json.dumps(payload), text=True, capture_output=True, cwd=Path(__file__).resolve().parents[2], timeout=90)
    assert result.stdout, "Calendar adapter did not return a result"
    output = json.loads(result.stdout)
    assert output["ok"], f"Calendar adapter failed: {output.get('error')}"
    if parameters.get("failCalendarPut"):
        assert output["injected"], "The intended conditional-write failure was not exercised"
    return output["result"]


def read_event(client, url):
    """Retain the exact version returned by the real CalDAV endpoint."""
    status, data, headers = request(client, "GET", url)
    if status == 404:
        return {"url": url, "missing": True}
    assert status == 200, (status, data[:300])
    return {"url": url, "ics": data.decode(), "etag": headers.get("ETag") or headers.get("Etag")}


def put_event(client, url, ics, etag=None):
    """Use conditional writes exactly as the browser adapter does."""
    headers = {"Content-Type": "text/calendar", **({"If-Match": etag} if etag else {"If-None-Match": "*"})}
    status, data, _ = request(client, "PUT", url, ics.encode(), headers)
    assert status in (201, 204), (status, data[:500])
    return read_event(client, url)


def reconcile(client, record_id, direction="auto"):
    """Read all linked resources before applying one reconciliation pass."""
    base = f"/integrations/records/{record_id}/calendar"
    linked = client.ok("GET", base + "/exchange")
    events = [read_event(client, item["url"]) for item in linked["events"]]
    return client.ok("POST", base + "/reconcile", {"events": events, "direction": direction})


def write_planned(client, record_id, acknowledge=True):
    """Execute a planned batch and optionally simulate a response lost before acknowledgement."""
    base = f"/integrations/records/{record_id}/calendar"
    plan = client.ok("POST", base + "/plan", {})
    for operation in plan["operations"]:
        assert operation["method"] == "PUT", "This suite never deletes a Calendar event."
        actual = put_event(client, operation["url"], operation["ics"], operation.get("etag"))
        if acknowledge:
            client.ok("POST", base + "/result", {"operationId": operation["id"], "status": "synced", "etag": actual["etag"]})
    return plan


def event(uid, extra=""):
    """Create a fictional timed fixture, never a real person's invitation."""
    return ("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//VANSOR Test//EN\r\nBEGIN:VEVENT\r\n"
            f"UID:{uid}\r\nDTSTAMP:20261207T090000Z\r\nDTSTART;TZID=Europe/Copenhagen:20270115T100000\r\n"
            "DTEND;TZID=Europe/Copenhagen:20270115T113000\r\nSUMMARY:Fictional partner meeting\r\n"
            f"DESCRIPTION:Test proposal\r\nCATEGORIES:Research,Partner\r\n{extra}END:VEVENT\r\nEND:VCALENDAR\r\n")


def calendar_period_checks(client, calendar, prefix, uid, passed):
    """Use local midnight, a DST-short day and all-day dates through the real browser adapter."""
    def timed(uri, start, end):
        value = event(uri + uid).replace("20270115T100000", start).replace("20270115T113000", end)
        put_event(client, prefix + uri + ".ics", value)

    def all_day(uri, start, end):
        value = event(uri + uid).replace("DTSTART;TZID=Europe/Copenhagen:20270115T100000", "DTSTART;VALUE=DATE:" + start)
        value = value.replace("DTEND;TZID=Europe/Copenhagen:20270115T113000", "DTEND;VALUE=DATE:" + end)
        put_event(client, prefix + uri + ".ics", value)

    def browse(day, timezone):
        return adapter(client, "browse", calendarKey=calendar["key"], **{"from": day, "to": day, "timezone": timezone})["items"]

    timed("midnight", "20270115T003000", "20270115T004500")
    timed("next-midnight", "20270116T003000", "20270116T004500")
    january = {item["uri"] for item in browse("2027-01-15", "Europe/Copenhagen")}
    assert "midnight.ics" in january and "next-midnight.ics" not in january
    passed("Calendar browsing includes local midnight and excludes the next local day")

    timed("dst-early", "20270328T003000", "20270328T004500")
    timed("dst-late", "20270328T233000", "20270328T234500")
    timed("dst-next-day", "20270329T003000", "20270329T004500")
    all_day("dst-all-day", "20270328", "20270329")
    all_day("dst-previous-date", "20270327", "20270328")
    all_day("dst-next-date", "20270329", "20270330")
    dst = browse("2027-03-28", "Europe/Copenhagen")
    dates = {item["uri"]: item for item in dst}
    assert {"dst-early.ics", "dst-late.ics", "dst-all-day.ics"}.issubset(dates)
    assert not {"dst-next-day.ics", "dst-previous-date.ics", "dst-next-date.ics"}.intersection(dates)
    assert dates["dst-all-day.ics"]["start"] == "2027-03-28" and dates["dst-all-day.ics"]["allDay"]
    passed("inclusive Calendar periods follow the DST day and preserve all-day dates")

    western = {item["uri"] for item in browse("2027-03-28", "America/New_York")}
    assert "dst-all-day.ics" in western and "dst-next-date.ics" not in western and "dst-previous-date.ics" not in western
    query = urllib.parse.urlencode({"calendarKey": calendar["key"], "from": "2027-01-15", "to": "2027-01-15", "timezone": "Not/A_Timezone"})
    assert client.request("GET", "/integrations/calendar/events?" + query)[0] == 422
    passed("all-day dates stay fixed west of UTC and invalid timezone input is rejected")


def run(base, credentials):
    """Prove identity, conditional concurrency, ACL and deadline mapping on real Nextcloud."""
    client = Client(base)
    client.login("admin", credentials["admin"])
    workspace = client.ok("POST", "/workspaces", {"name": "Calendar exchange tests " + uuid.uuid4().hex[:8]}, statuses=(201,))["workspace"]
    client.workspace = workspace["id"]
    app_version = client.ok("GET", "/bootstrap")["version"]
    calendar_uri = "calendar-exchange-" + uuid.uuid4().hex[:8]
    calendar = make_calendar(client, "Calendar exchange test " + calendar_uri, calendar_uri)
    prefix = f"/remote.php/dav/calendars/admin/{calendar_uri}/"
    uid = "exchange-" + uuid.uuid4().hex + "@example.invalid"
    url = prefix + "meeting.ics"
    actual = put_event(client, url, event(uid))
    checks = []

    def passed(name):
        checks.append({"name": name, "passed": True})
        print("PASS", name, flush=True)

    query = urllib.parse.urlencode({"calendarKey": calendar["key"], "from": "2027-01-01", "to": "2027-12-31"})
    listed = client.ok("GET", "/integrations/calendar/events?" + query)
    assert any(item["url"] == url for item in listed["items"])
    passed("principal-scoped event browse returns the exact CalDAV resource")
    calendar_period_checks(client, calendar, prefix, uid, passed)
    stakeholder = client.ok("POST", "/records", {"kind": "organization", "name": "Fictional connected partner", "data": {}}, statuses=(201,))["record"]
    payload = {"calendarKey": calendar["key"], "uri": "meeting.ics", "ics": actual["ics"], "etag": actual["etag"], "relatedId": stakeholder["id"]}
    selected_event = next(item for item in listed["items"] if item["url"] == url)
    imported = adapter(client, "import", event=selected_event, options={"relatedId": stakeholder["id"]})
    task = imported["record"]
    assert task["kind"] == "task" and task["visibility"] == "restricted" and task["data"]["relatedId"] == stakeholder["id"]
    assert task["data"]["dueAt"] == "2027-01-15T10:00:00+01:00" and task["tags"] == ["Partner", "Research"]
    again = client.ok("POST", "/integrations/calendar/import", payload)
    assert not again["created"] and again["record"]["id"] == task["id"]
    assert write_planned(client, task["id"])["operations"] == []
    passed("import preserves time tags stakeholder link and reuses the event without duplicates")

    recovery_url = prefix + "recovery.ics"
    recovery = put_event(client, recovery_url, event("recovery-" + uid))
    identity = hashlib.sha256(("admin/" + workspace["id"] + recovery_url).encode()).hexdigest()
    orphan = client.ok("POST", "/records", {"kind": "task", "name": "Fictional interrupted import", "data": {"customFields": {"calendarSource": identity}}}, statuses=(201,))["record"]
    count_before = client.ok("GET", "/records?kind=task")["total"]
    recovered = client.ok("POST", "/integrations/calendar/import", {"calendarKey": calendar["key"], "uri": "recovery.ics", "ics": recovery["ics"], "etag": recovery["etag"]})
    assert not recovered["created"] and recovered["record"]["id"] == orphan["id"]
    assert client.ok("GET", "/records?kind=task")["total"] == count_before
    passed("a durable source identity recovers an import interrupted after task creation")

    task["name"] = "Fictional meeting from Relations"
    task["data"]["dueAt"] = "2027-01-20T13:00:00Z"
    task["data"]["startAt"] = "2027-01-20T13:00:00Z"
    task["data"]["endAt"] = "2027-01-20T14:00:00Z"
    task["tags"] = ["Application"]
    task = client.ok("PUT", "/records/" + task["id"], task)["record"]
    assert not reconcile(client, task["id"])["changed"]
    assert len(write_planned(client, task["id"])["operations"]) == 1
    current = read_event(client, url)
    assert "SUMMARY:Fictional meeting from Relations" in current["ics"] and "DTSTART;TZID=Europe/Copenhagen:20270120T140000" in current["ics"]
    assert "CATEGORIES:Application" in current["ics"] and f"UID:{uid}" in current["ics"]
    passed("Relations edits update the original Calendar event with its timezone UID and tags")

    changed = current["ics"].replace("Fictional meeting from Relations", "Fictional meeting from Calendar").replace("20270120T140000", "20270121T150000").replace("20270120T150000", "20270121T160000")
    put_event(client, url, changed, current["etag"])
    pulled = reconcile(client, task["id"])
    task = pulled["record"]
    assert pulled["changed"] and task["name"] == "Fictional meeting from Calendar" and task["data"]["dueAt"] == "2027-01-21T15:00:00+01:00"
    assert write_planned(client, task["id"])["operations"] == []
    passed("Calendar edits pull into the same task and settle without an echo write")

    task["name"] = "Fictional local conflict"
    task = client.ok("PUT", "/records/" + task["id"], task)["record"]
    current = read_event(client, url)
    put_event(client, url, current["ics"].replace("Fictional meeting from Calendar", "Fictional remote conflict"), current["etag"])
    conflict = reconcile(client, task["id"])
    assert conflict["status"] == "conflict" and not conflict["changed"]
    assert write_planned(client, task["id"])["operations"] == []
    resolved = reconcile(client, task["id"], "pull")
    task = resolved["record"]
    assert task["name"] == "Fictional remote conflict" and resolved["changed"]
    passed("simultaneous changes stop without overwriting and explicit Calendar resolution succeeds")

    task["name"] = "Fictional lost-response update"
    task = client.ok("PUT", "/records/" + task["id"], task)["record"]
    reconcile(client, task["id"])
    write_planned(client, task["id"], acknowledge=False)
    recovered = reconcile(client, task["id"])
    assert recovered["status"] == "synced" and not recovered["changed"]
    assert write_planned(client, task["id"])["operations"] == []
    passed("a successful write with a lost acknowledgement is recovered idempotently")

    bridge_spec = importlib.util.spec_from_file_location("deck_exchange", Path(__file__).with_name("deck-exchange.py"))
    bridge = importlib.util.module_from_spec(bridge_spec); bridge_spec.loader.exec_module(bridge)
    board = deck(client, "POST", "/boards", {"title": "Calendar and Deck exchange " + uuid.uuid4().hex[:8], "color": "0082c9"})
    stack = deck(client, "POST", f"/boards/{board['id']}/stacks", {"title": "Plan", "order": 0})
    connected = bridge.adapter(client, "connect", recordId=task["id"], boardId=board["id"], stackId=stack["id"])
    card_path = f"/boards/{board['id']}/stacks/{stack['id']}/cards/{connected['connection']['cardId']}"
    card = deck(client, "GET", card_path)
    deck(client, "PUT", card_path, {"title": card["title"], "type": "plain", "owner": "admin", "description": card["description"], "order": 0,
        "duedate": "2027-01-25T14:00:00Z", "startdate": card["startdate"]})
    deck_result = bridge.adapter(client, "sync", recordId=task["id"])
    assert deck_result["changed"]
    retained = reconcile(client, task["id"])
    assert retained["changed"] and retained["record"]["data"]["endAt"] == "2027-01-25T15:00:00+00:00"
    write_planned(client, task["id"])
    current = read_event(client, url)
    assert "DTSTART;TZID=Europe/Copenhagen:20270125T150000" in current["ics"] and "DTEND;TZID=Europe/Copenhagen:20270125T160000" in current["ics"]
    bridge.adapter(client, "sync", recordId=task["id"])
    assert reconcile(client, task["id"])["status"] == "synced"
    passed("Deck deadline changes round-trip through Relations into Calendar while retaining event duration")
    deck(client, "DELETE", f"/boards/{board['id']}", expected=(200, 204))

    task = next(item for item in client.ok("GET", "/records?kind=task")["items"] if item["id"] == task["id"])
    before_disconnect = read_event(client, url)
    for _ in range(2):
        assert client.ok("POST", f"/integrations/records/{task['id']}/calendar/disconnect", {"revision": task["revision"]})["status"] == "disconnected"
    disconnected = client.ok("GET", f"/integrations/records/{task['id']}/calendar/exchange")
    assert disconnected["events"] == [] and disconnected["suppressed"] and disconnected["reconnectAvailable"]
    assert adapter(client, "sync", recordId=task["id"])["status"] == "disconnected"
    assert write_planned(client, task["id"])["operations"] == []
    assert read_event(client, url) == before_disconnect
    for _ in range(2):
        client.ok("POST", f"/integrations/records/{task['id']}/calendar/reconnect", {"revision": task["revision"]})
    resumed = client.ok("GET", f"/integrations/records/{task['id']}/calendar/exchange")
    assert len(resumed["events"]) == 1 and resumed["events"][0]["url"] == url and not resumed["suppressed"]
    assert adapter(client, "sync", recordId=task["id"])["status"] == "synced"
    assert read_event(client, url) == before_disconnect
    passed("disconnect and reconnect are idempotent and preserve the original event without automatic recreation")

    client.ok("PUT", "/integrations/settings", {"calendarEnabled": True, "calendarKey": calendar["key"]})
    funding = client.ok("POST", "/records", {"kind": "funding", "name": "Fictional grant", "data": {"deadlines": [{"id": "full", "name": "Full proposal", "dueAt": "2027-06-10", "dateStatus": "confirmed", "time": "17:00", "timezone": "Europe/Copenhagen"}]}}, statuses=(201,))["record"]
    write_planned(client, funding["id"])
    link = client.ok("GET", f"/integrations/records/{funding['id']}/calendar/exchange")["events"][0]
    current = read_event(client, link["url"])
    put_event(client, link["url"], current["ics"].replace("DTSTART:20270610T150000Z", "DTSTART:20270611T163000Z"), current["etag"])
    pulled = reconcile(client, funding["id"])
    phase = pulled["record"]["data"]["deadlines"][0]
    assert phase["id"] == "full" and phase["dueAt"] == "2027-06-11" and phase["time"] == "18:30"
    assert write_planned(client, funding["id"])["operations"] == []
    passed("moving a generated funding event updates its original phase and cutoff zone")

    dual = client.ok("POST", "/records", {"kind": "funding", "name": "Fictional two-phase recovery", "data": {"deadlines": [
        {"id": "early", "name": "Outline", "dueAt": "2027-07-10", "dateStatus": "confirmed"},
        {"id": "late", "name": "Full proposal", "dueAt": "2027-07-20", "dateStatus": "confirmed"},
    ]}}, statuses=(201,))["record"]
    assert adapter(client, "sync", recordId=dual["id"])["status"] == "synced"
    dual_links = client.ok("GET", f"/integrations/records/{dual['id']}/calendar/exchange")["events"]
    late_link = next(item for item in dual_links if item["deadlineId"] == "funding.late")
    late = read_event(client, late_link["url"])
    put_event(client, late_link["url"], late["ics"].replace("DTSTART;VALUE=DATE:20270720", "DTSTART;VALUE=DATE:20270721").replace("DTEND;VALUE=DATE:20270721", "DTEND;VALUE=DATE:20270722"), late["etag"])
    dual["data"]["deadlines"][0]["dueAt"] = "2027-07-11"
    client.ok("PUT", "/records/" + dual["id"], dual)
    partial = adapter(client, "sync", recordId=dual["id"], failCalendarPut=True)
    assert partial["status"] == "error" and partial["changed"] and partial["record"]["data"]["deadlines"][1]["dueAt"] == "2027-07-21"
    settled = adapter(client, "sync", recordId=dual["id"])
    assert settled["status"] == "synced" and not settled["changed"]
    persisted = next(item for item in client.ok("GET", "/records?kind=funding")["items"] if item["id"] == dual["id"])
    assert persisted["data"]["deadlines"][0]["dueAt"] == "2027-07-11"
    passed("the real adapter returns committed Calendar pulls after an outbound failure and retries safely")

    series_url = prefix + "series.ics"
    recurring = put_event(client, series_url, event("series-" + uid, "RRULE:FREQ=WEEKLY\r\n"))
    code, _, _ = client.request("POST", "/integrations/calendar/import", {"calendarKey": calendar["key"], "uri": "series.ics", "ics": recurring["ics"], "etag": recurring["etag"]})
    assert code == 422
    passed("recurring events are rejected instead of flattening their series")
    code, _, _ = client.request("POST", "/integrations/calendar/import", payload, csrf=False)
    assert code in (403, 412)
    code, _, _ = client.request("GET", "/integrations/calendar/events?" + urllib.parse.urlencode({"calendarKey": "unavailable", "from": "2027-01-01", "to": "2027-12-31"}))
    assert code == 403
    passed("CSRF and current calendar permissions protect exchange endpoints")

    shared_user = "viewer" if "viewer" in credentials else "vansor-review"
    share_xml = ('<oc:share xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><oc:set>'
                 f'<d:href>principal:principals/users/{shared_user}</d:href><oc:read-write/></oc:set></oc:share>').encode()
    share_status, share_body, _ = request(client, "POST", prefix, share_xml, {"Content-Type": "application/xml"})
    assert share_status in (200, 204), (share_status, share_body[:300])
    shared = Client(base); shared.login(shared_user, credentials[shared_user]); shared.workspace = workspace["id"]
    client.ok("POST", "/members", {"userId": shared_user, "role": "editor"}, statuses=(200, 201))
    shared_calendar = next(item for item in shared.ok("GET", "/integrations/calendars")["items"] if item["key"] == calendar["key"] and item["shared"])
    shared_query = urllib.parse.urlencode({"calendarKey": shared_calendar["key"], "from": "2027-01-01", "to": "2027-12-31"})
    shared_item = next(item for item in shared.ok("GET", "/integrations/calendar/events?" + shared_query)["items"] if item["uid"] == uid)
    assert f"/calendars/{shared_user}/" in shared_item["url"]
    shared_actual = read_event(shared, shared_item["url"])
    shared_task = shared.ok("POST", "/integrations/calendar/import", {"calendarKey": shared_calendar["key"], "uri": shared_item["uri"], "ics": shared_actual["ics"], "etag": shared_actual["etag"]})["record"]
    assert shared_task["ownerId"] == shared_user
    assert shared.request("GET", f"/integrations/records/{task['id']}/calendar/exchange")[0] == 404
    passed("writable shared calendars use the current user's mount and keep private task access isolated")

    assert request(client, "DELETE", prefix)[0] == 204
    return {"suite": "native-calendar-exchange", "version": app_version, "passed": len(checks), "failed": 0, "checks": checks, "isolatedWorkspace": True, "testTargetsRemoved": True, "productionAccessed": False}


def main():
    """Keep the PHP listener and its requests in one disposable native test process."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--php", required=True)
    parser.add_argument("--port", type=int, default=8769)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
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
                        raise RuntimeError("The disposable PHP test listener exited")
                    time.sleep(.1)
            report = run(f"http://127.0.0.1:{args.port}", json.loads(args.credentials.read_text()))
            args.report.write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps({"passed": report["passed"], "failed": report["failed"]}))
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
