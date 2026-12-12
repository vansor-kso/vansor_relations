"""Rehearse a real Store update from a previously published signed application."""

from __future__ import annotations

import json
import re
import shutil
import tarfile
from argparse import Namespace
from pathlib import Path

from .artifacts import APP_ID, inspect_archive, require, sha256
from .fixtures import Fixture, helper
from .baselines import select_previous, verify_prior_package, version_tuple


def publication_inputs(path: Path) -> dict:
    """Accept only the successful publisher receipt for one exact stable artifact."""
    require(path.is_file() and path.stat().st_size <= 1_000_000, 'Publication report is unavailable or too large')
    value = json.loads(path.read_text())
    require(isinstance(value, dict) and value.get('storeAccepted') is True,
            'App Store publication must succeed before update acceptance')
    version_tuple(value.get('version'))
    require(re.fullmatch(r'[0-9a-f]{64}', str(value.get('sha256', ''))) is not None
            and re.fullmatch(r'[0-9a-f]{40}', str(value.get('sourceCommit', ''))) is not None
            and type(value.get('files')) is int and 1 <= value['files'] <= 10000,
            'Publication artifact identity is incomplete')
    helper('check-appstore-install.py').published_archive_url(value['version'], value.get('download'))
    require(isinstance(value.get('download'), str) and bool(value['download']),
            'Publication receipt must contain the exact public download URL')
    return value


def verify_baseline(fixture: Fixture, baseline: dict, archive: Path, destination: Path) -> dict:
    """Verify native certificate trust and the Store archive signature before enabling code."""
    fixture.report['phase'] = 'verify-prior-certificate-and-integrity'
    contents = verify_prior_package(baseline, fixture.server, fixture.php, archive=archive)
    with tarfile.open(archive, 'r:gz') as packed:
        packed.extractall(destination, filter='data')
    stage = destination / APP_ID
    shutil.copytree(stage, fixture.server / 'apps' / APP_ID)
    fixture.occ('enable-verified-prior-release', 'app:enable', APP_ID)
    require(fixture.occ('verify-prior-installed-version', 'config:app:get', APP_ID, 'installed_version')
            == baseline['version'], 'The expected prior release did not install')
    fixture.occ('verify-enabled-prior-integrity', 'integrity:check-app', APP_ID)
    return {'version': baseline['version'], 'archiveSha256': contents['sha256'],
            'files': len(contents['files']), 'trustedIntegrityVerified': True,
            'storeArchiveSignatureVerified': True,
            'installationMethod': 'manual-copy-of-verified-prior-published-signed-package',
            'ordinaryOldVersionStoreInstallClaimed': False}


def installed_hashes(path: Path) -> dict[str, str]:
    """Inventory every installed regular file and reject symlinks/special files."""
    result = {}
    for member in path.rglob('*'):
        require(not member.is_symlink() and (member.is_file() or member.is_dir()),
                'Updated app contains an unsupported filesystem object')
        if member.is_file():
            result[member.relative_to(path).as_posix()] = sha256(member)
    return result


def same_other_apps(before: dict, after: dict) -> bool:
    """Allow only this app's version to change in native enabled/disabled app lists."""
    def normalized(value):
        """Normalize PHP's empty-array JSON while requiring complete native groups."""
        require(isinstance(value, dict) and {'enabled', 'disabled'}.issubset(value),
                'Native app version inventory is incomplete')
        result = {}
        for key, entries in value.items():
            if entries == []:
                entries = {}
            require(isinstance(entries, dict), 'Native app version inventory is malformed')
            result[key] = {name: version for name, version in entries.items() if name != APP_ID}
        return result
    return normalized(before) == normalized(after)


def run(publication: dict, target: Path, report: dict, *, report_path: Path, baseline: dict,
        nextcloud_version: str = '35.0.3', php: str = 'php', wait_minutes: int = 240,
        server_archive: Path | None = None) -> None:
    """Prove ordinary app:update, preserved state, native HTTP, and coordinated restore."""
    store = helper('publish-appstore.py')
    installer = helper('check-appstore-install.py')
    require(version_tuple(baseline['version']) < version_tuple(publication['version']),
            'Captured baseline must be older than the published candidate')
    fixture = Fixture(target, php, report)
    fixture.initialize(nextcloud_version, server_archive)
    baseline_path = target / 'prior-release.tar.gz'
    baseline_path.write_bytes(store.public_bytes(baseline['download'], 20_000_000))
    report['baseline'] = verify_baseline(fixture, baseline, baseline_path, target / 'prior-release')
    report['checks'].append('Previously published baseline passes trusted native integrity and Store archive signature before enabling')
    current_path = target / 'expected-release.tar.gz'
    current_path.write_bytes(store.public_bytes(publication['download'], 20_000_000))
    expected = inspect_archive(current_path, signed=True)
    require(expected['sha256'] == publication['sha256'] and expected['version'] == publication['version']
            and len(expected['files']) == publication['files'], 'New public archive disagrees with the publication receipt')
    before = fixture.snapshot('seed')
    require(len(before['records']) == 5, 'Fictional upgrade fixture is incomplete')
    prior_apps = json.loads(fixture.occ('record-prior-app-versions', 'app:list', '--output=json'))
    fixture.backup()
    report['checks'].append('Coordinated SQLite data, config and prior-app backup created with workers stopped and maintenance enabled')
    args = Namespace(wait_for_catalogue_minutes=wait_minutes, app_version=publication['version'],
                     archive_url=publication['download'], report=report_path, php=php,
                     nextcloud_version=nextcloud_version)
    installer.wait_for_catalogue(args, report, fixture.server)
    report['phase'] = 'verify-native-store-update-selection'
    readiness = installer.installer_catalogue_evidence(fixture.server, php, nextcloud_version)
    report['installerCatalogue'] = readiness
    selected = readiness.get('selectedRelease') or {}
    require(not readiness.get('errorType') and selected.get('version') == publication['version']
            and selected.get('download') == publication['download'] and selected.get('isNightly') is False,
            'Ordinary native Store catalogue does not select the expected stable update')
    report['checks'].append('Ordinary Nextcloud Store catalogue selects the exact expected stable version and URL')
    fixture.occ('ordinary-store-app-update', 'app:update', APP_ID)
    installed = fixture.server / 'apps' / APP_ID
    require(fixture.occ('verify-updated-version', 'config:app:get', APP_ID, 'installed_version') == publication['version'],
            'Ordinary Store update installed an unexpected version')
    fixture.occ('verify-updated-integrity', 'integrity:check-app', APP_ID)
    require(installed_hashes(installed) == expected['files'], 'Updated runtime differs from the exact published signed package')
    report['checks'].append('One ordinary app:update installs the exact signed package and passes trusted integrity')
    state = json.loads(fixture.occ('verify-server-after-update', 'status', '--output=json'))
    require(state.get('versionstring') == nextcloud_version and state.get('installed') is True
            and state.get('maintenance') is False and state.get('needsDbUpgrade') is False,
            'App update changed the core server or left an incomplete server state')
    require(same_other_apps(prior_apps, json.loads(fixture.occ('verify-other-app-versions', 'app:list', '--output=json'))),
            'Update changed another native app')
    require(fixture.snapshot('read') == before, 'Update changed fictional records, settings, access or Files')
    report['checks'].append('Core and other app versions remain unchanged; linked records, money, dates, ACL, Files and settings survive')
    manifest = json.loads(fixture.manifest.read_text())
    report['nativeHttp'] = installer.http_smoke(fixture.server, php, fixture.password,
                                              publication['version'], len(before['records']), manifest['workspaceId'])
    require(fixture.snapshot('read') == before, 'HTTP acceptance changed the preserved fixture')
    fixture.occ('verify-integrity-after-http', 'integrity:check-app', APP_ID)
    report['checks'].append('Authenticated page, bootstrap and populated workspace remain usable after the update')
    changed = fixture.snapshot('mutate')
    require(changed['fileHash'] != before['fileHash'] and changed['records'] != before['records'],
            'Restore rehearsal did not mutate both persisted records and Files')
    fixture.restore()
    require(fixture.snapshot('read') == before
            and fixture.occ('verify-restored-version', 'config:app:get', APP_ID, 'installed_version') == baseline['version'],
            'Coordinated restore did not recover prior app, records, Files and settings')
    fixture.occ('verify-restored-integrity', 'integrity:check-app', APP_ID)
    report['checks'].append('Coordinated restore recovers the prior published version and exact fixture state after post-backup edits')
    report.update(status='passed', phase='complete', updatedVersion=publication['version'],
                  updatedFilesMatchArchive=True, trustedIntegrityVerified=True,
                  preservedFixtureRecords=len(before['records']), restoredVersion=baseline['version'],
                  coordinatedRestoreVerified=True, coreAndOtherAppsUnchanged=True)
