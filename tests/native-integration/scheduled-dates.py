#!/usr/bin/env python3
"""Exercise several customer/proposal dates through the real native Calendar adapter."""

from __future__ import annotations

import importlib.util
import uuid
from pathlib import Path

from run import Client
from integrations import make_calendar, request

spec = importlib.util.spec_from_file_location("calendar_exchange", Path(__file__).with_name("calendar-exchange.py"))
exchange = importlib.util.module_from_spec(spec)
spec.loader.exec_module(exchange)


def date_row(identifier, label, due_at, **extra):
    """Use explicit identities and fictional titles; notes never belong in the Calendar summary."""
    return {"id": identifier, "label": label, "dueAt": due_at, "category": "other", "notes": "Internal fixture notes", "completed": False, **extra}


def current_record(client, identifier):
    """Fetch the latest revision after a Calendar pull before editing again."""
    return next(item for item in client.ok("GET", "/records")["items"] if item["id"] == identifier)


def links(client, identifier):
    """Index connected resources by their stable named-date key, not list position."""
    events = client.ok("GET", f"/integrations/records/{identifier}/calendar/exchange")["events"]
    return {item["deadlineId"]: item for item in events}


def run(base, credentials):
    """Verify same-day identity, precise time, both directions, privacy and scoped removal."""
    client = Client(base)
    client.login("admin", credentials["admin"])
    workspace = client.ok("POST", "/workspaces", {"name": "Named dates tests " + uuid.uuid4().hex[:8]}, statuses=(201,))["workspace"]
    client.workspace = workspace["id"]
    version = client.ok("GET", "/bootstrap")["version"]
    uri = "named-dates-" + uuid.uuid4().hex[:8]
    calendar = make_calendar(client, "Named dates isolated test " + uri, uri)
    prefix = f"/remote.php/dav/calendars/admin/{uri}/"
    client.ok("PUT", "/integrations/settings", {"calendarEnabled": True, "calendarKey": calendar["key"]})
    checks = []
    created = []

    def passed(name):
        checks.append({"name": name, "passed": True})
        print("PASS", name, flush=True)

    def create(kind, name, data):
        value = client.ok("POST", "/records", {"kind": kind, "name": name, "data": data}, statuses=(201,))["record"]
        created.append(value["id"])
        return value

    try:
        invalid = date_row("duplicate", "Invalid identity", "2027-01-15")
        assert client.request("POST", "/records", {"kind": "organization", "name": "Invalid dates", "data": {"scheduledDates": [invalid, invalid]}})[0] == 422
        invalid["dueAt"] = "2027-01-15T17:00"
        assert client.request("POST", "/records", {"kind": "organization", "name": "Invalid time", "data": {"scheduledDates": [invalid]}})[0] == 422
        passed("native API rejects duplicate named-date IDs and ambiguous timestamp input")

        customer = create("organization", "Fictional date customer", {"nextReviewAt": "2027-04-01", "scheduledDates": [
            date_row("discovery", "Discovery meeting", "2027-01-15", category="meeting"),
            date_row("decision", "Customer decision", "2027-01-15", category="decision"),
            date_row("precise", "Precise cutoff", "2027-01-01T00:30:00+01:00", category="proposal"),
        ]})
        assert exchange.adapter(client, "sync", recordId=customer["id"])["status"] == "synced"
        customer_links = links(client, customer["id"])
        assert set(customer_links) == {"nextReviewAt", "scheduled:discovery", "scheduled:decision", "scheduled:precise"}
        originals = {key: exchange.read_event(client, item["url"]) for key, item in customer_links.items()}
        assert "DTSTART:20261231T233000Z" in originals["scheduled:precise"]["ics"]
        assert "DTSTART;VALUE=DATE:20270115" in originals["scheduled:discovery"]["ics"]
        assert not any("Internal fixture notes" in item["ics"] for item in originals.values())
        assert len({item["url"] for item in customer_links.values()}) == 4
        passed("customer dates create distinct same-day and timed Calendar events alongside its existing review date")

        proposal = create("opportunity", "Fictional proposal", {"organizationId": customer["id"], "stage": "proposal", "expectedCloseAt": "2027-03-01", "scheduledDates": [
            date_row("outline", "Proposal outline", "2027-01-20", category="proposal"),
            date_row("submission", "Proposal submission", "2027-02-01T17:00:00+01:00", category="proposal"),
        ]})
        assert exchange.adapter(client, "sync", recordId=proposal["id"])["status"] == "synced"
        proposal_links = links(client, proposal["id"])
        assert set(proposal_links) == {"expectedCloseAt", "scheduled:outline", "scheduled:submission"}
        assert "DTSTART:20270201T160000Z" in exchange.read_event(client, proposal_links["scheduled:submission"]["url"])["ics"]
        passed("proposal dates create their own Calendar entries without replacing the expected-close date")

        customer["data"]["scheduledDates"].reverse()
        customer["data"]["scheduledDates"][0]["label"] = "Renamed precise cutoff"
        customer = client.ok("PUT", "/records/" + customer["id"], customer)["record"]
        assert exchange.adapter(client, "sync", recordId=customer["id"])["status"] == "synced"
        assert {key: item["url"] for key, item in links(client, customer["id"]).items()} == {key: item["url"] for key, item in customer_links.items()}
        assert "Renamed precise cutoff" in exchange.read_event(client, customer_links["scheduled:precise"]["url"])["ics"]
        passed("renaming and reordering named dates updates the original events without changing their identities")

        discovery = exchange.read_event(client, customer_links["scheduled:discovery"]["url"])
        changed = discovery["ics"].replace("DTSTART;VALUE=DATE:20270115", "DTSTART;VALUE=DATE:20270116").replace("DTEND;VALUE=DATE:20270116", "DTEND;VALUE=DATE:20270117")
        exchange.put_event(client, discovery["url"], changed, discovery["etag"])
        # A separate row may be changed locally at the same time without a false conflict.
        next(item for item in customer["data"]["scheduledDates"] if item["id"] == "decision")["dueAt"] = "2027-01-18"
        client.ok("PUT", "/records/" + customer["id"], customer)
        merged = exchange.adapter(client, "sync", recordId=customer["id"])
        assert merged["status"] == "synced" and merged["changed"]
        customer = merged["record"]
        dates = {item["id"]: item for item in customer["data"]["scheduledDates"]}
        assert dates["discovery"]["dueAt"] == "2027-01-16" and dates["decision"]["dueAt"] == "2027-01-18"
        assert dates["precise"]["dueAt"] == "2027-01-01T00:30:00+01:00"
        assert "DTSTART;VALUE=DATE:20270118" in exchange.read_event(client, customer_links["scheduled:decision"]["url"])["ics"]
        assert client.ok("POST", f"/integrations/records/{customer['id']}/calendar/plan", {})["operations"] == []
        passed("Calendar moves update the correct reordered row and merge independent changes to another date")

        submission = exchange.read_event(client, proposal_links["scheduled:submission"]["url"])
        exchange.put_event(client, submission["url"], submission["ics"].replace("DTSTART:20270201T160000Z", "DTSTART:20270202T163000Z"), submission["etag"])
        pulled = exchange.adapter(client, "sync", recordId=proposal["id"])
        assert pulled["changed"] and pulled["status"] == "synced"
        proposal = pulled["record"]
        assert next(item for item in proposal["data"]["scheduledDates"] if item["id"] == "submission")["dueAt"] == "2027-02-02T16:30:00+00:00"
        assert proposal["data"]["expectedCloseAt"] == "2027-03-01" and proposal["data"]["organizationId"] == customer["id"]
        passed("a precise Calendar edit updates only its connected proposal date and preserves business context")

        next(item for item in customer["data"]["scheduledDates"] if item["id"] == "decision")["completed"] = True
        customer = client.ok("PUT", "/records/" + customer["id"], customer)["record"]
        exchange.adapter(client, "sync", recordId=customer["id"])
        assert "SUMMARY:Completed:" in exchange.read_event(client, customer_links["scheduled:decision"]["url"])["ics"]
        assert "SUMMARY:Completed:" not in exchange.read_event(client, customer_links["scheduled:discovery"]["url"])["ics"]
        customer["visibility"] = "restricted"
        customer = client.ok("PUT", "/records/" + customer["id"], customer)["record"]
        exchange.adapter(client, "sync", recordId=customer["id"])
        for item in customer_links.values():
            text = exchange.read_event(client, item["url"])["ics"]
            assert "Fictional date customer" not in text and "Discovery meeting" not in text and "Renamed precise cutoff" not in text
            assert "Private Relations deadline" in text
        passed("date completion affects only that event and restricted records redact all named-date labels")

        unrelated_url = prefix + "unrelated.ics"
        unrelated = exchange.put_event(client, unrelated_url, exchange.event("unrelated-" + uuid.uuid4().hex + "@example.invalid"))
        removed = customer_links["scheduled:discovery"]["url"]
        customer["data"]["scheduledDates"] = [item for item in customer["data"]["scheduledDates"] if item["id"] != "discovery"]
        client.ok("PUT", "/records/" + customer["id"], customer)
        assert exchange.adapter(client, "sync", recordId=customer["id"])["status"] == "synced"
        assert exchange.read_event(client, removed)["missing"]
        assert len(links(client, customer["id"])) == 3 and len(links(client, proposal["id"])) == 3
        assert exchange.read_event(client, unrelated_url) == unrelated
        passed("removing one named date removes only its owned event and preserves other record events and unrelated Calendar entries")

        for identifier in [customer["id"], proposal["id"]]:
            assert exchange.adapter(client, "sync", recordId=identifier)["status"] == "synced"
            assert exchange.adapter(client, "sync", recordId=identifier)["status"] == "synced"
            assert client.ok("POST", f"/integrations/records/{identifier}/calendar/plan", {})["operations"] == []
        passed("repeated synchronization settles with no duplicate events or unnecessary Calendar writes")
    finally:
        status, body, _ = request(client, "DELETE", prefix)
        assert status == 204, f"Isolated Calendar cleanup returned {status}: {body[:500]!r}"
        for identifier in reversed(created):
            saved = current_record(client, identifier)
            client.ok("DELETE", "/records/" + identifier, {"revision": saved["revision"]})

    return {"version": version, "suite": "native-named-dates-calendar", "passed": len(checks), "failed": 0,
            "checks": checks, "actualJavaScriptAdapter": True, "isolatedWorkspace": True,
            "calendarRemoved": True, "recordsSoftDeleted": True, "productionAccessed": False}


if __name__ == "__main__":
    # Reuse the proven disposable-listener lifecycle and credential-safe CLI.
    exchange.run = run
    exchange.main()
