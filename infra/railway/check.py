#!/usr/bin/env python3
"""Validate Railway review files and fail-closed startup guards without deployment."""

import argparse
import configparser
import json
import os
import subprocess
from pathlib import Path


def main() -> None:
    """Use a local PHP CLI to check syntax and representative runtime settings."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--php", default="php")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    for path in sorted((root / "docker").glob("railway-*.php")):
        subprocess.run([args.php, "-l", str(path)], check=True)
    for path in sorted((root / "docker").glob("railway-*.sh")):
        subprocess.run(["sh", "-n", str(path)], check=True)
    for path in (root / "infra/railway").glob("*.json"):
        json.loads(path.read_text(encoding="utf-8"))
    supervisor = configparser.ConfigParser()
    supervisor.read(root / "docker/railway-supervisord.conf")
    assert supervisor["program:apache2"]["command"] == "apache2-foreground"
    assert supervisor["program:cron"]["command"] == "/cron.sh"
    environment = dict(os.environ,
        NEXTCLOUD_ADMIN_USER="vansor-review-admin", NEXTCLOUD_ADMIN_PASSWORD="A" * 43,
        POSTGRES_HOST="postgres.railway.internal:5432", POSTGRES_DB="nextcloud",
        POSTGRES_USER="nextcloud", POSTGRES_PASSWORD="B" * 43,
        RAILWAY_PUBLIC_DOMAIN="review.example.invalid",
        RAILWAY_VOLUME_MOUNT_PATH="/var/www/html", PORT="80",
        VANSOR_RAILWAY_TRUSTED_PROXIES="",
    )
    command = [args.php, str(root / "docker/railway-validate.php")]
    result = subprocess.run(command, env=environment, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    cases = [
        ("NEXTCLOUD_ADMIN_PASSWORD", ""), ("POSTGRES_PASSWORD", "short"),
        ("RAILWAY_VOLUME_MOUNT_PATH", "/tmp"), ("PORT", "8080"),
        ("POSTGRES_HOST", "cloud.example.invalid:5432"),
        ("RAILWAY_PUBLIC_DOMAIN", "https://review.example.invalid"),
        ("VANSOR_RAILWAY_TRUSTED_PROXIES", "0.0.0.0/0"),
    ]
    for name, value in cases:
        invalid = dict(environment)
        invalid[name] = value
        result = subprocess.run(command, env=invalid, capture_output=True, text=True)
        assert result.returncode != 0, name
        assert environment["NEXTCLOUD_ADMIN_PASSWORD"] not in result.stderr
        assert environment["POSTGRES_PASSWORD"] not in result.stderr
    print("PASS: file syntax, supervisor commands, valid startup settings and 7 fail-closed guard cases.")
    print("No Railway account, build, deployment or billing operation was performed.")


if __name__ == "__main__":
    main()
