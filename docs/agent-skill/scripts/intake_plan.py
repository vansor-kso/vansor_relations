#!/usr/bin/env python3
"""Plan funding discovery reconciliation without network access or record mutations.

Candidates are a JSON array with candidateId, name, sourceUrl and optional
sourceReference/roundKey. Existing data is {"records": [...], "complete": true}
from a fully paginated funding snapshot. Output proposes manual review or a
candidate create/update; it is not an import payload or proof of identity.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

MAX_BYTES = 16 * 1024 * 1024
MAX_CANDIDATES = 1000
MAX_RECORDS = 100000
TRACKING_KEYS = {"gclid", "fbclid", "msclkid"}


def load_json(path: Path):
    """Read bounded UTF-8 JSON with a useful input error."""
    if path.stat().st_size > MAX_BYTES:
        raise ValueError(f"{path.name}: exceeds {MAX_BYTES} bytes")
    return json.loads(path.read_text(encoding="utf-8-sig"))


def normalize_url(value: str) -> str:
    """Remove only fragments and recognized tracking, preserving meaningful queries."""
    if not isinstance(value, str) or not value.strip():
        return ""
    parts = urlsplit(value.strip())
    if parts.scheme not in {"http", "https"} or not parts.hostname:
        raise ValueError("sourceUrl must be an absolute HTTP(S) URL")
    if parts.username or parts.password:
        raise ValueError("sourceUrl must not include credentials")
    # Accessing port also detects invalid port strings.
    port = parts.port
    hostname = parts.hostname.lower()
    host = f"[{hostname}]" if ":" in hostname else hostname
    if port and not ((parts.scheme == "https" and port == 443) or (parts.scheme == "http" and port == 80)):
        host += f":{port}"
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
             if not k.lower().startswith("utm_") and k.lower() not in TRACKING_KEYS]
    return urlunsplit((parts.scheme, host, parts.path or "/", urlencode(query), ""))


def text_key(value) -> str:
    """Normalize surrounding and repeated spaces without changing identifier case."""
    return " ".join(str(value or "").split())


def plan(candidates: list, snapshot: dict) -> dict:
    """Build a conservative non-mutating plan with explicit coverage and ambiguity."""
    if not isinstance(candidates, list) or len(candidates) > MAX_CANDIDATES:
        raise ValueError(f"candidates must be an array of at most {MAX_CANDIDATES} items")
    if not isinstance(snapshot, dict) or not isinstance(snapshot.get("records"), list):
        raise ValueError('snapshot must contain records and explicit complete: true/false')
    if type(snapshot.get("complete")) is not bool:
        raise ValueError("snapshot.complete must be an explicit boolean")
    records = snapshot["records"]
    if len(records) > MAX_RECORDS:
        raise ValueError(f"snapshot exceeds {MAX_RECORDS} records")
    known = []
    ids = set()
    for record in records:
        if not isinstance(record, dict) or record.get("kind") != "funding":
            raise ValueError("snapshot must contain only funding record objects")
        record_id = record.get("id")
        if not isinstance(record_id, str) or not record_id or record_id in ids:
            raise ValueError("snapshot contains missing or duplicate record IDs")
        ids.add(record_id)
        data = record.get("data", {})
        if not isinstance(data, dict):
            raise ValueError(f"record {record_id}: data must be an object")
        try:
            url = normalize_url(data.get("sourceUrl", ""))
        except ValueError:
            url = ""  # An old invalid URL never becomes matching evidence.
        known.append({"id": record_id, "revision": record.get("revision"),
                      "url": url, "ref": text_key(data.get("sourceReference")),
                      "name": text_key(record.get("name")).casefold()})
    results = []
    seen_ids = set()
    seen_identities = {}
    for candidate in candidates:
        if not isinstance(candidate, dict):
            raise ValueError("every candidate must be an object")
        candidate_id = candidate.get("candidateId")
        if not isinstance(candidate_id, str) or not candidate_id or candidate_id in seen_ids:
            raise ValueError("candidates require unique non-empty candidateId strings")
        seen_ids.add(candidate_id)
        name = text_key(candidate.get("name"))
        reference = text_key(candidate.get("sourceReference"))
        result = {"candidateId": candidate_id, "name": name,
                  "roundKey": candidate.get("roundKey"), "action": "review-required",
                  "matches": [], "reasons": []}
        try:
            url = normalize_url(candidate.get("sourceUrl", ""))
        except ValueError as exc:
            result["reasons"].append(str(exc)); results.append(result); continue
        if not name or not url:
            result["reasons"].append("Need a name and a verified official source URL.")
            results.append(result); continue
        identity = (url, reference, text_key(candidate.get("roundKey")))
        if identity in seen_identities:
            result["reasons"].append(f"Repeated candidate identity; compare with {seen_identities[identity]} before any write.")
            results.append(result); continue
        seen_identities[identity] = candidate_id
        for record in known:
            reasons = []
            if url == record["url"]:
                reasons.append("same normalized source URL")
            if reference and reference == record["ref"]:
                reasons.append("same exact source reference")
            if name.casefold() == record["name"]:
                reasons.append("same name; identity not established")
            if reasons:
                result["matches"].append({"recordId": record["id"],
                                           "snapshotRevision": record["revision"], "evidence": reasons})
        exact = [match for match in result["matches"] if len([x for x in match["evidence"]
                 if x in {"same normalized source URL", "same exact source reference"}]) == 2]
        if len(result["matches"]) == 1 and len(exact) == 1:
            result["action"] = "review-update-existing"
            result["reasons"].append("URL and reference agree. Verify call/round identity, fetch current revision and merge preserved data before a PUT.")
        elif result["matches"]:
            result["reasons"].append("Possible duplicate or conflicting identity. Resolve using official call/round evidence; do not create or merge automatically.")
        elif snapshot["complete"]:
            result["action"] = "create-candidate"
            result["reasons"].append("No exact identity or name match in this snapshot. Agent must verify source identity, scope and current server state before creating.")
        else:
            result["action"] = "blocked-incomplete-snapshot"
            result["reasons"].append("Existing-record coverage is incomplete; absence cannot establish a new opportunity.")
        results.append(result)
    counts = {}
    for item in results:
        counts[item["action"]] = counts.get(item["action"], 0) + 1
    return {"schemaVersion": 1, "planOnly": True, "snapshotComplete": snapshot["complete"],
            "counts": counts, "items": results,
            "limitations": ["No network requests or app writes performed.",
                "Matching is conservative; URLs may be generic and references may be reused.",
                "A snapshot is not a lock. Existing applications, permissions and human decisions must be preserved."]}


def main(argv=None) -> int:
    """Write the plan as JSON; exit 1 for unresolved reviews, 2 for input errors."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("existing_records", type=Path)
    parser.add_argument("--output", type=Path, help="Write report here instead of stdout")
    args = parser.parse_args(argv)
    try:
        report = plan(load_json(args.candidates), load_json(args.existing_records))
        rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
        if args.output:
            args.output.write_text(rendered, encoding="utf-8")
        else:
            print(rendered, end="")
        return int(any(x["action"] in {"review-required", "blocked-incomplete-snapshot"} for x in report["items"]))
    except (OSError, ValueError, TypeError) as exc:
        print(f"intake_plan: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
