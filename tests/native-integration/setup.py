#!/usr/bin/env python3
"""Create a fresh disposable Nextcloud 35.0.3 instance for the HTTP test suite."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import secrets
import shutil
import subprocess
import tarfile
import urllib.request
from pathlib import Path


def main() -> None:
    """Download a checksum-verified server and initialize isolated fixture accounts."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", type=Path, required=True)
    parser.add_argument("--app-dir", type=Path, required=True)
    parser.add_argument("--php", default="php")
    parser.add_argument("--version", default="35.0.3")
    parser.add_argument("--server-archive", type=Path, help="Previously downloaded official server archive")
    parser.add_argument("--server-sha256", help="Required official checksum when reusing --server-archive")
    parser.add_argument("--database", choices=("sqlite", "pgsql", "mysql"), default="sqlite")
    parser.add_argument("--db-host", default="127.0.0.1")
    parser.add_argument("--db-name", default="vansor_test")
    parser.add_argument("--db-user", default="postgres")
    parser.add_argument("--db-password-env", default="VANSOR_TEST_DB_PASSWORD")
    args = parser.parse_args()
    target = args.target.resolve()
    if target.exists() and any(target.iterdir()):
        parser.error("--target must be a new or empty disposable directory")
    if not all(c.isdigit() or c == "." for c in args.version):
        parser.error("--version must be a numeric dotted server release")
    target.mkdir(parents=True, exist_ok=True)
    filename = f"nextcloud-{args.version}.tar.bz2"
    url = "https://download.nextcloud.com/server/releases/" + filename
    archive = target / filename
    if args.server_archive:
        if not args.server_sha256 or len(args.server_sha256) != 64 or any(c not in "0123456789abcdef" for c in args.server_sha256):
            parser.error("--server-archive requires its exact official lowercase --server-sha256")
        shutil.copyfile(args.server_archive, archive)
        expected = args.server_sha256
    else:
        urllib.request.urlretrieve(url, archive)
        with urllib.request.urlopen(url + ".sha256", timeout=60) as response:
            expected = response.read().decode().split()[0]
    with archive.open("rb") as handle:
        actual = hashlib.file_digest(handle, "sha256").hexdigest()
    if actual != expected:
        raise RuntimeError("Official Nextcloud archive checksum did not match")
    with tarfile.open(archive, "r:bz2") as tar:
        tar.extractall(target, filter="data")
    server = target / "nextcloud"
    passwords = {name: secrets.token_urlsafe(24) for name in ("admin", "editor", "viewer", "outsider")}
    credentials = target / "credentials.json"
    credentials.write_text(json.dumps(passwords))
    credentials.chmod(0o600)

    def occ(*arguments: str, environment=None) -> None:
        """Run the installer without ever printing its password-bearing argument list."""
        completed = subprocess.run([args.php, "occ", *arguments], cwd=server,
                                   env=environment, capture_output=True, text=True)
        if completed.returncode:
            raise RuntimeError(completed.stdout + completed.stderr)
        print(completed.stdout.strip(), flush=True)

    install = ["maintenance:install", "--database=" + args.database,
               "--admin-user=admin", "--admin-pass=" + passwords["admin"],
               "--data-dir=" + str(target / "data")]
    if args.database != "sqlite":
        password = os.environ.get(args.db_password_env)
        if not password:
            parser.error(f"Set {args.db_password_env} for the isolated test database")
        install += ["--database-host=" + args.db_host, "--database-name=" + args.db_name,
                    "--database-user=" + args.db_user, "--database-pass=" + password]
    occ(*install)
    occ("config:system:set", "trusted_domains", "1", "--value=127.0.0.1:8765")
    occ("config:system:set", "overwrite.cli.url", "--value=http://127.0.0.1:8765")
    for user in ("editor", "viewer", "outsider"):
        environment = dict(os.environ, OC_PASS=passwords[user])
        occ("user:add", "--password-from-env", "--display-name=" + user.title() + " Test", user,
            environment=environment)
    shutil.copytree(args.app_dir.resolve(), server / "apps/vansor_relations")
    occ("app:enable", "vansor_relations")
    (target / "setup-report.json").write_text(json.dumps({
        "nextcloud": args.version, "database": args.database,
        "officialArchiveSha256": actual, "appId": "vansor_relations",
    }, indent=2) + "\n")
    print(json.dumps({"serverRoot": str(server), "credentialsFile": str(credentials)}))


if __name__ == "__main__":
    main()
