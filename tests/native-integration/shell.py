#!/usr/bin/env python3
"""Check compiled assets and native layout through a real Nextcloud login.

This verifies HTTP rendering and asset delivery, not browser JavaScript execution.
Run against a disposable Nextcloud instance with the app installed and enabled.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import urllib.parse
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

from run import Client


class NativePage(HTMLParser):
    """Collect only the native layout elements relevant to app integration."""

    def __init__(self) -> None:
        super().__init__()
        self.mounts = []
        self.scripts = []
        self.styles = []
        self.header_count = 0
        self.has_csrf = False
        self.skip_targets = set()

    def handle_starttag(self, tag: str, attrs: list) -> None:
        """Capture the real Nextcloud header, token and app entry points."""
        attributes = dict(attrs)
        if tag == "head":
            self.has_csrf = bool(attributes.get("data-requesttoken"))
        if tag == "header" and attributes.get("id") == "header":
            self.header_count += 1
        if attributes.get("id") == "app":
            self.mounts.append(attributes)
        if tag == "script" and "vansor_relations-main.js" in attributes.get("src", ""):
            self.scripts.append(attributes)
        if tag == "link" and "vansor_relations-main.css" in attributes.get("href", ""):
            self.styles.append(attributes)
        if tag == "a" and "skip-navigation" in attributes.get("class", "").split():
            self.skip_targets.add(attributes.get("href"))


def verify(base_url: str, credentials: dict, username: str, app_dir: Path) -> dict:
    """Validate the served page against the exact compiled app directory."""
    client = Client(base_url)
    password = credentials.get("password") if credentials.get("username") == username else credentials[username]
    client.login(username, password)
    url = client.base + "/index.php/apps/vansor_relations/"
    with client.http.open(url, timeout=30) as response:
        assert response.status == 200
        source = response.read().decode()
        csp = response.headers.get("Content-Security-Policy", "")
    page = NativePage()
    page.feed(source)
    assert page.header_count == 1, "Expected the actual Nextcloud header once"
    assert len(page.mounts) == len(page.scripts) == len(page.styles) == 1
    assert page.has_csrf, "Nextcloud session must supply its real CSRF token"
    assert {"#app-content-vue", "#app-navigation-vue"}.issubset(page.skip_targets)
    config = json.loads(page.mounts[0]["data-vansor-config"])
    expected_version = ET.parse(app_dir / "appinfo/info.xml").findtext("version")
    assert config["mode"] == "nextcloud" and config["version"] == expected_version
    assert config["apiBase"] == "/index.php/apps/vansor_relations/api/v1"
    assert "script-src" in csp and "connect-src" in csp
    assets = []
    for path, relative_url, content_type in (
        ("js/vansor_relations-main.js", page.scripts[0]["src"], "javascript"),
        ("css/vansor_relations-main.css", page.styles[0]["href"], "text/css"),
    ):
        asset_url = urllib.parse.urljoin(client.base, relative_url)
        assert urllib.parse.urlsplit(asset_url).netloc == urllib.parse.urlsplit(client.base).netloc
        with client.http.open(asset_url, timeout=30) as response:
            data = response.read()
            assert response.status == 200 and content_type in response.headers.get("Content-Type", "")
        assert data == (app_dir / path).read_bytes(), "Served asset differs from the current build"
        assets.append({"path": path, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    bootstrap = client.ok("GET", "/bootstrap")
    assert bootstrap["mode"] == "nextcloud" and bootstrap["version"] == expected_version
    client.workspace = bootstrap["workspace"]["id"]
    records = client.ok("GET", "/records?limit=1")
    assert "items" in records and "total" in records
    return {
        "suite": "native-nextcloud-shell",
        "status": "passed",
        "version": expected_version,
        "browserJavaScriptExecuted": False,
        "checks": [
            "authenticated app page includes exactly one real Nextcloud header",
            "compiled Vue entry point is supplied once with native runtime configuration",
            "Nextcloud session CSRF token and CSP remain present",
            "native skip links target app navigation and main content",
            "same-origin JavaScript and CSS match the current compiled app bytes",
            "native bootstrap and records API respond through the authenticated session",
        ],
        "assets": assets,
        "recordCount": records["total"],
    }


def main() -> None:
    """Read private fixture credentials and emit only a nonsecret verification report."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8765")
    parser.add_argument("--credentials", type=Path, required=True)
    parser.add_argument("--username", default="admin")
    parser.add_argument("--app-dir", type=Path, required=True)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    report = verify(args.base_url, json.loads(args.credentials.read_text()), args.username, args.app_dir)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
