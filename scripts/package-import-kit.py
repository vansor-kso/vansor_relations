#!/usr/bin/env python3
"""Package the public import guides and fictional templates with stable ZIP metadata."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def build_archive(root: Path) -> dict:
    """Include only the contract's named templates and guides, never runtime data."""
    source = root / "docs" / "import-templates"
    contract = json.loads((source / "import-contract.json").read_text())
    version = contract["appVersion"]
    # Keep historical prerelease names and use the full version for stable kits.
    suffix = version.split("-", 1)[1].replace(".", "") if "-" in version else version
    if not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*", suffix):
        raise ValueError("The app version is not a valid archive suffix.")
    basename = f"vansor-agent-import-kit-{suffix}"
    destination = root / "docs" / "downloads" / f"{basename}.zip"
    destination.parent.mkdir(parents=True, exist_ok=True)
    filenames = [f"{kind}-{mode}.csv" for kind in contract["kinds"] for mode in ("starter", "full")]
    filenames += ["linked-example.csv", "field-dictionary.csv", "agent-instructions.md", "import-contract.json"]
    files = {f"import-templates/{name}": (source / name).read_bytes() for name in filenames}
    files["AGENT_IMPORT.md"] = (root / "docs" / "AGENT_IMPORT.md").read_bytes()
    files["README.md"] = readme(version).encode("utf-8")
    with ZipFile(destination, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, contents in sorted(files.items()):
            entry = ZipInfo(f"{basename}/{name}", date_time=(2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, contents, compress_type=ZIP_DEFLATED, compresslevel=9)
    return {"archive": str(destination.relative_to(root)), "files": len(files),
            "bytes": destination.stat().st_size, "sha256": hashlib.sha256(destination.read_bytes()).hexdigest()}


def readme(version: str) -> str:
    """Explain the kit without implying that examples are real company information."""
    return f"""# Relations agent import kit

App version: **{version}**

Use this kit to prepare records for the native Nextcloud Relations app. All examples
are fictional. The kit contains no private workspace data or credentials.

## Start here

1. Read [the import guide](AGENT_IMPORT.md).
2. Choose a `*-starter.csv` file in [import-templates](import-templates). For every
   supported kind, a corresponding `*-full.csv` provides all supported columns.
3. Give an analyst or agent [these instructions](import-templates/agent-instructions.md)
   and [the JSON field contract](import-templates/import-contract.json).
4. Replace the examples with sourced information. Save Excel sheets as **CSV UTF-8**.
5. In Relations, open Import, check the columns, review the records and confirm.

The [field dictionary](import-templates/field-dictionary.csv) describes column names
and types. The [linked example](import-templates/linked-example.csv) demonstrates
stakeholders, a product, funding, work, documents and several named dates together.

## Contents

- 28 CSV templates: starter and full versions for 14 record kinds.
- One self-contained linked example CSV.
- A spreadsheet field dictionary and machine-readable JSON contract.
- Agent instructions, the detailed import guide and this README.

The Map, Overview, Gantt, Priorities and Mindmap use the same canonical records;
import each item once. Unknown estimates stay blank. Imported IDs link the batch
and are remapped by the server; they are not update keys. Imports create new records,
review duplicates and do not overwrite existing records.

For workspace-specific required custom fields, download a fresh field contract
from that workspace's Import dialog. This portable kit has no workspace settings.
Use the app's JSON export for complete business-record transfers. The limited CSV
export is not a full-fidelity transfer or a Nextcloud backup.
"""


if __name__ == "__main__":
    print(json.dumps(build_archive(Path(__file__).resolve().parents[1]), indent=2))
