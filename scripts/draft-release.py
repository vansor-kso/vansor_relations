#!/usr/bin/env python3
"""Attach verified candidates to a draft GitHub release, without Store publication."""

import argparse
import base64
import hashlib
import importlib.util
import json
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VERSION = re.compile(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?")


def command(argv: list[str], *, data: bytes | None = None) -> bytes:
    """Capture verification failures without echoing artifact or credential contents."""
    result = subprocess.run(argv, input=data, capture_output=True, timeout=120)
    if result.returncode:
        raise ValueError(f"{Path(argv[0]).name} candidate verification failed (exit {result.returncode})")
    return result.stdout


def validate_candidate(directory: Path, tag: str) -> tuple[dict, list[Path]]:
    """Check the exact upload set, content hashes and both public-key signatures."""
    reports = list(directory.glob("vansor_relations-*-signed.tar.gz.json"))
    if len(reports) != 1:
        raise ValueError("Exactly one signed release report is required")
    report = json.loads(reports[0].read_text())
    version = report.get("version", "")
    source = report.get("source", {})
    if not VERSION.fullmatch(version) or tag != "v" + version or source.get("tag") != tag:
        raise ValueError("Release version, tag and report must match exactly")
    if source.get("version") != version or not re.fullmatch(r"[0-9a-f]{40}", source.get("commit", "")):
        raise ValueError("Release source provenance is incomplete")
    if source.get("prerelease") is not ("-" in version):
        raise ValueError("The reported release channel does not match the version")
    if report.get("appId") != "vansor_relations" or not all(report.get(flag) is True for flag in (
            "fileIntegritySignatureVerified", "archiveSignatureCreated", "archiveSignatureVerified")):
        raise ValueError("Release report does not verify this app and both required signatures")
    name = f"vansor_relations-{version}-signed.tar.gz"
    if report.get("archive") != name or reports[0].name != name + ".json":
        raise ValueError("Release archive filename does not match the version")
    names = {name, name + ".json", name + ".sha256", name + ".sig", "app-registration.sig", "vansor_relations.crt"}
    assets = list(directory.iterdir())
    if {asset.name for asset in assets} != names or any(asset.is_symlink() or not asset.is_file() for asset in assets):
        raise ValueError("Release directory must contain exactly the six expected regular public artifacts")
    archive = directory / name
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    if digest != report.get("sha256") or archive.stat().st_size != report.get("bytes"):
        raise ValueError("Release archive changed after verification")
    if (directory / (name + ".sha256")).read_text().strip() != f"{digest}  {name}":
        raise ValueError("Release checksum file does not describe the verified archive")
    certificate = directory / "vansor_relations.crt"
    if hashlib.sha256(certificate.read_bytes()).hexdigest() != report.get("certificateSha256"):
        raise ValueError("Release certificate changed after verification")
    subject = command(["openssl", "x509", "-in", str(certificate), "-noout", "-subject", "-nameopt", "RFC2253"]).decode()
    if re.findall(r"(?:^subject=|,)\s*CN=([^,\n]+)", subject) != ["vansor_relations"]:
        raise ValueError("Release certificate is not scoped to vansor_relations")
    command(["openssl", "x509", "-in", str(certificate), "-noout", "-checkend", "0"])
    with tempfile.TemporaryDirectory(prefix="vansor-upload-check-") as temporary_name:
        temporary = Path(temporary_name)
        public = temporary / "public.pem"
        public.write_bytes(command(["openssl", "x509", "-in", str(certificate), "-pubkey", "-noout"]))
        for signature_name, payload in ((name + ".sig", archive.read_bytes()), ("app-registration.sig", b"vansor_relations")):
            signature = temporary / "signature.bin"
            try:
                signature.write_bytes(base64.b64decode((directory / signature_name).read_text().strip(), validate=True))
            except ValueError as error:
                raise ValueError("Release signature is not valid Base64") from error
            command(["openssl", "dgst", "-sha512", "-verify", str(public), "-signature", str(signature)], data=payload)
    return report, sorted(assets)


def verify_trusted_archive(directory: Path, report: dict, nextcloud: Path, php: str) -> None:
    """Recheck the upload bytes against Nextcloud's trusted app-certificate root."""
    spec = importlib.util.spec_from_file_location("release_native", ROOT / "scripts/release-native.py")
    packager = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(packager)
    with tempfile.TemporaryDirectory(prefix="vansor-upload-integrity-") as temporary_name:
        with tarfile.open(directory / report["archive"], "r:gz") as archive:
            for member in archive.getmembers():
                parts = Path(member.name).parts
                if not parts or parts[0] != "vansor_relations" or ".." in parts or not (member.isfile() or member.isdir()):
                    raise ValueError("Release archive contains an unsafe path or unsupported file type")
            archive.extractall(temporary_name, filter="data")
        metadata = packager.validate(Path(temporary_name) / "vansor_relations", True, nextcloud, php)
        if metadata["version"] != report["version"]:
            raise ValueError("Packaged version does not match the verified release report")


def main() -> None:
    """Require verified provenance and never overwrite an existing release."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--nextcloud-root", type=Path, required=True, help="Installed disposable Nextcloud for independent upload verification")
    parser.add_argument("--php", default="php")
    parser.add_argument("--repo", help="Explicit owner/name destination; otherwise use this checkout's GitHub repository")
    args = parser.parse_args()
    report, assets = validate_candidate(args.directory, args.tag)
    verify_trusted_archive(args.directory, report, args.nextcloud_root.resolve(), args.php)
    repository = args.repo or subprocess.run(["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
                                            check=True, capture_output=True, text=True).stdout.strip()
    remote_commit = subprocess.run(["gh", "api", "repos/" + repository + "/commits/" + args.tag, "--jq", ".sha"],
                                   check=True, capture_output=True, text=True).stdout.strip()
    if remote_commit != report["source"]["commit"]:
        raise ValueError("The remote tag moved after verification; refusing to attach this candidate")
    notes = (
        f"## VANSOR Workspace {report['version']}\n\n"
        "Native Nextcloud application for stakeholders, funding, products and connected work.\n\n"
        "The attached app archive passed Nextcloud file-integrity verification and an independent archive-signature check. "
        "Review the CI run, release documentation and declared compatibility. "
        "App Store acceptance and fresh installation are recorded separately in the publication workflow reports.\n\n"
        f"Source commit: `{report['source']['commit']}`\n\n"
        f"App archive SHA256: `{report['sha256']}`\n\n"
        "Use the attached `*-signed.tar.gz` and `.sig` for the App Store. GitHub's automatic source archives are not installable app packages.\n"
    )
    with tempfile.TemporaryDirectory(prefix="vansor-release-notes-") as temporary:
        path = Path(temporary) / "notes.md"
        path.write_text(notes)
        publish = ["gh", "release", "create", args.tag, "--repo", repository, "--verify-tag", "--draft", "--title",
                   "VANSOR Workspace " + report["version"], "--notes-file", str(path)]
        if report["source"]["prerelease"]:
            publish.append("--prerelease")
        publish.extend(str(file) for file in assets)
        subprocess.run(publish, check=True)


if __name__ == "__main__":
    main()
