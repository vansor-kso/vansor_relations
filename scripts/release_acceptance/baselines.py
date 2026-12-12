"""Capture and verify the prior public release before its catalogue entry is replaced."""

from __future__ import annotations

import base64
import json
import re
import tarfile
import tempfile
from pathlib import Path
from urllib.error import HTTPError
from datetime import datetime, timezone

from .artifacts import APP_ID, SIGNATURE, VERSION, inspect_archive, require
from .fixtures import command, helper

def version_tuple(version: str) -> tuple[int, ...]:
    """Require stable versions before ordering public release metadata."""
    require(isinstance(version, str) and VERSION.fullmatch(version) is not None,
            'Use a numeric stable major.minor.patch version')
    return tuple(map(int, version.split('.')))


def select_previous(feed: list, target: str, requested: str = 'auto') -> dict:
    """Choose an older published stable release without guessing its archive URL."""
    target_key = version_tuple(target)
    if requested != 'auto':
        require(version_tuple(requested) < target_key, 'Previous version must be older than the candidate')
    require(isinstance(feed, list), 'Official Store feed is not an application list')
    apps = [app for app in feed if isinstance(app, dict) and app.get('id') == APP_ID]
    require(len(apps) == 1 and isinstance(apps[0].get('releases'), list),
            'Official Store feed does not uniquely identify this application')
    candidates = {}
    for release in apps[0]['releases']:
        if not isinstance(release, dict) or release.get('isNightly') is not False:
            continue
        version = release.get('version')
        if not isinstance(version, str) or VERSION.fullmatch(version) is None:
            continue
        if version_tuple(version) >= target_key or (requested != 'auto' and version != requested):
            continue
        require(isinstance(release.get('download'), str) and bool(release['download'])
                and isinstance(release.get('signature'), str) and 0 < len(release['signature']) <= 16000,
                'Prior stable release lacks a signed public archive')
        value = {key: release[key] for key in ('version', 'download', 'signature')}
        require(version not in candidates or candidates[version] == value,
                'Official Store contains conflicting prior-version archive metadata')
        candidates[version] = value
    require(bool(candidates), 'No older signed stable release is available for update acceptance')
    return candidates[max(candidates, key=version_tuple)]


def baseline_name(version: str) -> str:
    """Use one immutable public receipt name inside its candidate version directory."""
    version_tuple(version)
    return f'{APP_ID}-{version}-baseline.json'


def validate_receipt(value: dict, version: str, commit: str, requested: str = 'auto') -> dict:
    """Bind captured prior-release evidence to one exact candidate source and version."""
    require(isinstance(value, dict) and value.get('schemaVersion') == 1 and value.get('status') == 'captured'
            and value.get('appId') == APP_ID and value.get('targetVersion') == version
            and value.get('sourceCommit') == commit and re.fullmatch(r'[0-9a-f]{40}', commit) is not None,
            'Baseline receipt does not identify this exact candidate source and version')
    baseline = value.get('baseline')
    require(isinstance(baseline, dict), 'Captured baseline is missing')
    require(version_tuple(baseline.get('version')) < version_tuple(version), 'Captured baseline must be older than candidate')
    require(requested == 'auto' or requested == baseline['version'], 'Requested prior version differs from captured baseline')
    require(isinstance(baseline.get('signature'), str) and 0 < len(baseline['signature']) <= 16000
            and isinstance(baseline.get('download'), str), 'Captured baseline archive identity is incomplete')
    helper('publish-appstore.py').require_public_url(baseline['download'])
    require(re.fullmatch(r'[0-9a-f]{64}', str(baseline.get('archiveSha256', ''))) is not None
            and type(baseline.get('files')) is int and 1 <= baseline['files'] <= 10000
            and baseline.get('trustedIntegrityVerified') is True
            and baseline.get('storeArchiveSignatureVerified') is True,
            'Captured baseline has not passed the required archive and trust checks')
    source = value.get('source')
    require(isinstance(source, dict) and source.get('kind') in
            {'official-app-store-catalogue', 'historical-immutable-release-evidence'},
            'Baseline evidence source is missing or unsupported')
    if source['kind'] == 'official-app-store-catalogue':
        require(source.get('url') == 'https://apps.nextcloud.com/api/v1/apps.json',
                'Captured baseline must come from the ordinary official Store catalogue')
    return baseline


def load_receipt(path: Path, version: str, commit: str, requested: str = 'auto') -> dict:
    """Read a bounded captured receipt without trusting its verification flags alone."""
    require(path.is_file() and 0 < path.stat().st_size <= 1_000_000, 'Baseline receipt is unavailable or too large')
    value = json.loads(path.read_text())
    validate_receipt(value, version, commit, requested)
    return value


def verify_prior_package(baseline: dict, nextcloud: Path, php: str = 'php', *, archive: Path | None = None) -> dict:
    """Recheck actual prior archive signature and native trust without enabling its code."""
    store = helper('publish-appstore.py')
    require((nextcloud / 'occ').is_file(), 'Baseline verification requires an initialized disposable Nextcloud root')
    with tempfile.TemporaryDirectory(prefix='vansor-baseline-trust-') as name:
        root = Path(name)
        if archive is None:
            archive = root / 'prior.tar.gz'
            archive.write_bytes(store.public_bytes(baseline['download'], 20_000_000))
        contents = inspect_archive(archive, signed=True)
        require(contents['version'] == baseline['version'], 'Prior archive metadata disagrees with captured version')
        if 'archiveSha256' in baseline:
            require(contents['sha256'] == baseline['archiveSha256'] and len(contents['files']) == baseline['files'],
                    'Prior public archive changed after its receipt was captured')
        with tarfile.open(archive, 'r:gz') as packed:
            packed.extractall(root / 'stage', filter='data')
        command([php, str(nextcloud / 'occ'), 'integrity:check-app', APP_ID,
                 '--path', str(root / 'stage' / APP_ID)], cwd=nextcloud)
        metadata = json.loads(contents['metadata'][SIGNATURE])
        (root / 'certificate.crt').write_text(metadata['certificate'])
        public = command(['openssl', 'x509', '-in', str(root / 'certificate.crt'), '-pubkey', '-noout'], cwd=root)
        (root / 'public.pem').write_text(public + '\n')
        (root / 'archive.sig').write_bytes(base64.b64decode(''.join(baseline['signature'].split()), validate=True))
        command(['openssl', 'dgst', '-sha512', '-verify', str(root / 'public.pem'),
                 '-signature', str(root / 'archive.sig'), str(archive)], cwd=root)
        return contents


def verify_receipt(path: Path, version: str, commit: str, nextcloud: Path, php: str = 'php') -> dict:
    """Require both bound provenance and fresh cryptographic verification for reuse."""
    value = load_receipt(path, version, commit)
    verify_prior_package(value['baseline'], nextcloud, php)
    return value


def capture(version: str, commit: str, nextcloud: Path, *, php: str = 'php', previous: str = 'auto',
            api_url: str = '', project_id: str = '') -> tuple[dict, bytes | None]:
    """Reuse immutable published evidence, otherwise capture the current prior Store release."""
    version_tuple(version)
    require(re.fullmatch(r'[0-9a-f]{40}', commit) is not None, 'Supply the exact candidate source commit')
    require(bool(api_url) == bool(project_id), 'Supply GitLab API URL and project ID together')
    store = helper('publish-appstore.py')
    if api_url:
        base = helper('publish-gitlab.py').project_api(api_url, project_id)
        url = base + '/packages/generic/' + APP_ID + '/' + version + '/' + baseline_name(version)
        try:
            raw = store.public_bytes(url, 1_000_000)
        except HTTPError as error:
            if error.code != 404:
                raise ValueError('Unable to inspect the immutable public baseline receipt') from None
        else:
            value = json.loads(raw)
            validate_receipt(value, version, commit, previous)
            verify_prior_package(value['baseline'], nextcloud, php)
            return value, raw
    feed_url = store.STORE + '/api/v1/apps.json'
    baseline = select_previous(json.loads(store.public_bytes(feed_url, store.MAX_FEED_BYTES)), version, previous)
    contents = verify_prior_package(baseline, nextcloud, php)
    value = {'schemaVersion': 1, 'status': 'captured', 'appId': APP_ID,
             'targetVersion': version, 'sourceCommit': commit,
             'capturedAt': datetime.now(timezone.utc).isoformat(),
             'source': {'kind': 'official-app-store-catalogue', 'url': feed_url},
             'baseline': {**baseline, 'archiveSha256': contents['sha256'], 'files': len(contents['files']),
                          'trustedIntegrityVerified': True, 'storeArchiveSignatureVerified': True}}
    validate_receipt(value, version, commit, previous)
    return value, None
