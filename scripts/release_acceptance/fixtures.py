"""Private disposable Nextcloud setup and coordinated fixture snapshots."""

from __future__ import annotations

import importlib.util
import json
import os
import secrets
import shutil
import subprocess
import tarfile
from pathlib import Path

from .artifacts import require

ROOT = Path(__file__).resolve().parents[2]


def helper(filename: str):
    """Load a repository helper without invoking its command-line entry."""
    spec = importlib.util.spec_from_file_location(filename.replace('-', '_'), ROOT / 'scripts' / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def command(argv: list[str], *, cwd: Path, environment=None, timeout: int = 240) -> str:
    """Capture fixture output and expose only a safe failure class to public logs."""
    completed = subprocess.run(argv, cwd=cwd, env=environment, capture_output=True,
                               text=True, timeout=timeout)
    if completed.returncode:
        raise RuntimeError('Isolated acceptance command failed; command output is not published')
    return completed.stdout.strip()


class Fixture:
    """A newly initialized SQLite fixture with no listener or background workers."""

    def __init__(self, target: Path, php: str, report: dict) -> None:
        self.target, self.php, self.report = target, php, report
        self.server = target / 'nextcloud'
        self.password = secrets.token_urlsafe(32)
        self.manifest = target / 'lifecycle-manifest.json'

    def occ(self, phase: str, *arguments: str) -> str:
        """Run one bounded native command and record no password-bearing output."""
        self.report['phase'] = phase
        output = command([self.php, str(self.server / 'occ'), *arguments], cwd=self.server)
        self.report.setdefault('commands', []).append({'step': phase, 'exitCode': 0})
        return output

    def initialize(self, version: str, server_archive: Path | None = None) -> None:
        """Create a fresh official server with fictional admin/editor accounts."""
        require(not self.target.exists() or not any(self.target.iterdir()),
                'Use a new empty isolated acceptance target')
        self.target.mkdir(mode=0o700, parents=True, exist_ok=True)
        installer = helper('check-appstore-install.py')
        filename = f'nextcloud-{version}.tar.bz2'
        url = 'https://download.nextcloud.com/server/releases/' + filename
        archive = server_archive.resolve() if server_archive is not None else self.target / filename
        checksum = self.target / (filename + '.sha256')
        installer.download(url + '.sha256', checksum, 4096)
        expected = checksum.read_text().split()[0]
        require(installer.SHA256.fullmatch(expected) is not None, 'Official server checksum is invalid')
        if server_archive is None:
            installer.download(url, archive, 800_000_000)
        require(archive.is_file() and archive.stat().st_size <= 800_000_000, 'Official server archive is unavailable or too large')
        require(installer.digest(archive) == expected, 'Official server checksum differs')
        self.report['officialServerArchiveSha256'] = expected
        with tarfile.open(archive, 'r:bz2') as packed:
            packed.extractall(self.target, filter='data')
        self.occ('initialize-isolated-server', 'maintenance:install', '--database=sqlite',
                 '--admin-user=admin', '--admin-pass=' + self.password,
                 '--data-dir=' + str(self.target / 'data'))
        state = json.loads(self.occ('verify-isolated-server', 'status', '--output=json'))
        require(state.get('versionstring') == version and state.get('installed') is True
                and state.get('maintenance') is False and state.get('needsDbUpgrade') is False,
                'Fresh isolated server state differs from the expected version')
        self.occ('configure-local-domain', 'config:system:set', 'trusted_domains', '1',
                 '--value=127.0.0.1:8765')
        self.occ('configure-local-url', 'config:system:set', 'overwrite.cli.url',
                 '--value=http://127.0.0.1:8765')
        command([self.php, str(self.server / 'occ'), 'user:add', '--password-from-env', 'editor'],
                cwd=self.server, environment=dict(os.environ, OC_PASS=secrets.token_urlsafe(24)))
        require(not (self.server / 'apps/vansor_relations').exists(), 'Fixture unexpectedly contains app code')

    def snapshot(self, phase: str) -> dict:
        """Operate only the existing fictional lifecycle fixture and return private state."""
        return json.loads(command([self.php, str(ROOT / 'tests/native-integration/lifecycle-fixture.php'),
                                   str(self.server), phase, str(self.manifest)], cwd=self.server))

    def backup(self) -> None:
        """Snapshot SQLite data, config and old app together while no workers run."""
        self.occ('backup-maintenance-on', 'maintenance:mode', '--on')
        destination = self.target / 'coordinated-backup'
        destination.mkdir()
        for name, source in self.restore_paths().items():
            shutil.copytree(source, destination / name)
        self.occ('backup-maintenance-off', 'maintenance:mode', '--off')

    def restore_paths(self) -> dict[str, Path]:
        """Identify the complete mutable state used by this isolated SQLite test."""
        return {'data': self.target / 'data', 'config': self.server / 'config',
                'app': self.server / 'apps/vansor_relations'}

    def restore(self) -> None:
        """Restore the coordinated isolated snapshot, never perform code-only downgrade."""
        self.occ('restore-maintenance-on', 'maintenance:mode', '--on')
        for name, destination in self.restore_paths().items():
            shutil.rmtree(destination)
            shutil.copytree(self.target / 'coordinated-backup' / name, destination)
        self.occ('restore-maintenance-off', 'maintenance:mode', '--off')
