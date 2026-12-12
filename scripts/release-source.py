"""Package the complete editable source, excluding dependencies and local data."""

import argparse
import gzip
import hashlib
import io
import json
import re
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "build" / "releases"
SKIP = {".git", ".npm", "node_modules", "build", "dist", ".sites-runtime", ".docker-review", ".wrangler", "artifacts", "coverage", "__pycache__",
        ".openai", ".codex", ".agents", ".ssh", ".aws"}
SENSITIVE_NAMES = {"credentials.json", "config.php", ".netrc", ".npmrc"}
SENSITIVE_SUFFIXES = {".key", ".pem", ".p12", ".pfx", ".sqlite", ".sqlite3", ".db", ".log", ".pyc"}
# A real PEM header occupies its own line. Literal markers in security tests
# are source code, and must not prevent exporting the very checks protecting it.
PRIVATE_KEY_HEADER = re.compile(
    rb"(?m)^[ \t]*-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[ \t]*\r?$"
)


def included(path):
    """Keep source and documented evidence, never runtime secrets or local databases."""
    relative = path.relative_to(ROOT)
    if any(part in SKIP for part in relative.parts):
        return False
    if (path.name.startswith(".env") and path.name != ".env.example") or path.name.lower() in SENSITIVE_NAMES:
        return False
    if path.suffix.lower() in SENSITIVE_SUFFIXES or ".sqlite" in path.name.lower():
        return False
    if relative.as_posix() == "review/generated-assets.js":
        return False
    if relative.parts[:2] == ("nextcloud", "vansor_relations") and len(relative.parts) > 2 and relative.parts[2] in {"js", "css", "vendor"}:
        return False
    return path.is_file() and not path.is_symlink()


def write_zip(destination, files):
    """Write deterministic source bytes with portable paths and permissions."""
    with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            info = zipfile.ZipInfo("vansor-relations/" + path.relative_to(ROOT).as_posix(), (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100644 << 16)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, path.read_bytes(), compresslevel=9)


def package(format="tar.gz"):
    """Package complete source without overwriting an existing release artifact."""
    if format not in {"tar.gz", "zip"}:
        raise ValueError("Source archive format must be tar.gz or zip")
    version = json.loads((ROOT / "package.json").read_text())["version"]
    OUTPUT.mkdir(parents=True, exist_ok=True)
    destination = OUTPUT / f"vansor-relations-source-{version}.{format}"
    if destination.exists() or destination.with_name(destination.name + ".sha256").exists():
        raise ValueError("Source release outputs already exist; do not overwrite a published version")
    files = [path for path in sorted(ROOT.rglob("*")) if included(path)]
    for path in files:
        if PRIVATE_KEY_HEADER.search(path.read_bytes()):
            raise ValueError(f"Private signing material must not enter source archives: {path.relative_to(ROOT)}")
    if format == "zip":
        write_zip(destination, files)
    else:
        with destination.open("xb") as raw:
            with gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as compressed:
                with tarfile.open(fileobj=compressed, mode="w", format=tarfile.PAX_FORMAT) as archive:
                    for path in files:
                        data = path.read_bytes()
                        info = tarfile.TarInfo("vansor-relations/" + path.relative_to(ROOT).as_posix())
                        info.size = len(data)
                        info.mode = 0o644
                        info.uid = info.gid = info.mtime = 0
                        archive.addfile(info, io.BytesIO(data))
    digest = hashlib.sha256(destination.read_bytes()).hexdigest()
    with destination.with_name(destination.name + ".sha256").open("x") as checksum:
        checksum.write(f"{digest}  {destination.name}\n")
    return {"archive": str(destination), "sha256": digest, "bytes": destination.stat().st_size, "files": len(files)}


def main():
    """Create the requested source format; tar.gz remains the existing default."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--format", choices=("tar.gz", "zip"), default="tar.gz")
    print(json.dumps(package(parser.parse_args().format), indent=2))


if __name__ == "__main__":
    main()
