#!/usr/bin/env python3
"""Publish an independently verified, stable GitHub release to Nextcloud App Store.

The protected APPSTORE_TOKEN is used only at the fixed Store API origin. The
private signing key is not needed here. Never register or replace a certificate,
create a nightly release, replace an archive, or contact a production server.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

STORE = 'https://apps.nextcloud.com'
APP_ID = 'vansor_relations'
STABLE_TAG = re.compile(r'v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)')
REPOSITORY = re.compile(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+')
MAX_ARCHIVE_BYTES = 20_000_000
MAX_FEED_BYTES = 128 * 1024 * 1024


class PublicationError(RuntimeError):
    """A safe, nonsecret diagnostic requiring maintainer attention."""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Do not forward authenticated API credentials through a redirect."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise PublicationError(f'Authenticated endpoint redirected (HTTP {code}); token not forwarded')


class HttpsRedirect(urllib.request.HTTPRedirectHandler):
    """Reject an insecure redirect before requesting its destination."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        require_public_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def require_public_url(url: str) -> str:
    """Accept only HTTPS URLs without embedded credentials or fragments."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        raise PublicationError('Use a public HTTPS URL without embedded credentials or fragments')
    return url


def version_tuple(tag: str) -> tuple[int, int, int]:
    """Accept only a stable immutable version tag."""
    match = STABLE_TAG.fullmatch(tag)
    if not match:
        raise PublicationError('Use a stable version tag, such as v0.1.5')
    return tuple(map(int, match.groups()))


def gh(*args: str) -> str:
    """Use GitHub CLI credentials without printing potentially sensitive output."""
    result = subprocess.run(['gh', *args], capture_output=True, text=True, timeout=180)
    if result.returncode:
        raise PublicationError(f'GitHub operation failed (exit {result.returncode})')
    return result.stdout.strip()


def upload_checker():
    """Reuse the repository's existing signature and candidate verification."""
    path = Path(__file__).with_name('draft-release.py')
    spec = importlib.util.spec_from_file_location('draft_release', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def public_bytes(url: str, limit: int) -> bytes:
    """Fetch bounded public data without any authentication headers."""
    request = urllib.request.Request(require_public_url(url), headers={'User-Agent': 'vansor-workspace-release/1', 'Accept-Encoding': 'identity'})
    with urllib.request.build_opener(HttpsRedirect()).open(request, timeout=120) as response:
        require_public_url(response.geturl())
        data = response.read(limit + 1)
    if len(data) > limit:
        raise PublicationError('Public response exceeded the expected size')
    return data


def public_archive_matches(url: str, report: dict) -> None:
    """Require the anonymous GitHub download to match the verified bytes."""
    size = report['bytes']
    if type(size) is not int or not 0 < size <= MAX_ARCHIVE_BYTES:
        raise PublicationError('Archive size is outside the permitted Store limit')
    data = public_bytes(url, size)
    if len(data) != size or hashlib.sha256(data).hexdigest() != report['sha256']:
        raise PublicationError('Anonymous public archive differs from the verified signed candidate')


def catalogue_release_state(feed: list, tag: str, url: str, signature: str) -> str:
    """Reject visible version replacements and downgrades; allow identical retry."""
    target = version_tuple(tag)
    if not isinstance(feed, list):
        raise PublicationError('Unexpected public App Store catalogue format')
    apps = [app for app in feed if isinstance(app, dict) and app.get('id') == APP_ID]
    if len(apps) != 1:
        raise PublicationError('Registered app was not uniquely present in the public catalogue')
    releases = apps[0].get('releases')
    if not isinstance(releases, list):
        raise PublicationError('Unexpected release catalogue format')
    matching = False
    for release in releases:
        if not isinstance(release, dict) or release.get('isNightly'):
            continue
        version = str(release.get('version', ''))
        if not STABLE_TAG.fullmatch('v' + version):
            continue
        current = version_tuple('v' + version)
        if current > target:
            raise PublicationError('A newer stable version is already present; refusing a downgrade')
        if current == target:
            if release.get('download') != url or ''.join(str(release.get('signature', '')).split()) != ''.join(signature.split()):
                raise PublicationError('This version already exists with different or unverified release metadata')
            matching = True
    return 'already-published' if matching else 'not-observed'


def post_release(token: str, url: str, signature: str) -> int:
    """Submit only the verified download URL and archive signature to the Store."""
    require_public_url(url)
    if not token.strip() or any(char.isspace() for char in token):
        raise PublicationError('APPSTORE_TOKEN is missing or malformed')
    body = json.dumps({'download': url, 'signature': signature, 'nightly': False}).encode()
    request = urllib.request.Request(STORE + '/api/v1/apps/releases', data=body, method='POST',
                                     headers={'Authorization': 'Token ' + token, 'Content-Type': 'application/json'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=120) as response:
            status = response.status
    except urllib.error.HTTPError as error:
        raise PublicationError(f'Store refused publication (HTTP {error.code}); inspect the Store listing') from None
    except (OSError, TimeoutError) as error:
        raise PublicationError('Store request outcome is uncertain; check the listing before retrying') from None
    if status not in (200, 201):
        raise PublicationError(f'Unexpected Store response (HTTP {status})')
    return status


def store_state(tag: str, url: str, signature: str) -> str:
    """Reconcile a stable release against the current public Store metadata."""
    return catalogue_release_state(json.loads(public_bytes(STORE + '/api/v1/apps.json', MAX_FEED_BYTES)), tag, url, signature)


def submit_verified(tag: str, url: str, signature: str, report: dict, token: str) -> dict:
    """Share the final anonymous-byte and Store checks between hosting providers."""
    public_archive_matches(url, report)
    state = store_state(tag, url, signature)
    status = None if state == 'already-published' else post_release(token, url, signature)
    return {'version': tag[1:], 'sourceCommit': report['source']['commit'], 'download': url,
            'sha256': report['sha256'], 'bytes': report['bytes'], 'files': report['files'],
            'storeAccepted': True, 'httpStatus': status, 'cataloguePreviouslyObserved': state == 'already-published',
            'installationVerified': False, 'note': 'Publication is distinct from catalogue propagation and installation.'}


def verify_remote_assets(repository: str, tag: str, assets: list[Path]) -> None:
    """Require byte equality for every public asset while the release is still a draft."""
    with tempfile.TemporaryDirectory(prefix='vansor-public-assets-') as name:
        gh('release', 'download', tag, '--repo', repository, '--dir', name)
        folder = Path(name)
        for asset in assets:
            remote = folder / asset.name
            if not remote.is_file() or remote.is_symlink() or remote.read_bytes() != asset.read_bytes():
                raise PublicationError('Remote release asset bytes differ from the verified candidate')


def publish(tag: str, directory: Path, nextcloud: Path, repository: str, token: str) -> dict:
    """Verify exact source and signed bytes, publish a draft, then submit to Store."""
    version_tuple(tag)
    if not REPOSITORY.fullmatch(repository):
        raise PublicationError('Expected owner/repository')
    if not token.strip() or any(char.isspace() for char in token):
        raise PublicationError('Configure the protected APPSTORE_TOKEN secret before publication')
    checker = upload_checker()
    report, assets = checker.validate_candidate(directory, tag)
    checker.verify_trusted_archive(directory, report, nextcloud, 'php')
    expected_names = {asset.name for asset in assets}
    remote_commit = gh('api', f'repos/{repository}/commits/{tag}', '--jq', '.sha')
    local_commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    if remote_commit != report['source']['commit'] or local_commit != remote_commit:
        raise PublicationError('Signed report, checkout and remote tag do not identify the same commit')
    release = json.loads(gh('release', 'view', tag, '--repo', repository, '--json', 'tagName,isDraft,isPrerelease,assets'))
    if release['tagName'] != tag or release['isPrerelease']:
        raise PublicationError('Only a matching stable release can be published')
    if len(release['assets']) != len(expected_names) or {asset['name'] for asset in release['assets']} != expected_names:
        raise PublicationError('Release assets differ from the verified candidate')
    sizes = {asset['name']: asset['size'] for asset in release['assets']}
    if any(sizes[asset.name] != asset.stat().st_size for asset in assets):
        raise PublicationError('Release asset sizes changed')
    verify_remote_assets(repository, tag, assets)
    url = f'https://github.com/{repository}/releases/download/{tag}/{report["archive"]}'
    signature = (directory / (report['archive'] + '.sig')).read_text().strip()
    state = store_state(tag, url, signature)
    if release['isDraft']:
        if state == 'already-published':
            raise PublicationError('The Store already lists this version, but GitHub reports a draft; review manually')
        gh('release', 'edit', tag, '--repo', repository, '--draft=false')
    if gh('api', f'repos/{repository}/commits/{tag}', '--jq', '.sha') != remote_commit:
        raise PublicationError('The remote tag moved during publication; inspect the public release before retrying')
    return submit_verified(tag, url, signature, report, token)


def main() -> None:
    """Run from the reviewed tag in a protected GitHub release environment."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--nextcloud-root', type=Path, required=True)
    parser.add_argument('--repo', required=True)
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = {'version': args.tag.removeprefix('v'), 'storeAccepted': False, 'installationVerified': False}
    try:
        report = publish(args.tag, args.directory, args.nextcloud_root, args.repo, os.environ.get('APPSTORE_TOKEN', ''))
    except (PublicationError, ValueError, OSError, subprocess.SubprocessError) as error:
        report.update(status='failed', errorType=type(error).__name__,
                      error=str(error) if isinstance(error, PublicationError) else 'Check candidate integrity, connectivity and configuration.')
    finally:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    if not report['storeAccepted']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
