#!/usr/bin/env python3
"""Package the local map icons and fictional review matrix as a deterministic ZIP."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path, PurePosixPath


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs/downloads/vansor-map-icons-alpha10.zip"
FIXED_TIMESTAMP = (2026, 12, 7, 0, 0, 0)
SVG_NS = "{http://www.w3.org/2000/svg}"


def icon_definitions() -> dict:
    """Use the app's exact SVG and palette functions without browser execution."""
    source = """
import {MARKER_ICONS,MARKER_COLORS,markerIconSvg,downloadMarkerSvg} from './web/lib/map/icons.js';
const icons=MARKER_ICONS.map(({id,label})=>({id,label,svg:markerIconSvg(id)+'\\n'}));
const badges=icons.flatMap(icon=>MARKER_COLORS.map(color=>({
  path:`icons/coloured/${icon.id}/${color.id}.svg`,svg:downloadMarkerSvg(icon.id,color.id),
})));
process.stdout.write(JSON.stringify({icons,colours:MARKER_COLORS,badges}));
"""
    result = subprocess.run(
        ["node", "--input-type=module", "-e", source],
        cwd=ROOT, check=True, capture_output=True, text=True,
    )
    return json.loads(result.stdout)


def validate_svg(contents: bytes) -> None:
    """Reject non-SVG, executable nodes and any external resource references."""
    root = ET.fromstring(contents)
    if root.tag != SVG_NS + "svg" or "viewBox" not in root.attrib:
        raise ValueError("An icon must be a complete SVG with a view box.")
    allowed = {"svg", "g", "path", "circle", "rect", "text", "title", "desc"}
    for element in root.iter():
        if not element.tag.startswith(SVG_NS) or element.tag[len(SVG_NS):] not in allowed:
            raise ValueError(f"Unsupported SVG node: {element.tag}")
        for key, value in element.attrib.items():
            local = key.split("}")[-1].lower()
            if local.startswith("on") or local in {"href", "src"} or "url(" in value.lower():
                raise ValueError(f"Executable or external SVG attribute: {key}")


def validate_fixture(contents: bytes, definitions: dict) -> int:
    """Check every icon/colour pair without importing or modifying a workspace."""
    rows = list(csv.DictReader(io.StringIO(contents.decode("utf-8-sig"))))
    expected = {(icon["id"], color["id"]) for icon in definitions["icons"] for color in definitions["colours"]}
    actual = {(row["mapIcon"], row["mapColor"]) for row in rows}
    if len(rows) != len(expected) or actual != expected:
        raise ValueError("The review CSV must contain every icon/colour pair exactly once.")
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("Review source IDs must be unique.")
    for row in rows:
        if not row["name"].startswith("Review demo ·") or "Fictional" not in row["description"]:
            raise ValueError("Every review stakeholder must be explicitly fictional.")
        if not (-90 <= float(row["latitude"]) <= 90 and -180 <= float(row["longitude"]) <= 180):
            raise ValueError("Review coordinates must be valid.")
    return len(rows)


def validate_render_data(files: dict[str, bytes], definitions: dict) -> None:
    """Match every coloured badge and gallery cell to the original path and palette."""
    paths = {}
    for icon in definitions["icons"]:
        root = ET.fromstring(files[f"icons/monochrome/{icon['id']}.svg"])
        if root.attrib.get("viewBox") != "0 0 24 24" or root.attrib.get("stroke") != "currentColor":
            raise ValueError("A source icon lost its scalable monochrome definition.")
        paths[icon["id"]] = root.find(SVG_NS + "path").attrib["d"]
    expected = [(icon, color) for icon in definitions["icons"] for color in definitions["colours"]]
    for icon, color in expected:
        root = ET.fromstring(files[f"icons/coloured/{icon['id']}/{color['id']}.svg"])
        circle = root.find(SVG_NS + "circle")
        glyph = root.find(SVG_NS + "g")
        if (root.attrib.get("viewBox") != "0 0 36 36"
                or circle.attrib.get("fill") != color["background"]
                or circle.attrib.get("stroke") != color["border"]
                or glyph.attrib.get("stroke") != color["foreground"]
                or glyph.find(SVG_NS + "path").attrib["d"] != paths[icon["id"]]):
            raise ValueError("A coloured badge differs from the app's selected icon and palette.")
    gallery = ET.fromstring(files["marker-icon-gallery.svg"])
    cells = [group for group in gallery.iter(SVG_NS + "g") if group.find(SVG_NS + "circle") is not None]
    if len(cells) != len(expected):
        raise ValueError("The gallery must display all 160 combinations.")
    for cell, (icon, color) in zip(cells, expected, strict=True):
        glyph = cell.find(SVG_NS + "g")
        if (cell.find(SVG_NS + "circle").attrib.get("fill") != color["background"]
                or glyph.attrib.get("stroke") != color["foreground"]
                or glyph.find(SVG_NS + "path").attrib["d"] != paths[icon["id"]]):
            raise ValueError("The gallery differs from the exported symbol or palette.")


def archive_bytes(files: dict[str, bytes]) -> bytes:
    """Write stable relative paths, permissions, timestamps and file ordering."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, contents in sorted(files.items()):
            path = PurePosixPath(name)
            if path.is_absolute() or ".." in path.parts or "\\" in name or name != str(path):
                raise ValueError(f"Unsafe archive member path: {name}")
            info = zipfile.ZipInfo(name, date_time=FIXED_TIMESTAMP)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, contents, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    return buffer.getvalue()


def main() -> None:
    """Validate the public deliverable and emit a small, reproducible integrity report."""
    definitions = icon_definitions()
    if len(definitions["icons"]) != 20 or len(definitions["colours"]) != 8:
        raise ValueError("Expected the approved 20-symbol, eight-colour library.")
    files = {
        "README.md": (ROOT / "docs/downloads/vansor-map-icons-README.md").read_bytes(),
        "LICENSE": (ROOT / "LICENSE").read_bytes(),
        "marker-icon-gallery.svg": (ROOT / "docs/marker-icon-gallery.svg").read_bytes(),
        "marker-gallery.csv": (ROOT / "tests/fixtures/map/marker-gallery.csv").read_bytes(),
    }
    for icon in definitions["icons"]:
        contents = icon["svg"].encode("utf-8")
        if contents != (ROOT / f"nextcloud/vansor_relations/img/map/{icon['id']}.svg").read_bytes():
            raise ValueError("Regenerate the native SVG assets before packaging.")
        files[f"icons/monochrome/{icon['id']}.svg"] = contents
    for badge in definitions["badges"]:
        files[badge["path"]] = badge["svg"].encode("utf-8")
    for name, contents in files.items():
        if name.endswith(".svg"):
            validate_svg(contents)
    validate_render_data(files, definitions)
    row_count = validate_fixture(files["marker-gallery.csv"], definitions)
    manifest = {
        "name": "VANSOR Relations map icon kit", "version": "0.1.1",
        "license": "AGPL-3.0-or-later", "iconCount": 20, "colourCount": 8,
        "colouredBadgeCount": 160, "fictionalCsvRows": row_count, "generatedImportRecords": row_count * 2,
        "icons": [{"id": icon["id"], "label": icon["label"]} for icon in definitions["icons"]],
        "colours": definitions["colours"],
        "files": {name: {"bytes": len(value), "sha256": hashlib.sha256(value).hexdigest()} for name, value in sorted(files.items())},
    }
    files["manifest.json"] = (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")
    data = archive_bytes(files)
    if data != archive_bytes(files):
        raise ValueError("Archive generation was not deterministic.")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if archive.testzip() is not None or len(archive.namelist()) != len(files):
            raise ValueError("ZIP integrity validation failed.")
        for name, contents in files.items():
            if archive.read(name) != contents:
                raise ValueError(f"Archive contents changed: {name}")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(data)
    report = {"archive": str(OUTPUT.relative_to(ROOT)), "files": len(files), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "status": "passed", "svgFiles": sum(name.endswith(".svg") for name in files), "fixtureRows": row_count}
    OUTPUT.with_suffix(".json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
