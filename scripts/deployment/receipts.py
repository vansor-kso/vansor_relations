"""Bind production update inputs to the exact Store-accepted signed package."""

from __future__ import annotations

import hashlib
import io
import ipaddress
import json
import re
import tarfile
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath

from .config import APP_ID, SHA256, VERSION, DeploymentError, https_url, require


def public_url(value: str) -> str:
    """Require a public HTTPS package URL; no publishing token is used to fetch it."""
    url = https_url(value)
    host = urllib.parse.urlsplit(url).hostname
    require(not host.endswith((".localhost", ".local", ".internal", ".invalid")) and host != "localhost",
            "The signed archive must be publicly downloadable")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        require("." in host, "The signed archive must use a public hostname")
    else:
        require(address.is_global, "The signed archive cannot use a private or reserved address")
    return url


def read_json(path: Path) -> dict:
    """Read small CI evidence documents without echoing their contents on failure."""
    require(path.is_file() and path.stat().st_size <= 2_000_000, "A release evidence file is missing or oversized")
    try:
        result = json.loads(path.read_text())
    except (ValueError, UnicodeError):
        raise DeploymentError("Release evidence is invalid JSON") from None
    require(isinstance(result, dict), "Release evidence must be a JSON object")
    return result


def validate_receipts(publication: dict, installation: dict, upgrade: dict, source_commit: str = "") -> dict:
    """Reject mismatched, partial, manual-copy or failed Store acceptance evidence."""
    version = publication.get("version")
    require(isinstance(version, str) and VERSION.fullmatch(version), "Publication must identify a stable app version")
    digest = publication.get("sha256")
    require(isinstance(digest, str) and SHA256.fullmatch(digest), "Publication must identify an exact archive SHA256")
    require(publication.get("storeAccepted") is True, "App Store publication has not succeeded")
    commit = publication.get("sourceCommit", "")
    require(isinstance(commit, str) and re.fullmatch(r"(?:[a-f0-9]{40}|[a-f0-9]{64})", commit),
            "Publication must identify its immutable source commit")
    require(not source_commit or source_commit == commit, "Publication source differs from the deployment pipeline")
    files = publication.get("files")
    require(type(files) is int and 1 <= files <= 10000, "Publication has an invalid runtime file count")
    url = public_url(publication.get("download", ""))
    require(installation.get("status") == "passed" and installation.get("appId") == APP_ID,
            "Ordinary Store installation acceptance has not passed")
    require(all(installation.get(key) == version for key in ("expectedVersion", "installedVersion")),
            "Store acceptance identifies a different app version")
    require(all(installation.get(key) == digest for key in ("expectedArchiveSha256", "archiveSha256")),
            "Store acceptance identifies different signed bytes")
    require(installation.get("downloadUrl") == url and installation.get("expectedFiles") == files
            and installation.get("installedFiles") == files, "Store acceptance package identity differs")
    require(all(installation.get(key) is True for key in (
        "freshInstanceVerified", "trustedIntegrityVerified", "trustedIntegrityAfterHttp", "installedFilesMatchArchive")),
        "Store acceptance lacks exact-files or trusted-integrity verification")
    require(all(installation.get(key) is False for key in (
        "manualAppCopy", "forcedCompatibility", "allowUnstable", "customAppStoreUrl")),
        "Store acceptance bypassed the ordinary stable installation path")
    http = installation.get("nativeHttp", {})
    require(http.get("status") == "passed" and http.get("bootstrapVersion") == version,
            "Store acceptance lacks a successful native HTTP check")
    require(upgrade.get("status") == "passed" and upgrade.get("appId") == APP_ID
            and upgrade.get("suite") == "ordinary-store-upgrade-and-restore"
            and upgrade.get("upgradeMethod") == "official-occ-app-update"
            and upgrade.get("productionAccessed") is False,
            "The isolated ordinary Store upgrade/restore acceptance has not passed")
    require(all(upgrade.get(key) == version for key in ("expectedVersion", "updatedVersion"))
            and upgrade.get("expectedArchiveSha256") == digest and upgrade.get("sourceCommit") == commit
            and upgrade.get("downloadUrl") == url, "Upgrade acceptance identifies a different release")
    require(all(upgrade.get(key) is True for key in (
        "updatedFilesMatchArchive", "trustedIntegrityVerified", "coordinatedRestoreVerified", "coreAndOtherAppsUnchanged")),
        "Upgrade acceptance lacks package, integrity, preservation or coordinated restore evidence")
    require(upgrade.get("nativeHttp", {}).get("status") == "passed"
            and upgrade.get("nativeHttp", {}).get("bootstrapVersion") == version,
            "Upgrade acceptance lacks a successful native HTTP check")
    return {"version": version, "sha256": digest, "files": files, "download": url, "sourceCommit": commit}


class PublicRedirect(urllib.request.HTTPRedirectHandler):
    """Allow public asset redirects without forwarding any authorization headers."""

    def redirect_request(self, request, response, code, message, headers, new_url):
        """Retain TLS and public-host restrictions on signed CDN redirects."""
        parsed = urllib.parse.urlsplit(new_url)
        public_url(urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", "")))
        return super().redirect_request(request, response, code, message, headers, new_url)


def archive_manifest(release: dict, fetch=None) -> dict[str, str]:
    """Download signed bytes and derive a safe exact runtime-file manifest."""
    try:
        if fetch is None:
            opener = urllib.request.build_opener(PublicRedirect())
            request = urllib.request.Request(release["download"], headers={"User-Agent": "VANSOR-Deployment-Check"})
            with opener.open(request, timeout=120) as response:
                payload = response.read(20_000_001)
        else:
            payload = fetch(release["download"])
        require(len(payload) <= 20_000_000, "The release archive exceeds its size limit")
        require(hashlib.sha256(payload).hexdigest() == release["sha256"], "Public signed archive checksum mismatch")
        result, metadata, total = {}, None, 0
        with tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as archive:
            for entry in archive:
                name = PurePosixPath(entry.name)
                require(not name.is_absolute() and ".." not in name.parts and name.parts[0] == APP_ID,
                        "Unsafe runtime archive path")
                if entry.isdir():
                    continue
                require(entry.isfile() and entry.size <= 20_000_000, "Unsupported runtime archive entry")
                relative = str(name.relative_to(APP_ID))
                require(relative not in result and relative != ".", "Duplicate runtime archive entry")
                total += entry.size
                require(total <= 150_000_000 and len(result) < 10000, "Runtime archive expands beyond its allowed size")
                data = archive.extractfile(entry).read()
                result[relative] = hashlib.sha256(data).hexdigest()
                if relative == "appinfo/info.xml":
                    metadata = ET.fromstring(data)
        require(len(result) == release["files"] and "appinfo/signature.json" in result,
                "The archive does not contain the expected signed runtime")
        require(metadata is not None and metadata.findtext("id") == APP_ID
                and metadata.findtext("version") == release["version"], "Signed runtime metadata differs from release")
        return result
    except DeploymentError:
        raise
    except Exception:
        raise DeploymentError("Could not verify the public signed archive") from None
