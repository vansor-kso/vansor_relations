"""Generate neutral fictional records for optional demonstration and regression checks."""

import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "shared" / "sample-organizations.json"


def identifier(key):
    """Return a stable identifier that can be remapped per workspace on import."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"vansor-relations-demo:{key}"))


def record(key, kind, name, data, **extra):
    """Create a deterministic example using only safe fictional information."""
    return {
        "id": identifier(key), "kind": kind, "name": name,
        "roles": [], "status": "active", "priority": "normal",
        "ownerId": "sample", "ownerName": "Workspace owner",
        "visibility": "workspace", "allowedUserIds": [], "tags": [],
        "data": data, **extra,
    }


def generate():
    """Keep organisations, people, locations and work as separate linked records."""
    output = []
    for index, item in enumerate(json.loads(SOURCE.read_text())):
        key = item["id"]
        org_id = identifier(f"org-{key}")
        role = item["type"]
        roles = [role]
        if "Shareholder" in item["roles"]:
            roles.append("Shareholder")
        if "Supplier" in item["roles"]:
            roles.append("Supplier")
        output.append(record(f"org-{key}", "organization", item["name"], {
            "industry": item["sector"], "region": item["region"],
            "technologies": item["tech"].split(" · "), "description": item["note"],
            "website": "", "email": item["email"], "phone": "",
            "verifiedAt": item["last"], "legalName": item["name"],
        }, roles=roles, priority=item["priority"].lower(), tags=item["tech"].split(" · ") + [item["region"]]))
        if item["email"]:
            output.append(record(f"person-{key}", "person", item["contact"].replace(" (fictional)", ""), {
                "organizationId": org_id, "jobTitle": item["title"], "email": item["email"],
                "language": "English", "preferredChannel": "email", "description": "Fictional example person. Do not contact.",
            }, roles=["Primary contact"]))
            output.append(record(f"relationship-{key}", "relationship", f"{item['contact'].split(' (')[0]} · {item['name']}", {
                "sourceId": identifier(f"person-{key}"), "targetId": org_id,
                "relationshipType": "works at", "startAt": "2026-01-01", "influence": "high",
                "description": "Fictional employment relationship, editable independently from the contact.",
            }))
        if item["lat"] is not None:
            output.append(record(f"site-{key}", "site", f"{item['name']} · {item['city']}", {
                "organizationId": org_id, "city": item["city"], "country": item["country"],
                "region": item["region"], "latitude": item["lat"], "longitude": item["lon"],
                "locationType": "Office", "precision": "city", "verifiedAt": "2026-12-01",
                "description": "Approximate city location for a fictional organisation.",
            }))
        output.append(record(f"task-{key}", "task", item["next"], {
            "relatedId": org_id, "dueAt": item["due"], "completedAt": None,
            "description": "Review example. Assign a real owner before using operationally.",
        }, status="open", priority=item["priority"].lower()))
        if item["last"]:
            output.append(record(f"interaction-{key}", "interaction", f"Introduction · {item['name']}", {
                "relatedIds": [org_id], "occurredAt": item["last"] + "T10:00:00Z",
                "channel": "meeting", "completed": True, "summary": item["note"],
                "outcome": "Requirements discussed", "nextStep": item["next"],
            }))
        if item["value"]:
            stage = {"Pilot": "negotiation", "Qualified": "qualified", "Proposal": "proposal"}[item["stage"]]
            output.append(record(f"opportunity-{key}", "opportunity", f"{item['name']} · example project", {
                "organizationId": org_id, "stage": stage, "amount": item["value"],
                "currency": item["currency"], "probability": {"qualified": 25, "proposal": 50, "negotiation": 70}[stage],
                "expectedCloseAt": "2027-03-31", "nextStep": item["next"],
                "description": "Synthetic amounts for testing the tool; no actual business forecast is represented.",
            }, status="open", priority=item["priority"].lower()))
    output.append(record("site-r01-secondary", "site", "Example organisation 01 · secondary site", {
        "organizationId": identifier("org-r01"), "city": "Example secondary location", "country": "Example country", "region": "Demonstration",
        "latitude": 36.2, "longitude": -17.8, "locationType": "Operating site", "precision": "city",
        "description": "A second site for the same organisation. Map pins and organisation totals differ.",
    }))
    output.extend([
        record("project-1", "project", "Example organisation 01 · service trial", {
            "relatedIds": [identifier("org-r01"), identifier("org-r02")], "startAt": "2026-12-01", "endAt": "2027-03-31",
            "description": "Fictional pilot joining a customer and a technology partner.",
            "milestones": [{"name": "Requirements confirmed", "dueAt": "2026-12-10", "done": False}, {"name": "Integration review", "dueAt": "2027-01-15", "done": False}],
        }, status="active", priority="high"),
        record("project-2", "project", "Example organisations · shared project scope", {
            "relatedIds": [identifier("org-r05"), identifier("org-r10")], "startAt": "2026-12-15", "endAt": "2027-06-30",
            "description": "Fictional research planning across multiple institutions.",
        }),
        record("agreement-1", "agreement", "Example organisation 02 · collaboration agreement", {
            "organizationId": identifier("org-r02"), "agreementType": "Partnership", "startAt": "2026-06-01",
            "endAt": "2027-05-31", "renewalAt": "2027-05-31", "noticeDays": 90,
            "description": "Example only. Store the executed document in Nextcloud Files.",
        }),
        record("agreement-2", "agreement", "Example organisation 01 · trial terms", {
            "organizationId": identifier("org-r01"), "agreementType": "Pilot", "startAt": "2026-12-01",
            "endAt": "2027-03-31", "noticeDays": 30, "amount": 1000, "currency": "EUR",
            "description": "Fictional draft terms for review, not a real contract.",
        }, status="draft"),
        record("document-1", "document", "Example organisation 01 · requirements reference", {
            "relatedIds": [identifier("org-r01")], "documentType": "Requirements", "fileId": None, "url": "",
            "description": "Reference placeholder. Link an actual document in the native Nextcloud app.",
        }, status="draft"),
        record("view-1", "view", "Priority partners", {
            "viewType": "map", "filters": {"role": "Partner", "priority": "high"},
        }),
    ])
    (ROOT / "shared" / "sample-records.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")
    print(f"Generated {len(output)} fictional records.")


if __name__ == "__main__":
    generate()
