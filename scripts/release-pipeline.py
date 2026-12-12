#!/usr/bin/env python3
"""Validate protected release configuration and the exact prepared source."""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import tempfile
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STABLE = re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)")
COMMIT = re.compile(r"[0-9a-f]{40}")


class PipelineError(ValueError):
    """An explicit setup diagnostic authored here and safe for public CI logs."""


def load(name: str):
    """Import an existing release boundary without invoking its CLI."""
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ROOT / "scripts" / (name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def protected_ci(environment: dict) -> None:
    """Require a protected GitLab run before reading release credentials."""
    if environment.get("CI") != "true" or environment.get("CI_COMMIT_REF_PROTECTED") != "true":
        raise PipelineError("Release operations require a protected GitLab branch or tag.")


def configuration(preparation: bool, environment: dict | None = None) -> dict:
    """Check release secrets and key identity without publishing or logging them."""
    env = os.environ if environment is None else environment
    protected_ci(env)
    if preparation and not env.get("RELEASE_REPOSITORY_TOKEN", "").strip():
        raise PipelineError("Configure the protected RELEASE_REPOSITORY_TOKEN for release preparation.")
    token = env.get("APPSTORE_TOKEN", "")
    if not token or len(token) > 16_384 or any(char.isspace() for char in token):
        raise PipelineError("Configure the protected APPSTORE_TOKEN for release jobs.")
    signer = load("sign-release")
    key, certificate = signer.secret_value("APP_PRIVATE_KEY"), signer.secret_value("APP_PUBLIC_CRT")
    if not key.strip() or not certificate.strip():
        raise PipelineError("Configure the existing APP_PRIVATE_KEY_FILE and APP_PUBLIC_CRT_FILE.")
    with tempfile.TemporaryDirectory(prefix="vansor-release-preflight-") as directory:
        paths = [Path(directory) / name for name in ("app.key", "app.crt")]
        for path, contents in zip(paths, (key, certificate)):
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            with os.fdopen(fd, "w") as stream:
                stream.write(contents.strip() + "\n")
        signer.check_key_and_certificate(*paths)
    return {"status": "passed", "appId": "vansor_relations", "repositoryTokenRequired": preparation,
            "existingKeyMatchesCertificate": True, "certificateIdentityAndExpiryVerified": True,
            "trustedChainVerification": "Required later against the disposable Nextcloud trust root",
            "publicationAttempted": False, "secretsExported": False}


def source(tag: str, expected_commit: str, environment: dict | None = None) -> dict:
    """Bind the protected tag, checkout and prepared commit before release gates."""
    env = os.environ if environment is None else environment
    protected_ci(env)
    if not STABLE.fullmatch(tag.removeprefix("v")) or not tag.startswith("v"):
        raise PipelineError("Only a stable vX.Y.Z tag can publish an update.")
    if env.get("CI_COMMIT_TAG") != tag or env.get("CI_PIPELINE_SOURCE") not in {"web", "pipeline"}:
        raise PipelineError("Start a release request or explicitly run the protected tag pipeline.")
    result = load("release-preflight").preflight(tag)
    if result["commit"] != env.get("CI_COMMIT_SHA"):
        raise PipelineError("Checkout and GitLab pipeline source do not match.")
    if expected_commit and (not COMMIT.fullmatch(expected_commit) or expected_commit != result["commit"]):
        raise PipelineError("Prepared commit does not match the tagged pipeline.")
    provider = load("publish-gitlab")
    base = provider.project_api(env.get("CI_API_V4_URL", ""), env.get("CI_PROJECT_ID", ""))
    project = provider.public_json(base)
    if project.get("visibility") != "public" or project.get("path_with_namespace") != env.get("CI_PROJECT_PATH"):
        raise PipelineError("Use the configured public GitLab source project.")
    provider.verify_tag(base, tag, result["commit"])
    return dict(result, status="passed", protectedPublicTagVerified=True, preparedCommitChecked=bool(expected_commit))


def main() -> None:
    """Keep shell inputs typed and retain a secret-free outcome on failure."""
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    config = commands.add_parser("configuration")
    config.add_argument("--preparation", action="store_true")
    config.add_argument("--report", type=Path, required=True)
    check = commands.add_parser("source")
    check.add_argument("--tag", required=True)
    check.add_argument("--expected-commit", default="")
    check.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = configuration(args.preparation) if args.command == "configuration" else source(args.tag, args.expected_commit)
    except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as error:
        # Never render an exception from an arbitrary HTTP/subprocess boundary.
        result = {"status": "failed", "errorType": type(error).__name__,
                  "reason": str(error) if isinstance(error, PipelineError) else "Release configuration/source verification failed; review the protected setup and selected tag.",
                  "publicationAttempted": False, "secretsExported": False}
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    if result["status"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
