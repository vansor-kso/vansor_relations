#!/usr/bin/env python3
"""Stage and deterministically package the native Nextcloud application.

This command never publishes, signs, or reads signing keys. Maintainers may sign
the staged directory with Nextcloud's integrity command between prepare/archive.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP_ID = "vansor_relations"
SOURCE = ROOT / "nextcloud" / APP_ID
REQUIRED = (
    "appinfo/info.xml",
    "appinfo/routes.php",
    "lib/AppInfo/Application.php",
    "templates/main.php",
    "js/vansor_relations-main.js",
    "css/vansor_relations-main.css",
    "THIRD_PARTY_NOTICES.md",
    "resources/licenses/manifest.json",
    "resources/detail-schema.json",
)
RUNTIME_DIRS = {"appinfo", "lib", "templates", "js", "css", "img", "l10n", "resources", "assets", "docs"}
RUNTIME_FILES = {"LICENSE", "LICENSE.md", "COPYING", "README.md", "CHANGELOG.md", "THIRD_PARTY_NOTICES.md"}
VERSION = re.compile(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?")
MAX_ARCHIVE_BYTES = 20_000_000
MAX_INFO_BYTES = 512 * 1024


def validate_notices(stage: Path) -> list[str]:
    """Require complete license texts tied to the exact compiled native assets."""
    manifest_path = stage / "resources/licenses/manifest.json"
    if not manifest_path.is_file():
        return ["Dependency notice manifest missing; run npm run build:native before packaging"]
    try:
        manifest = json.loads(manifest_path.read_text())
    except (ValueError, OSError) as error:
        return [f"Dependency notice manifest cannot be read: {error}"]
    errors = []
    packages = manifest.get("packages", [])
    names = {package.get("name") for package in packages}
    # Vite can remove Vue's re-export wrapper while retaining @vue/runtime-dom.
    if not {"@nextcloud/vue", "leaflet"}.issubset(names) or not ({"vue", "@vue/runtime-dom"} & names):
        errors.append("Dependency notices must include Vue's runtime, Nextcloud Vue and Leaflet")
    if manifest.get("schemaVersion") != 1 or manifest.get("generatedBy") != "scripts/native-notices.mjs":
        errors.append("Dependency notice manifest has an unsupported schema or generator")
    asset_paths = {entry.get("path") for entry in manifest.get("assets", [])}
    if not {"js/vansor_relations-main.js", "css/vansor_relations-main.css"}.issubset(asset_paths):
        errors.append("Dependency notice manifest must be bound to both compiled native JavaScript and CSS")
    entries = list(manifest.get("assets", []))
    for package in packages:
        if not package.get("license") or not any(item.get("fullLicense") for item in package.get("files", [])):
            errors.append(f"Full license text missing for bundled dependency {package.get('name', 'unknown')}")
        entries.extend(package.get("files", []))
    for entry in entries:
        relative = Path(entry.get("path", ""))
        if relative.is_absolute() or ".." in relative.parts or not relative.parts:
            errors.append("Unsafe path in dependency notice manifest")
            continue
        file = stage / relative
        if not file.is_file() or file.stat().st_size != entry.get("bytes"):
            errors.append(f"Missing or changed licensed asset: {relative}")
        elif hashlib.sha256(file.read_bytes()).hexdigest() != entry.get("sha256"):
            errors.append(f"Stale dependency notices or changed license text: {relative}; rebuild native assets")
    return errors


def verify_signature(stage: Path, nextcloud: Path | None, php: str = "php") -> None:
    """Use Nextcloud's forced integrity check, including its trusted certificate root."""
    if nextcloud is None or not (nextcloud / "occ").is_file():
        raise ValueError("Signed packaging requires --nextcloud-root pointing to an installed Nextcloud server")
    result = subprocess.run([php, str(nextcloud / "occ"), "integrity:check-app", APP_ID,
                             "--path", str(stage.resolve())], cwd=nextcloud,
                            capture_output=True, text=True, timeout=120)
    if result.returncode:
        raise ValueError("Nextcloud rejected the staged file signature: " + (result.stdout + result.stderr).strip())


def validate(stage: Path, require_signature: bool = False,
             nextcloud: Path | None = None, php: str = "php") -> dict:
    """Reject incomplete, unsafe, or incorrectly identified release trees."""
    errors = []
    for relative in REQUIRED:
        path = stage / relative
        if not path.is_file() or path.stat().st_size == 0:
            errors.append(f"Missing or empty runtime file: {relative}")
    if not any((stage / name).is_file() for name in ("LICENSE", "LICENSE.md", "COPYING")):
        errors.append("A full application license must ship in the archive")
    errors.extend(validate_notices(stage))
    for path in stage.rglob("*"):
        if path.is_symlink():
            errors.append(f"Symlinks are not allowed in release archives: {path.relative_to(stage)}")
        if not path.is_file() and not path.is_dir() and not path.is_symlink():
            errors.append(f"Only regular files and directories may ship: {path.relative_to(stage)}")
        if path.is_file() and (path.suffix.lower() in {".key", ".pem", ".sqlite", ".db"}
                               or path.name.startswith(".env") or path.name in {"config.php", "credentials.json"}):
            errors.append(f"Sensitive/unexpected file in release: {path.relative_to(stage)}")
    info_path = stage / "appinfo/info.xml"
    info_too_large = info_path.is_file() and info_path.stat().st_size >= MAX_INFO_BYTES
    if info_too_large:
        errors.append("info.xml must be smaller than the App Store's 512 KiB limit")
    info = ET.parse(info_path).getroot() if info_path.is_file() and not info_too_large else ET.Element("info")
    if info.findtext("id") != APP_ID:
        errors.append("info.xml id must be vansor_relations")
    version = info.findtext("version", "")
    if not VERSION.fullmatch(version):
        errors.append("info.xml must contain a SemVer release without build metadata")
    dependency = info.find("dependencies/nextcloud")
    if dependency is None or not dependency.get("min-version") or not dependency.get("max-version"):
        errors.append("Declare a bounded Nextcloud compatibility range")
    has_signature = (stage / "appinfo/signature.json").is_file()
    if require_signature and not has_signature:
        errors.append("Signed archive requested but appinfo/signature.json is missing")
    if errors:
        raise ValueError("\n".join(errors))
    if require_signature:
        verify_signature(stage, nextcloud, php)
    return {"appId": APP_ID, "version": version, "fileIntegritySignaturePresent": has_signature,
            "fileIntegritySignatureVerified": require_signature}


def prepare(stage: Path) -> None:
    """Copy only runtime files and dependency licenses into an empty staging tree."""
    if stage.exists() and any(stage.iterdir()):
        raise ValueError(f"Staging directory is not empty: {stage}; choose a fresh path")
    stage.mkdir(parents=True, exist_ok=True)
    for path in SOURCE.iterdir():
        if path.name in RUNTIME_DIRS and path.is_dir():
            shutil.copytree(path, stage / path.name, symlinks=True)
        elif path.name in RUNTIME_FILES and path.is_file():
            shutil.copy2(path, stage / path.name)
    # A previous signature must never appear to validate newly built assets.
    (stage / "appinfo/signature.json").unlink(missing_ok=True)
    validate(stage)


def archive(stage: Path, destination: Path, signed: bool,
            nextcloud: Path | None = None, php: str = "php") -> dict:
    """Write stable archive bytes plus checksum and an explicit signing-status report."""
    metadata = validate(stage, signed, nextcloud, php)
    suffix = "signed" if signed else "unsigned"
    destination.mkdir(parents=True, exist_ok=True)
    path = destination / f"{APP_ID}-{metadata['version']}-{suffix}.tar.gz"
    outputs = [path, path.with_name(path.name + ".sha256"), path.with_name(path.name + ".json")]
    if any(output.exists() or output.is_symlink() for output in outputs):
        raise ValueError("Release outputs already exist; choose a new output directory instead of replacing artifact bytes")
    with path.open("xb") as raw:
        with gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode="w", format=tarfile.PAX_FORMAT) as tar:
                for item in [stage, *sorted(stage.rglob("*"))]:
                    relative = Path(APP_ID) / item.relative_to(stage)
                    entry = tarfile.TarInfo(relative.as_posix())
                    entry.uid = entry.gid = entry.mtime = 0
                    entry.uname = entry.gname = ""
                    if item.is_dir():
                        entry.type = tarfile.DIRTYPE
                        entry.mode = 0o755
                        tar.addfile(entry)
                    else:
                        data = item.read_bytes()
                        entry.mode = 0o644
                        entry.size = len(data)
                        tar.addfile(entry, io.BytesIO(data))
    if path.stat().st_size > MAX_ARCHIVE_BYTES:
        path.unlink()
        raise ValueError("Release archive exceeds the App Store's 20 MB limit")
    # Verify the actual packaged bytes, not just the original staging folder.
    if signed:
        with tempfile.TemporaryDirectory(prefix="vansor-verify-") as temporary:
            with tarfile.open(path, "r:gz") as packed:
                packed.extractall(temporary, filter="data")
            validate(Path(temporary) / APP_ID, True, nextcloud, php)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    with outputs[1].open("x", encoding="utf-8") as checksum:
        checksum.write(f"{digest}  {path.name}\n")
    report = {
        **metadata,
        "archive": path.name,
        "sha256": digest,
        "bytes": path.stat().st_size,
        "files": sum(p.is_file() for p in stage.rglob("*")),
        "distributionStatus": "signed-candidate" if signed else "unsigned-review-build",
        "appStorePublished": False,
        "archiveSignatureCreated": False,
    }
    with outputs[2].open("x", encoding="utf-8") as manifest:
        manifest.write(json.dumps(report, indent=2) + "\n")
    return report


def main() -> None:
    """Support one-step unsigned packaging and a separate controlled signing workflow."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("pack", "prepare", "archive", "check"), nargs="?", default="pack")
    parser.add_argument("--stage", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts")
    parser.add_argument("--signed", action="store_true", help="Require an existing file-integrity signature; does not sign")
    parser.add_argument("--nextcloud-root", type=Path, help="Installed Nextcloud used to verify a signed release")
    parser.add_argument("--php", default="php", help="PHP executable for Nextcloud integrity verification")
    args = parser.parse_args()
    if args.action == "pack":
        if args.signed:
            parser.error("Use prepare, Nextcloud integrity:sign-app, then archive --signed")
        with tempfile.TemporaryDirectory(prefix="vansor-release-") as temporary:
            stage = Path(temporary) / APP_ID
            prepare(stage)
            print(json.dumps(archive(stage, args.output, False), indent=2))
        return
    if args.stage is None:
        parser.error("--stage is required for prepare/archive/check")
    if args.action == "prepare":
        prepare(args.stage)
        print(json.dumps({"stage": str(args.stage), **validate(args.stage)}, indent=2))
    elif args.action == "archive":
        print(json.dumps(archive(args.stage, args.output, args.signed, args.nextcloud_root, args.php), indent=2))
    else:
        print(json.dumps(validate(args.stage, args.signed, args.nextcloud_root, args.php), indent=2))


if __name__ == "__main__":
    main()
