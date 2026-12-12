#!/usr/bin/env python3
"""Run the actual app in an isolated, local Nextcloud Docker review stack.

Requires Python 3.10+ and Docker with Compose 2.20+. No Python dependencies are
needed. This helper never addresses the production VANSOR server. Credentials
are generated once, stored locally, and only printed by the credentials action.
"""

from __future__ import annotations

import argparse
import html
import http.cookiejar
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".docker-review"
NEXTCLOUD_VERSION = "35.0.3"
ADMIN_USER = "reviewadmin"
MAX_DIAGNOSTIC_CHARS = 4096


def private_directory(path: Path) -> None:
    """Create a private state directory without following a supplied symlink."""
    if path.is_symlink():
        raise ValueError(f"Refusing a symlink for local review state: {path}")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.chmod(0o700)


def write_new(path: Path, text: str, mode: int = 0o600) -> None:
    """Write new local state exclusively; never overwrite existing credentials."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    descriptor = os.open(path, flags, mode)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        handle.write(text)
    path.chmod(mode)


def initialize(port: int = 8080, state: Path = STATE) -> dict:
    """Generate secure credentials once, with private parent directories."""
    if not 1024 <= port <= 65535:
        raise ValueError("Choose a review port between 1024 and 65535")
    private_directory(state)
    marker = state / "config.json"
    if marker.exists():
        configuration = load_config(state)
        if configuration["port"] != port:
            raise ValueError(
                f"This review already uses port {configuration['port']}; "
                "reuse its existing configuration"
            )
        return configuration
    # Refuse a partial initialization instead of changing a database password.
    if any(state.iterdir()):
        raise ValueError("Review initialization is incomplete; inspect .docker-review before retrying")
    secret_directory = state / "secrets"
    private_directory(secret_directory)
    # The official image passes passwords to occ as separate argument values.
    # A leading '-' is parsed as another option. Hex keeps all 256 random bits.
    admin_password = secrets.token_hex(32)
    database_password = secrets.token_hex(32)
    # Compose bind-mounts secret files. The container's www-data user must be
    # able to read them; their 0700 host parent directories restrict host access.
    write_new(secret_directory / "admin_password", admin_password + "\n", 0o444)
    write_new(secret_directory / "database_password", database_password + "\n", 0o444)
    write_new(state / "credentials.json", json.dumps({
        "username": ADMIN_USER, "password": admin_password,
    }, indent=2) + "\n")
    write_new(state / "review.env", f"VANSOR_REVIEW_PORT={port}\n")
    configuration = {"nextcloud": NEXTCLOUD_VERSION, "port": port, "adminUser": ADMIN_USER}
    # The marker is written last, so an interrupted setup cannot look complete.
    write_new(marker, json.dumps(configuration, indent=2) + "\n")
    return configuration


def load_config(state: Path = STATE) -> dict:
    """Read the generated review configuration and require all credential files."""
    if state.is_symlink() or (state / "secrets").is_symlink():
        raise ValueError("Refusing symlinked local review state")
    path = state / "config.json"
    if not path.is_file() or path.is_symlink():
        raise ValueError("Initialize first: python3 scripts/docker-review.py init")
    configuration = json.loads(path.read_text(encoding="utf-8"))
    if configuration.get("nextcloud") != NEXTCLOUD_VERSION:
        raise ValueError("The local state belongs to a different Nextcloud review version")
    port = configuration.get("port")
    if not isinstance(port, int) or isinstance(port, bool) or not 1024 <= port <= 65535:
        raise ValueError("Invalid review port")
    for relative in ("credentials.json", "review.env", "secrets/admin_password", "secrets/database_password"):
        if not (state / relative).is_file() or (state / relative).is_symlink():
            raise ValueError(f"Missing or unsafe review file: {relative}")
    return configuration


def captured_failure_details(result: subprocess.CompletedProcess) -> str:
    """Redact review credentials and bound both streams without dumping argv or env."""
    try:
        private_values = [
            (STATE / "secrets" / name).read_text(encoding="utf-8").strip()
            for name in ("admin_password", "database_password")
        ]
    except (OSError, UnicodeError):
        return "Captured output withheld: review credentials unavailable for redaction."

    details = []
    for label, output in (("stdout", result.stdout), ("stderr", result.stderr)):
        if not output or not output.strip():
            continue
        # Redact before truncating so a boundary cannot expose part of a secret.
        for value in private_values:
            if value:
                output = output.replace(value, "[redacted]")
        output = re.sub(r"(://)[^/\s@]+@", r"\1[redacted]@", output)
        output = re.sub(
            r'''(?im)((?<![A-Za-z0-9_-])[A-Za-z0-9_-]*(?:password|passwd|secret|token|api[-_]?key|authorization|cookie)\b["']?\s*[:=]\s*)[^\r\n]*''',
            r"\1[redacted]", output,
        ).strip()
        if len(output) > MAX_DIAGNOSTIC_CHARS:
            # Keep the final error as well as the initial phase information.
            half = MAX_DIAGNOSTIC_CHARS // 2
            output = output[:half] + "\n[truncated]\n" + output[-half:]
        details.append(f"{label}:\n{output}")
    return "\n".join(details) or "No captured output."


def compose(*arguments: str, capture: bool = False, timeout: int | None = None) -> subprocess.CompletedProcess:
    """Invoke the ordinary Docker CLI against only this named Compose project."""
    if shutil.which("docker") is None:
        raise RuntimeError(
            "Docker is not installed in this environment. Run this stack in a Docker-enabled "
            "development environment; an HTML or PHP preview is not a Docker runtime."
        )
    command = ["docker", "compose", "--project-name", "vansor-nextcloud-review",
               "--env-file", str(STATE / "review.env"), "-f", str(ROOT / "compose.yaml"),
               *arguments]
    # A caller's ambient Compose interpolation variable must not redirect this
    # stack away from the port that the HTTP checks and credentials describe.
    environment = dict(os.environ, VANSOR_REVIEW_PORT=str(load_config()["port"]))
    result = subprocess.run(command, cwd=ROOT, env=environment, text=True,
                            capture_output=capture, timeout=timeout)
    if result.returncode:
        detail = captured_failure_details(result) if capture else "See the Docker output above."
        raise RuntimeError(f"Docker Compose failed (exit {result.returncode}): {detail}")
    return result


class SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    """Keep the local review login and its cookies on the configured origin."""

    def __init__(self, base: str) -> None:
        self.origin = urllib.parse.urlsplit(base)[:2]

    def redirect_request(self, request, response, code, message, headers, new_url):
        """Reject any redirect out of the selected local review instance."""
        if urllib.parse.urlsplit(new_url)[:2] != self.origin:
            raise ValueError("The review server redirected outside its local origin")
        return super().redirect_request(request, response, code, message, headers, new_url)


class ReviewClient:
    """Use a genuine Nextcloud login, session cookies and CSRF-protected routes."""

    def __init__(self, base: str) -> None:
        parsed = urllib.parse.urlsplit(base)
        if (parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost")
                or parsed.username or parsed.password or parsed.path not in ("", "/")
                or parsed.query or parsed.fragment):
            raise ValueError("The Docker review helper accepts only a local HTTP origin")
        self.base = base.rstrip("/")
        self.http = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
            SameOriginRedirect(self.base),
        )
        self.token = ""
        self.workspace = ""

    def get(self, path: str) -> str:
        """Read a local Nextcloud page without leaking credentials in errors."""
        with self.http.open(self.base + path, timeout=45) as response:
            return response.read().decode("utf-8")

    def login(self, username: str, password: str) -> None:
        """Authenticate through Nextcloud's real login controller."""
        page = self.get("/index.php/login")
        token = re.search(r'data-requesttoken="([^"]+)"', page)
        if token is None:
            raise RuntimeError("Nextcloud did not provide a login CSRF token")
        form = urllib.parse.urlencode({
            "user": username, "password": password,
            "requesttoken": html.unescape(token.group(1)),
        }).encode("utf-8")
        request = urllib.request.Request(self.base + "/index.php/login", data=form,
                                         headers={"Origin": self.base}, method="POST")
        with self.http.open(request, timeout=45) as response:
            if "/login" in urllib.parse.urlsplit(response.url).path:
                raise RuntimeError("The generated local review account could not sign in")
            page = response.read().decode("utf-8")
        token = re.search(r'data-requesttoken="([^"]+)"', page)
        if token is None:
            raise RuntimeError("The signed-in page did not provide a CSRF token")
        self.token = html.unescape(token.group(1))

    def api(self, method: str, endpoint: str, body: dict | None = None) -> dict:
        """Call the app's native Nextcloud API with the authenticated session."""
        headers = {"Accept": "application/json", "X-Requested-With": "XMLHttpRequest",
                   "Origin": self.base, "requesttoken": self.token}
        if self.workspace:
            headers["X-Vansor-Workspace"] = self.workspace
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        path = "/index.php/apps/vansor_relations/api/v1" + endpoint
        request = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        with self.http.open(request, timeout=45) as response:
            return json.loads(response.read())


def signed_in_client(configuration: dict) -> ReviewClient:
    """Load local credentials without printing them or putting them in argv."""
    credentials = json.loads((STATE / "credentials.json").read_text(encoding="utf-8"))
    client = ReviewClient(f"http://127.0.0.1:{configuration['port']}")
    client.login(credentials["username"], credentials["password"])
    bootstrap = client.api("GET", "/bootstrap")
    if bootstrap.get("mode") != "nextcloud":
        raise RuntimeError("The endpoint is not the native Nextcloud application")
    client.workspace = bootstrap["workspace"]["id"]
    return client


def check(configuration: dict) -> None:
    """Verify container status plus the actual Nextcloud shell and native API."""
    output = compose("exec", "-T", "--user", "www-data", "nextcloud", "php", "occ",
                     "status", "--output=json", capture=True)
    server = json.loads(output.stdout)
    if (server.get("versionstring") != NEXTCLOUD_VERSION or not server.get("installed")
            or server.get("maintenance") or server.get("needsDbUpgrade")):
        raise RuntimeError("The Docker server is not a ready Nextcloud 35.0.3 installation")
    client = signed_in_client(configuration)
    page = client.get("/index.php/apps/vansor_relations/")
    match = re.search(r'data-vansor-config="([^"]+)"', page)
    if match is None or json.loads(html.unescape(match.group(1))).get("mode") != "nextcloud":
        raise RuntimeError("The page did not render the native Nextcloud application")
    records = client.api("GET", "/records")
    report = {
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "execution": "docker-compose", "nextcloud": server["versionstring"],
        "appId": "vansor_relations", "mode": "nextcloud", "records": records["total"],
        "checks": ["container occ status", "real Nextcloud session", "native app page",
                   "native bootstrap", "database-backed records API"],
    }
    (STATE / "check-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


def seed(configuration: dict) -> None:
    """Explicitly populate only the generated local admin's empty workspace."""
    client = signed_in_client(configuration)
    if client.api("GET", "/records")["total"]:
        raise ValueError("This workspace already contains records; sample import was not applied")
    result = client.api("POST", "/sample-data", {})
    print(f"Created {result['created']} fictional records in the local review workspace.")


def main() -> None:
    """Expose concise, repeatable review operations without a destructive reset."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("init", "up", "check", "seed", "status", "logs", "down", "credentials"))
    parser.add_argument("--port", type=int, default=None, help="Local HTTP port for the first initialization")
    args = parser.parse_args()
    try:
        if args.action == "init":
            existing = load_config() if (STATE / "config.json").exists() else None
            port = args.port if args.port is not None else (existing["port"] if existing else 8080)
            configuration = initialize(port)
            print(f"Local review initialized on port {configuration['port']}; credentials were kept private.")
            return
        if args.action == "up" and not (STATE / "config.json").exists():
            initialize(args.port if args.port is not None else 8080)
        configuration = load_config()
        if args.port is not None and args.port != configuration["port"]:
            raise ValueError("--port only chooses the port during first initialization")
        if args.action == "up":
            compose("config", "--quiet")
            compose("up", "--build", "--detach", "--wait", "--wait-timeout", "600")
            check(configuration)
            print(f"Open http://127.0.0.1:{configuration['port']}/index.php/apps/vansor_relations/")
            print("Show the generated login with: python3 scripts/docker-review.py credentials")
        elif args.action == "check":
            check(configuration)
        elif args.action == "seed":
            seed(configuration)
        elif args.action == "status":
            compose("ps")
        elif args.action == "logs":
            compose("logs", "--tail", "100")
        elif args.action == "down":
            compose("down", "--remove-orphans")
            print("Review containers stopped; database and files were preserved.")
        elif args.action == "credentials":
            credentials = json.loads((STATE / "credentials.json").read_text(encoding="utf-8"))
            print(f"URL: http://127.0.0.1:{configuration['port']}/index.php/apps/vansor_relations/")
            print(f"Username: {credentials['username']}\nPassword: {credentials['password']}")
    except (ValueError, RuntimeError, OSError, urllib.error.URLError) as error:
        print(f"Review error: {error}", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
