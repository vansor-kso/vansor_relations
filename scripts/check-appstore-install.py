#!/usr/bin/env python3
"""Verify one ordinary App Store installation in a fresh disposable Nextcloud.

No application source is copied into the server. No keys or publisher credentials
are needed. The report is public-safe; the server tree must never be uploaded.
An optional bounded catalogue wait handles propagation without bypassing caches.
The actual installation is attempted once, with normal security and Store settings.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import secrets
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP_ID = "vansor_relations"
REPOSITORY = "https://github.com/vansor-kso/vansor_relations"
STORE_FEED = "https://apps.nextcloud.com/api/v1/apps.json"
MAX_FEED_BYTES = 32 * 1024 * 1024
FEED_WORKER = """
import json, runpy, sys
reader = runpy.run_path(sys.argv[1])['_read_feed_evidence']
print(json.dumps(reader(sys.argv[2], float(sys.argv[3]))))
"""
VERSION = re.compile(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)")
SHA256 = re.compile(r"[0-9a-f]{64}")


def require(condition: bool, message: str) -> None:
    """Keep verification gates active even when Python assertions are disabled."""
    if not condition:
        raise ValueError(message)


def digest(path: Path) -> str:
    """Hash exact file bytes without loading a server archive into memory."""
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def download(url: str, destination: Path, limit: int) -> None:
    """Retrieve public HTTPS bytes with normal certificate checks and a size cap."""
    request = urllib.request.Request(url, headers={"User-Agent": "VANSOR-AppStore-Acceptance"})
    with urllib.request.urlopen(request, timeout=120) as response, destination.open("xb") as output:
        received = 0
        while chunk := response.read(1024 * 1024):
            received += len(chunk)
            require(received <= limit, "Download exceeds its allowed size")
            output.write(chunk)


def _read_feed_evidence(version: str, timeout: float) -> dict:
    """Read size-capped public diagnostics inside the separately time-bounded worker."""
    try:
        with urllib.request.urlopen(STORE_FEED, timeout=timeout) as response:
            headers = {name: response.headers.get(name) for name in (
                "Date", "Last-Modified", "ETag", "Age", "Cache-Control")}
            body = response.read(MAX_FEED_BYTES + 1)
        if len(body) > MAX_FEED_BYTES:
            return {"url": STORE_FEED, "errorType": "ResponseTooLarge"}
        data = json.loads(body)
        app = next((item for item in data if item.get("id") == APP_ID), None)
        releases = [] if app is None else [
            {key: item.get(key) for key in ("version", "isNightly", "download")}
            for item in app.get("releases", []) if item.get("version") == version
        ]
        return {"url": STORE_FEED, "headers": headers, "appPresent": app is not None,
                "expectedReleases": releases}
    except Exception as error:
        return {"url": STORE_FEED, "errorType": type(error).__name__}


def feed_evidence(version: str, timeout: float = 60) -> dict:
    """Bound the entire optional diagnostic, including network reads and JSON parsing."""
    try:
        # A socket timeout alone allows a slow response to outlive the deadline.
        # subprocess.run kills and waits for this worker when the total time expires.
        completed = subprocess.run(
            [sys.executable, "-B", "-c", FEED_WORKER, str(Path(__file__).resolve()), version, str(timeout)],
            capture_output=True, text=True, timeout=timeout, check=True)
        data = json.loads(completed.stdout)
        require(isinstance(data, dict), "Invalid public feed diagnostic")
        return data
    except Exception as error:
        # Failed optional evidence never changes native readiness or exposes worker output.
        return {"url": STORE_FEED, "errorType": type(error).__name__}


def installer_catalogue_evidence(server: Path, php: str, nextcloud_version: str,
                                timeout: float = 120) -> dict:
    """Observe Nextcloud's selected release through its ordinary Store client/cache."""
    # Use the same AppFetcher as occ app:install. A separate HTTP client can see
    # different cached bytes, and raw catalogue presence skips native filtering.
    observer = r"""
define('OC_CONSOLE', 1);
require getcwd() . '/lib/base.php';
$config = \OCP\Server::get(\OCP\IConfig::class);
$defaultStore = $config->getSystemValueString('appstoreurl', 'https://apps.nextcloud.com/api/v1') === 'https://apps.nextcloud.com/api/v1';
if (!$defaultStore) {
    throw new \RuntimeException('Expected the default App Store');
}
$appPresent = false;
$selected = null;
foreach (\OCP\Server::get(\OC\App\AppStore\Fetcher\AppFetcher::class)->get(false) as $app) {
    if (($app['id'] ?? '') !== 'vansor_relations') {
        continue;
    }
    $appPresent = true;
    if (isset($app['releases'][0])) {
        $selected = [];
        foreach (['version', 'isNightly', 'download', 'rawPlatformVersionSpec', 'rawPhpVersionSpec'] as $key) {
            $selected[$key] = $app['releases'][0][$key] ?? null;
        }
    }
    break;
}
echo json_encode(['defaultAppStore' => $defaultStore,
    'serverVersion' => $config->getSystemValueString('version', ''),
    'releaseChannel' => \OCP\Server::get(\OCP\ServerVersion::class)->getChannel(),
    'phpVersion' => PHP_VERSION, 'appPresent' => $appPresent,
    'selectedRelease' => $selected], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
"""
    evidence = {"url": STORE_FEED, "source": "nextcloud-app-fetcher", "allowUnstable": False}
    reason = "native-observer-start-failed"
    try:
        completed = subprocess.run([php, "-r", observer], cwd=server,
                                   capture_output=True, text=True, timeout=timeout)
        reason = "native-observer-bootstrap-failed"
        require(completed.returncode == 0, "Native Store catalogue observation failed")
        reason = "invalid-native-observer-output"
        data = json.loads(completed.stdout)
        require(isinstance(data, dict), "Invalid native catalogue observation")
        evidence.update({key: data.get(key) for key in (
            "defaultAppStore", "serverVersion", "releaseChannel", "phpVersion", "appPresent")})
        reason = "unexpected-app-store"
        require(data.get("defaultAppStore") is True, "Native catalogue observer did not use the default App Store")
        reason = "unexpected-release-channel"
        require(data.get("releaseChannel") == "stable", "Native catalogue observer is not on the stable channel")
        reason = "unexpected-server-version"
        require(re.fullmatch(re.escape(nextcloud_version) + r"(?:\.\d+)?", str(data.get("serverVersion"))) is not None,
                "Native catalogue observer used a different Nextcloud version")
        reason = "invalid-native-observer-output"
        require(isinstance(data.get("appPresent"), bool) and "selectedRelease" in data,
                "Invalid native catalogue availability")
        selected = data.get("selectedRelease")
        require(selected is None or isinstance(selected, dict), "Invalid native release selection")
        if selected is not None:
            require(data["appPresent"] and isinstance(selected.get("version"), str)
                    and bool(selected["version"]) and isinstance(selected.get("isNightly"), bool)
                    and isinstance(selected.get("download"), str) and bool(selected["download"]),
                    "Invalid native selected release metadata")
        evidence["selectedRelease"] = None if selected is None else {
            key: selected.get(key) for key in (
                "version", "isNightly", "download", "rawPlatformVersionSpec", "rawPhpVersionSpec")}
        return evidence
    except subprocess.TimeoutExpired:
        # A bounded request timeout may be transient; no process output is public.
        return {**evidence, "errorType": "TimeoutExpired", "reason": "native-observer-timeout", "fatal": False}
    except Exception as error:
        # Never copy bootstrap output, configuration or exception text into reports.
        return {**evidence, "errorType": type(error).__name__, "reason": reason, "fatal": True}


def published_archive_url(version: str, explicit_url: str | None = None) -> str:
    """Identify the immutable public archive expected for this stable release."""
    if explicit_url:
        parsed = urllib.parse.urlsplit(explicit_url)
        require(parsed.scheme == 'https' and bool(parsed.hostname) and not parsed.username
                and not parsed.password and not parsed.query and not parsed.fragment,
                'Archive URL must be public HTTPS without credentials, query or fragment')
        require(parsed.path.endswith(f'/{APP_ID}-{version}-signed.tar.gz'),
                'Archive URL filename must match the expected stable version')
        return explicit_url
    return REPOSITORY + f"/releases/download/v{version}/{APP_ID}-{version}-signed.tar.gz"


def write_report(path: Path, report: dict) -> None:
    """Persist only sanitized public evidence, including progress before a long wait."""
    report["checkedAt"] = datetime.now(timezone.utc).isoformat()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2) + "\n")


def wait_for_catalogue(args: argparse.Namespace, report: dict, server: Path) -> None:
    """Await Nextcloud's exact selected stable release without bypassing its cache."""
    minutes = args.wait_for_catalogue_minutes
    wait = {"configuredMinutes": minutes, "intervalSeconds": 900, "checks": [],
            "readinessSource": "nextcloud-app-fetcher",
            "status": "disabled" if minutes == 0 else "waiting"}
    report["catalogueWait"] = wait
    if minutes == 0:
        return
    # Read the ordinary raw feed once for diagnosis, never as the readiness gate.
    report["canonicalFeedBeforeWait"] = feed_evidence(args.app_version)
    start = time.monotonic()
    deadline = start + minutes * 60
    expected_url = published_archive_url(args.app_version, getattr(args, 'archive_url', None))
    report["phase"] = "waiting-for-store-catalogue"
    write_report(args.report, report)

    def fail_timeout(message: str) -> None:
        """Retain ordinary raw-feed evidence when the bounded native wait expires."""
        wait["status"] = "timed-out"
        write_report(args.report, report)
        report["canonicalFeed"] = feed_evidence(args.app_version)
        write_report(args.report, report)
        raise TimeoutError(message)

    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            fail_timeout("Expected stable release did not appear before the catalogue deadline")
        catalogue = installer_catalogue_evidence(
            server, args.php, args.nextcloud_version, timeout=min(120, remaining))
        now = time.monotonic()
        selected = catalogue.get("selectedRelease") or {}
        url_matches = selected.get("download") == expected_url
        ready = ("errorType" not in catalogue and catalogue.get("defaultAppStore") is True
                 and catalogue.get("appPresent") is True and selected.get("version") == args.app_version
                 and selected.get("isNightly") is False and url_matches)
        if "errorType" in catalogue:
            reason = catalogue.get("reason", "native-observer-failed")
        elif not catalogue.get("appPresent"):
            reason = "app-not-in-native-catalogue"
        elif not selected:
            reason = "no-selected-release"
        elif selected.get("version") != args.app_version:
            reason = "selected-version-differs"
        elif selected.get("isNightly") is not False:
            reason = "selected-release-is-not-stable"
        elif not url_matches:
            reason = "selected-download-differs"
        else:
            reason = "expected-release-selected"
        observation = {"elapsedSeconds": round(now - start, 1), "ready": ready, "reason": reason,
                       "expectedVersion": args.app_version, "selectedVersion": selected.get("version"),
                       "downloadUrlMatches": url_matches,
                       "appPresent": catalogue.get("appPresent"),
                       "selectedRelease": catalogue.get("selectedRelease")}
        if "errorType" in catalogue:
            observation["errorType"] = catalogue["errorType"]
        wait["checks"].append(observation)
        report["installerCatalogue"] = catalogue
        if catalogue.get("fatal"):
            wait["status"] = "failed"
            report["phase"] = "catalogue-observer-failed"
        elif now >= deadline:
            wait["status"] = "timed-out"
        elif ready:
            wait["status"] = "ready"
        write_report(args.report, report)
        print(json.dumps({"phase": report["phase"], "check": len(wait["checks"]),
                          **{key: value for key, value in observation.items() if key != "selectedRelease"},
                          "remainingSeconds": max(0, round(deadline - now))}), flush=True)
        if catalogue.get("fatal"):
            raise RuntimeError(f"Native catalogue observation failed ({reason}); installation was not started")
        if now >= deadline:
            fail_timeout("Catalogue request completed after the wait deadline; installation was not started")
        if ready:
            return
        time.sleep(min(900, max(0, deadline - time.monotonic())))


def app_file_hashes(archive: Path, expected_count: int) -> dict[str, str]:
    """Validate the signed archive layout and return its complete regular-file map."""
    result = {}
    unpacked = 0
    with tarfile.open(archive, "r:gz") as packed:
        for member in packed.getmembers():
            path = Path(member.name)
            require(not path.is_absolute() and path.parts and path.parts[0] == APP_ID
                    and ".." not in path.parts and (member.isfile() or member.isdir()),
                    "App archive contains an unsafe path or unsupported member")
            if not member.isfile():
                continue
            name = path.relative_to(APP_ID).as_posix()
            require(name not in result, "App archive contains duplicate files")
            unpacked += member.size
            require(unpacked <= 100_000_000, "Uncompressed app exceeds its allowed size")
            with packed.extractfile(member) as handle:
                result[name] = hashlib.file_digest(handle, "sha256").hexdigest()
    require(len(result) == expected_count, "Signed archive file count differs from expectation")
    require("appinfo/signature.json" in result, "Signed archive has no integrity signature")
    return result


def record_count(server: Path) -> int:
    """Read only the isolated SQLite fixture's count, never its record contents."""
    database = server.parent / "data/owncloud.db"
    with sqlite3.connect("file:" + str(database) + "?mode=ro", uri=True) as connection:
        return connection.execute("SELECT COUNT(*) FROM oc_vr_records").fetchone()[0]


def http_smoke(server: Path, php: str, password: str, expected_version: str,
               expected_records: int = 0, workspace: str = '') -> dict:
    """Check a real native page/bootstrap and the intended isolated workspace."""
    spec = importlib.util.spec_from_file_location("native_http", ROOT / "tests/native-integration/run.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    base = "http://127.0.0.1:8765"
    with tempfile.TemporaryFile() as logs:
        process = subprocess.Popen([php, "-S", "127.0.0.1:8765", "-t", str(server)],
                                   stdout=logs, stderr=logs)
        try:
            # This bounded wait is only for our local server startup, not Store polling.
            for attempt in range(50):
                require(process.poll() is None, "Local PHP server exited during startup")
                try:
                    with socket.create_connection(("127.0.0.1", 8765), timeout=.2):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError("Local PHP server did not start")
            client = module.Client(base)
            client.login("admin", password)
            client.workspace = workspace
            with client.http.open(base + "/index.php/apps/" + APP_ID, timeout=30) as response:
                require(response.status == 200 and "/login" not in response.url,
                        "Installed app page did not open in the authenticated session")
                response.read()
            bootstrap = client.ok("GET", "/bootstrap")
            require(bootstrap.get("mode") == "nextcloud", "Native bootstrap returned the wrong mode")
            require(bootstrap.get("version") == expected_version,
                    "Native bootstrap version differs from the expected installed release")
            records = client.ok("GET", "/records")
            require(records.get("total") == expected_records,
                    "Native workspace record count differs from the fixture")
            return {"status": "passed", "appPageStatus": 200, "bootstrapMode": "nextcloud",
                    "bootstrapVersion": expected_version, "initialWorkspaceRecords": expected_records}
        finally:
            process.terminate()
            process.wait(timeout=10)


def run(args: argparse.Namespace, report: dict, password: str) -> None:
    """Install the official server, then obtain the app exclusively through the Store."""
    target = args.target.resolve()
    require(not target.exists() or not any(target.iterdir()), "Use a new empty --target directory")
    target.mkdir(mode=0o700, parents=True, exist_ok=True)
    server = target / "nextcloud"

    def occ(label: str, *arguments: str) -> str:
        """Capture output and redact the generated fixture password before reporting."""
        report["phase"] = label
        try:
            completed = subprocess.run([args.php, "occ", *arguments], cwd=server,
                                       capture_output=True, text=True, timeout=240)
        except subprocess.TimeoutExpired:
            raise RuntimeError(label + " timed out") from None
        output = (completed.stdout + completed.stderr).replace(password, "[REDACTED]").strip()
        report["commands"].append({"step": label, "exitCode": completed.returncode, "output": output[:4000]})
        require(completed.returncode == 0, label + " failed; see the captured command result")
        return completed.stdout.strip()

    report["phase"] = "download-official-nextcloud"
    name = f"nextcloud-{args.nextcloud_version}.tar.bz2"
    url = "https://download.nextcloud.com/server/releases/" + name
    checksum = target / (name + ".sha256")
    download(url + ".sha256", checksum, 4096)
    expected = checksum.read_text().split()[0]
    require(SHA256.fullmatch(expected) is not None, "Official checksum has an invalid format")
    archive = target / name
    download(url, archive, 800_000_000)
    require(digest(archive) == expected, "Official Nextcloud archive checksum mismatch")
    report["officialServerArchiveSha256"] = expected
    with tarfile.open(archive, "r:bz2") as packed:
        packed.extractall(target, filter="data")
    occ("initialize-fresh-server", "maintenance:install", "--database=sqlite", "--admin-user=admin",
        "--admin-pass=" + password, "--data-dir=" + str(target / "data"))
    state = json.loads(occ("verify-server-version", "status", "--output=json"))
    require(state.get("versionstring") == args.nextcloud_version and state.get("installed") is True
            and state.get("maintenance") is False and state.get("needsDbUpgrade") is False,
            "Installed Nextcloud version or initial server state differs from expectation")
    report["serverState"] = state
    occ("configure-local-domain", "config:system:set", "trusted_domains", "1", "--value=127.0.0.1:8765")
    occ("configure-local-url", "config:system:set", "overwrite.cli.url", "--value=http://127.0.0.1:8765")
    require(not (server / "apps" / APP_ID).exists(), "Fresh instance already contains this app")
    with sqlite3.connect("file:" + str(target / "data/owncloud.db") + "?mode=ro", uri=True) as connection:
        exists = connection.execute("SELECT 1 FROM sqlite_master WHERE name='oc_vr_records'").fetchone()
    require(exists is None, "Fresh instance already contains app records schema")
    report["freshInstanceVerified"] = True

    # Readiness uses the actual initialized server's AppFetcher and normal cache.
    # Zero still attempts one immediate installation; catalogue evidence is diagnostic.
    wait_for_catalogue(args, report, server)
    if args.wait_for_catalogue_minutes == 0:
        report["installerCatalogue"] = installer_catalogue_evidence(server, args.php, args.nextcloud_version)
        require(not report["installerCatalogue"].get("fatal"),
                "Native catalogue observation failed (" + report["installerCatalogue"].get("reason", "unknown") + ")")
    report["canonicalFeed"] = feed_evidence(args.app_version)
    # Keep default Store URL, DNS/private-host protections and TLS verification.
    # No force/unstable flags, manual app copy, fallback URL or installation retry.
    occ("official-store-install", "app:install", APP_ID)
    installed = server / "apps" / APP_ID
    version = occ("installed-version", "config:app:get", APP_ID, "installed_version")
    require(version == args.app_version, "Store installed a different version")
    require(ET.parse(installed / "appinfo/info.xml").getroot().findtext("version") == version,
            "Installed metadata and database versions disagree")
    require(record_count(server) == 0, "New Store installation contains unexpected records")
    report.update(installedVersion=version, initialRecords=0)
    occ("trusted-integrity", "integrity:check-app", APP_ID)
    report["trustedIntegrityVerified"] = True

    report["phase"] = "compare-exact-published-package"
    package_name = f"{APP_ID}-{args.app_version}-signed.tar.gz"
    package_url = published_archive_url(args.app_version, getattr(args, 'archive_url', None))
    package = target / package_name
    download(package_url, package, 20_000_000)
    require(digest(package) == args.archive_sha256, "Published archive SHA256 differs from expectation")
    expected_files = app_file_hashes(package, args.expected_files)
    actual_files = {}
    for path in installed.rglob("*"):
        require(not path.is_symlink(), "Installed app contains a symlink")
        if path.is_file():
            actual_files[path.relative_to(installed).as_posix()] = digest(path)
    require(actual_files == expected_files, "Store-installed files differ from the expected signed package")
    report.update(downloadUrl=package_url, archiveSha256=args.archive_sha256,
                  installedFiles=len(actual_files), installedFilesMatchArchive=True)
    report["phase"] = "native-empty-workspace"
    report["nativeHttp"] = http_smoke(server, args.php, password, args.app_version)
    require(record_count(server) == 0, "Opening the app populated unexpected records")
    occ("trusted-integrity-after-http", "integrity:check-app", APP_ID)
    report.update(trustedIntegrityAfterHttp=True, finalRecords=0, status="passed", phase="complete")


def main() -> None:
    """Expose only bounded public inputs and retain a report even on verification failure."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nextcloud-version", default="35.0.3")
    parser.add_argument("--app-version", default="0.1.5")
    parser.add_argument("--archive-sha256", required=True)
    parser.add_argument("--archive-url", help="Exact public signed package URL when hosted outside the default GitHub release")
    parser.add_argument("--expected-files", type=int, required=True)
    parser.add_argument("--wait-for-catalogue-minutes", type=int, default=0)
    parser.add_argument("--target", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--php", default="php")
    args = parser.parse_args()
    if not VERSION.fullmatch(args.nextcloud_version) or not VERSION.fullmatch(args.app_version):
        parser.error("Use numeric stable x.y.z versions for the server and app")
    if not SHA256.fullmatch(args.archive_sha256) or not 1 <= args.expected_files <= 10000:
        parser.error("Supply a lowercase SHA256 and an expected file count between 1 and 10,000")
    if not 0 <= args.wait_for_catalogue_minutes <= 240:
        parser.error("--wait-for-catalogue-minutes must be between 0 and 240")
    try:
        published_archive_url(args.app_version, args.archive_url)
    except ValueError as error:
        parser.error(str(error))
    os.umask(0o077)
    sys.dont_write_bytecode = True
    password = secrets.token_urlsafe(32)
    report = {"status": "running", "appId": APP_ID, "expectedVersion": args.app_version,
              "nextcloudVersion": args.nextcloud_version, "expectedArchiveSha256": args.archive_sha256,
              "expectedFiles": args.expected_files, "installationMethod": "official-occ-app-install",
              "manualAppCopy": False, "forcedCompatibility": False, "allowUnstable": False,
              "customAppStoreUrl": False, "commands": []}
    try:
        run(args, report, password)
    except Exception as error:
        report.update(status="failed", errorType=type(error).__name__,
                      error=str(error).replace(password, "[REDACTED]")[:1200])
    finally:
        write_report(args.report, report)
    print(json.dumps({"status": report["status"], "phase": report.get("phase"),
                      "report": str(args.report)}, indent=2))
    if report["status"] != "passed":
        raise SystemExit(1)


if __name__ == "__main__":
    main()
