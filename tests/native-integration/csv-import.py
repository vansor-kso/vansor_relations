#!/usr/bin/env python3
"""Test the actual CSV wizard transformation against a disposable Nextcloud API.

This exercises browser-independent parsing, mapping and review logic followed by
real native preview/commit requests. It does not claim browser file-chooser QA.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import uuid

from run import Client


def mapped(fixture: str, **options) -> dict:
    """Use the same JavaScript modules that ImportDialog invokes, without a browser."""
    process = subprocess.run(
        ["node", str(Path(__file__).with_name("csv-plan.mjs"))],
        input=json.dumps({"fixture": fixture, **options}), text=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
    )
    return json.loads(process.stdout)


def run(base: str, passwords: dict) -> dict:
    """Create an isolated workspace and verify canonical data and error quarantine."""
    client = Client(base)
    client.login("admin", passwords["admin"])
    workspace = client.ok("POST", "/workspaces", {
        "name": "CSV pipeline test " + uuid.uuid4().hex[:8],
    }, statuses=(200, 201))
    client.workspace = workspace.get("workspace", workspace)["id"]
    version = client.ok("GET", "/bootstrap")["version"]
    checks = []

    def passed(name: str) -> None:
        checks.append(name)
        print("PASS", name, flush=True)

    def records() -> list:
        response = client.ok("GET", "/records?limit=1000")
        assert response["total"] == len(response["items"])
        return response["items"]

    def import_valid(plan: dict) -> dict:
        assert not plan["errors"] and not plan["globalErrors"]
        preview = client.ok("POST", "/import/preview", {"records": plan["records"]})
        assert preview["valid"], json.dumps(preview, ensure_ascii=False)
        committed = client.ok("POST", "/import/commit", {
            "records": plan["records"], "confirmed": True,
        }, statuses=(200, 201))
        assert committed["created"] == len(plan["records"])
        return committed

    assert not records()
    data = mapped("partners-semicolon.csv")
    assert data["delimiter"] == ";" and not data["mappingProblems"]
    assert data["sourceLines"] == [2, 4, 5]
    plan = data["plan"]
    assert plan["sourceCount"] == 3 and len(plan["records"]) == 6
    import_valid(plan)
    stored = records()
    assert len(stored) == 6
    organizations = {record["id"]: record for record in stored if record["kind"] == "organization"}
    locations = [record for record in stored if record["kind"] == "site"]
    assert len(organizations) == len(locations) == 3
    assert all(location["data"]["organizationId"] in organizations for location in locations)
    assert all(record["ownerId"] == "admin" for record in stored)
    passed("semicolon aliases and three source rows create six linked native records")

    harbour = next(record for record in organizations.values() if record["name"] == "Øresund Test Harbour")
    harbour_site = next(record for record in locations if record["data"]["organizationId"] == harbour["id"])
    assert harbour["data"]["customFields"]["Research focus"] == "Coastal sensing"
    assert harbour["data"]["description"] == "Fictional review organisation.\nInterested in joint trials."
    assert set(harbour["roles"]) == {"Customer", "Partner"}
    assert harbour_site["data"]["latitude"] == 55.68 and harbour_site["data"]["longitude"] == 12.57
    assert "latitude" not in harbour["data"]
    passed("Unicode, multiline notes, custom columns and decimal-comma coordinates persist")

    before = {record["id"]: record for record in stored}
    repeated = mapped("partners-semicolon.csv", existing=stored)["plan"]
    assert not repeated["records"] and not repeated["errors"]
    assert len(repeated["skipped"]) == len(repeated["duplicates"]) == 3
    assert all(row["status"] == "duplicate" for row in repeated["skipped"])
    assert {record["id"]: record for record in records()} == before
    passed("a second import defaults to skipping duplicate rows and their locations without overwrite")

    linked = mapped("linked-records.csv", existing=stored)
    assert not linked["mappingProblems"]
    assert len(linked["plan"]["records"]) == 3
    import_valid(linked["plan"])
    stored = records()
    assert len(stored) == 9
    parent = next(record for record in stored if record["name"] == "Fictional Import Research")
    person = next(record for record in stored if record["name"] == "Åsa Example")
    site = next(record for record in stored if record["name"] == "Research office")
    assert person["data"]["organizationId"] == site["data"]["organizationId"] == parent["id"]
    assert {parent["id"], person["id"], site["id"]}.isdisjoint({"fixture-org", "fixture-person", "fixture-site"})
    assert person["data"]["email"] == "asa@example.invalid"
    assert {record["id"]: record for record in stored if record["id"] in before} == before
    passed("mixed-kind source IDs remap to one canonical organisation, person and site graph")

    attention = mapped("rows-needing-attention.csv", existing=stored)
    attention_plan = attention["plan"]
    assert {error["line"] for error in attention_plan["errors"]} == {4, 6}
    assert len(attention_plan["skipped"]) == 1 and attention_plan["skipped"][0]["line"] == 3
    preview = client.ok("POST", "/import/preview", {"records": attention_plan["records"]})
    assert preview["valid"] is False
    attributed = mapped("rows-needing-attention.csv", existing=stored, serverResult=preview)
    assert {error["line"] for error in attributed["serverErrors"]} == {5}
    status, _, _ = client.request("POST", "/import/commit", {
        "records": attention_plan["records"], "confirmed": True,
    })
    assert status in (400, 422) and len(records()) == 9
    report_rows = list(csv.DictReader(io.StringIO(attributed["rejectedCsv"].lstrip("\ufeff"))))
    assert {int(row["Source line / record"]) for row in report_rows} == {3, 4, 5, 6}
    passed("local and native errors retain CSV source lines; invalid native commit remains atomic")

    excluded = {error["key"]: "Excluded after review" for error in [*attention_plan["errors"], *attributed["serverErrors"]]}
    clean = mapped("rows-needing-attention.csv", existing=stored, excluded=excluded)["plan"]
    assert len(clean["records"]) == 1 and len(clean["skipped"]) == 4
    assert clean["records"][0]["name"] == "Fictional duplicate"
    import_valid(clean)
    final = records()
    assert len(final) == 10
    assert {record["id"]: record for record in final if record["id"] in before} == before
    passed("explicit quarantine imports only the valid row after a fresh native preview")

    return {
        "suite": "native-nextcloud-csv-pipeline", "version": version,
        "status": "passed", "count": len(checks), "checks": checks,
        "runtime": {"nextcloud": "35.0.3", "docker": False, "browserFileChooserExecuted": False},
        "scope": "Actual import wizard modules followed by real authenticated Nextcloud preview/commit APIs",
        "workspaceId": client.workspace, "createdRecords": len(final),
    }


def main() -> None:
    """Read private fixture credentials and stop the temporary test server on exit."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server-root", type=Path, required=True)
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--php", default="php")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([args.php, "-S", f"127.0.0.1:{args.port}", "-t", str(args.server_root)],
                                  stdout=logs, stderr=logs)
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
            print(json.dumps({"status": result["status"], "checks": result["count"]}))
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
