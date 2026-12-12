#!/usr/bin/env python3
"""Create a trusted signed candidate; never register or publish an App Store app.

APP_PRIVATE_KEY and APP_PUBLIC_CRT are read only inside this process. Secret files
are temporary, mode 0600, outside the source checkout and never copied to outputs.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_script(name: str):
    """Load a neighboring release helper without invoking its command-line entry."""
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def command(argv: list[str], *, data: bytes | None = None, cwd: Path | None = None) -> bytes:
    """Capture subprocess output so a failing signer never echoes secret material."""
    result = subprocess.run(argv, input=data, cwd=cwd, capture_output=True, timeout=180)
    if result.returncode:
        raise ValueError(f"{Path(argv[0]).name} verification/signing failed (exit {result.returncode})")
    return result.stdout


def check_key_and_certificate(key: Path, certificate: Path) -> bytes:
    """Require an unexpired app-specific RSA certificate and its matching key."""
    subject = command(["openssl", "x509", "-in", str(certificate), "-noout", "-subject", "-nameopt", "RFC2253"]).decode()
    common_names = re.findall(r"(?:^subject=|,)\s*CN=([^,\n]+)", subject)
    if common_names != ["vansor_relations"]:
        raise ValueError("Certificate CN must be exactly vansor_relations")
    command(["openssl", "x509", "-in", str(certificate), "-noout", "-checkend", "0"])
    public = command(["openssl", "x509", "-in", str(certificate), "-pubkey", "-noout"])
    expected = command(["openssl", "pkey", "-in", str(key), "-pubout"])
    if public != expected:
        raise ValueError("APP_PRIVATE_KEY does not match APP_PUBLIC_CRT")
    return public


def sign_bytes(data: bytes, key: Path, public: Path, temporary: Path) -> str:
    """Return a Base64 SHA512/RSA signature only after independently verifying it."""
    signature = command(["openssl", "dgst", "-sha512", "-sign", str(key)], data=data)
    signature_path = temporary / "verification.sig"
    signature_path.write_bytes(signature)
    command(["openssl", "dgst", "-sha512", "-verify", str(public), "-signature", str(signature_path)], data=data)
    return base64.b64encode(signature).decode("ascii")


def secret_value(name: str) -> str:
    """Read an environment secret or a GitLab File variable without logging it."""
    inline, file_name = os.environ.get(name, ""), os.environ.get(name + "_FILE", "")
    if inline and file_name:
        raise ValueError(f"Configure only {name} or {name}_FILE, not both")
    if file_name:
        try:
            with Path(file_name).open('rb') as handle:
                data = handle.read(64 * 1024 + 1)
            if len(data) > 64 * 1024:
                raise ValueError("Signing secret file is too large")
            return data.decode("utf-8")
        except (OSError, UnicodeError):
            raise ValueError(f"Unable to read {name}_FILE") from None
    return inline


def sign_release(tag: str, nextcloud: Path, output: Path, php: str = "php") -> dict:
    """Build both required signatures using a Nextcloud-issued certificate."""
    metadata = load_script("release-preflight").preflight(tag)
    if not (nextcloud / "occ").is_file():
        raise ValueError("--nextcloud-root must identify an installed disposable Nextcloud server")
    key_text, certificate_text = secret_value("APP_PRIVATE_KEY"), secret_value("APP_PUBLIC_CRT")
    if not key_text.strip() or not certificate_text.strip():
        raise ValueError("APP_PRIVATE_KEY and the Nextcloud-issued APP_PUBLIC_CRT are required; no unsigned fallback")
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use a new empty --output directory; release artifacts are never overwritten")
    packager = load_script("release-native")
    with tempfile.TemporaryDirectory(prefix="vansor-sign-") as temporary_name:
        temporary = Path(temporary_name)
        key, certificate, public = (temporary / name for name in ("app.key", "app.crt", "public.pem"))
        for path, contents in ((key, key_text), (certificate, certificate_text)):
            descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            with os.fdopen(descriptor, "w") as handle:
                handle.write(contents.strip() + "\n")
        public.write_bytes(check_key_and_certificate(key, certificate))
        stage = temporary / "vansor_relations"
        packager.prepare(stage)
        command([php, str(nextcloud / "occ"), "integrity:sign-app", "--path", str(stage),
                 "--privateKey", str(key), "--certificate", str(certificate)], cwd=nextcloud)
        # This checks the certificate chain against Nextcloud's real bundled root.
        report = packager.archive(stage, output, True, nextcloud, php)
        archive = output / report["archive"]
        archive.with_name(archive.name + ".sig").write_text(sign_bytes(archive.read_bytes(), key, public, temporary) + "\n")
        (output / "app-registration.sig").write_text(sign_bytes(b"vansor_relations", key, public, temporary) + "\n")
        (output / "vansor_relations.crt").write_bytes(certificate.read_bytes())
        report.update({"source": metadata, "archiveSignatureCreated": True, "archiveSignatureVerified": True,
                       "certificateSha256": hashlib.sha256(certificate.read_bytes()).hexdigest(),
                       "distributionStatus": "trusted-signed-candidate", "appStorePublished": False})
        archive.with_name(archive.name + ".json").write_text(json.dumps(report, indent=2) + "\n")
    return report


def main() -> None:
    """Read nonsecret release options and expose only public verification metadata."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--nextcloud-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--php", default="php")
    args = parser.parse_args()
    print(json.dumps(sign_release(args.tag, args.nextcloud_root.resolve(), args.output.resolve(), args.php), indent=2))


if __name__ == "__main__":
    main()
