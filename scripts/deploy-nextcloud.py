#!/usr/bin/env python3
"""Preflight or update only VANSOR Workspace on a configured protected AIO runner."""

from __future__ import annotations

import argparse
import json
import os
import signal
from pathlib import Path

from deployment.config import DeploymentError, load_config, load_password, require
from deployment.receipts import archive_manifest, read_json, validate_receipts
from deployment.workflow import deploy, preflight


def interrupted(*_) -> None:
    """Keep the durable journal when CI cancels an uncertain backup/update."""
    raise DeploymentError("Deployment was interrupted; inspect the durable host journal before retrying")


def main() -> None:
    """Keep deployment configuration, passwords, backup contents and private logs out of artifacts."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=os.environ.get("VANSOR_DEPLOY_CONFIG_FILE"))
    parser.add_argument("--password-file", type=Path, default=os.environ.get("VANSOR_DEPLOY_HEALTH_PASSWORD_FILE"))
    parser.add_argument("--publication-report", type=Path)
    parser.add_argument("--store-report", type=Path)
    parser.add_argument("--upgrade-report", type=Path)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--expected-version")
    parser.add_argument("--reconcile-only", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    result = {"status": "failed", "phase": "configuration", "productionMutations": False}
    try:
        require(args.config is not None and args.password_file is not None,
                "Configure VANSOR_DEPLOY_CONFIG_FILE and VANSOR_DEPLOY_HEALTH_PASSWORD_FILE")
        config, password = load_config(args.config), load_password(args.password_file)
        if args.preflight_only:
            require(not args.reconcile_only and args.expected_version is not None,
                    "Preflight requires --expected-version and cannot reconcile")
            result = preflight(config, password, args.expected_version)["checks"]
            result["phase"] = "preflight"
        else:
            require(all(path is not None for path in (args.publication_report, args.store_report, args.upgrade_report)),
                    "Deployment requires publication, Store installation and Store upgrade reports")
            release = validate_receipts(read_json(args.publication_report), read_json(args.store_report),
                                        read_json(args.upgrade_report), os.environ.get("CI_COMMIT_SHA", ""))
            manifest = archive_manifest(release)
            result = deploy(config, password, release, manifest, reconcile=args.reconcile_only)
    except DeploymentError as error:
        result["error"] = str(error)
    except Exception:
        result["error"] = "Deployment inputs or verification failed; inspect private configuration without publishing it"
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"status": result["status"], "phase": result.get("phase")}, indent=2))
    if result["status"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
