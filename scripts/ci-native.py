#!/usr/bin/env python3
"""Run the existing native suites in GitLab without requiring Docker-in-Docker.

Each target is a new disposable Nextcloud installation. Only selected reports
are copied into the artifact directory, never credentials or server data.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def command(*args: str, environment=None, evidence: Path | None = None) -> None:
    """Preserve requested fixture output and propagate its real process status."""
    if evidence is None:
        subprocess.run(args, cwd=ROOT, env=environment, check=True)
        return
    # Only explicitly selected test commands use this path. Setup/configuration
    # commands and their password-bearing inputs never enter an artifact log.
    with evidence.open('w') as stream:
        subprocess.run(args, cwd=ROOT, env=environment, stdout=stream,
                       stderr=subprocess.STDOUT, check=True)


def run(target: Path, reports: Path, database: str, companions: bool, lifecycle: bool,
        skip_release_helpers: bool = False) -> None:
    """Exercise the shared source suites against a fresh native database."""
    if target.exists() and any(target.iterdir()):
        raise ValueError('Native CI requires a new empty target directory')
    reports.mkdir(parents=True, exist_ok=True)
    arguments = [sys.executable, 'tests/native-integration/setup.py', '--target', str(target),
                 '--app-dir', str(ROOT / 'nextcloud/vansor_relations'), '--database', database]
    if database != 'sqlite':
        arguments += ['--db-host', os.environ.get('VANSOR_TEST_DB_HOST', '127.0.0.1'),
                      '--db-user', os.environ.get('VANSOR_TEST_DB_USER', 'postgres')]
    command(*arguments)
    server, credentials = target / 'nextcloud', target / 'credentials.json'
    shutil.copyfile(target / 'setup-report.json', reports / 'setup.json')
    command('php', 'scripts/check-native.php', str(server))
    command('php', 'scripts/check-public-api.php')
    command(sys.executable, 'tests/native-integration/run.py', '--server-root', str(server),
            '--credentials', str(credentials), '--report', str(reports / 'native.json'))
    if database == 'sqlite' and not skip_release_helpers:
        command(sys.executable, '-m', 'unittest', 'discover', '-s', 'tests/release', '-p', 'test_*.py',
                environment=dict(os.environ, NEXTCLOUD_RELEASE_TEST_ROOT=str(server)))
    if companions:
        addons = target / 'addons'
        command('node', 'docker/fetch-review-addons.mjs', '--output', str(addons))
        shutil.copyfile(addons / 'review-addons-provenance.json', reports / 'companions.json')
        for addon in ('calendar', 'deck'):
            shutil.copytree(addons / addon, server / 'apps' / addon)
            command('php', str(server / 'occ'), 'app:enable', addon)
            command('php', str(server / 'occ'), 'integrity:check-app', addon)
        migration_addons = target / 'migration-addons'
        command('node', 'docker/fetch-review-addons.mjs', '--output', str(migration_addons),
                '--manifest', 'tests/native-integration/fixtures/migration-addons.json')
        shutil.copyfile(migration_addons / 'review-addons-provenance.json', reports / 'migration-companions.json')
        shutil.copytree(migration_addons / 'groupfolders', server / 'apps/groupfolders')
        command('php', str(server / 'occ'), 'app:enable', 'groupfolders')
        command('php', str(server / 'occ'), 'integrity:check-app', 'groupfolders')
        for suite in ('csv-import', 'integrations', 'funding', 'deck-exchange', 'calendar-exchange',
                      'scheduled-dates', 'files-upload'):
            command(sys.executable, f'tests/native-integration/{suite}.py', '--server-root', str(server),
                    '--php', 'php', '--port', '8765', '--credentials', str(credentials),
                    '--report', str(reports / (suite + '.json')))
        for suite in ('calendar-mapper', 'integration-state', 'document-workspaces', 'document-migration', 'connector-services',
                      'funding-reminders', 'funding-reminder-service', 'agent-discovery'):
            command('php', f'tests/native-integration/{suite}.php', str(server),
                    evidence=reports / (suite + '.log'))
        command('php', 'tests/native-integration/deck-commit-concurrency.php',
                evidence=reports / 'deck-commit-concurrency.log')
        # Same signed Mail fixture and checksum as the GitHub companion job.
        mail = target / 'mail-v5.13.5.tar.gz'
        urllib.request.urlretrieve('https://github.com/nextcloud-releases/mail/releases/download/v5.13.5/mail-v5.13.5.tar.gz', mail)
        with mail.open('rb') as handle:
            if hashlib.file_digest(handle, 'sha256').hexdigest() != 'f54a3b7962d4f518357ca3ca5979166b5358c1912c5415c200e10a23a823bafe':
                raise ValueError('Signed Mail fixture checksum does not match')
        with tarfile.open(mail, 'r:gz') as archive:
            archive.extractall(server / 'apps', filter='data')
        command('php', str(server / 'occ'), 'app:enable', 'mail')
        command('php', str(server / 'occ'), 'integrity:check-app', 'mail')
        command('php', 'tests/native-integration/mail-index.php', str(server), str(reports / 'mail-public-api.json'))
        command(sys.executable, 'tests/native-integration/agent-transport.py', '--server-root', str(server),
                '--php', 'php', '--port', '8765', '--report', str(reports / 'agent-http.json'))
        command(sys.executable, 'infra/railway/check.py', '--php', 'php')
    if lifecycle:
        command(sys.executable, 'tests/native-integration/lifecycle.py', '--target', str(target / 'lifecycle'),
                '--current-app', str(ROOT / 'nextcloud/vansor_relations'), '--report', str(reports / 'lifecycle.json'))


def main() -> None:
    """Record the exact suite scope and its result without exporting fixtures."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', type=Path, required=True)
    parser.add_argument('--reports', type=Path, required=True)
    parser.add_argument('--database', choices=('sqlite', 'pgsql', 'mysql'), default='sqlite')
    parser.add_argument('--companions', action='store_true')
    parser.add_argument('--lifecycle', action='store_true')
    parser.add_argument('--skip-release-helpers', action='store_true',
                        help='Compatibility PHP jobs only; primary SQLite still runs every release helper test')
    args = parser.parse_args()
    report = {'database': args.database, 'companions': args.companions, 'lifecycle': args.lifecycle,
              'dockerExecuted': False, 'status': 'failed',
              'releaseHelperTestsExecuted': args.database == 'sqlite' and not args.skip_release_helpers}
    try:
        report['sourceCommit'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
        report['phpVersion'] = subprocess.check_output(['php', '-r', 'echo PHP_VERSION;'], text=True).strip()
        run(args.target.resolve(), args.reports.resolve(), args.database, args.companions, args.lifecycle,
            args.skip_release_helpers)
        report['status'] = 'passed'
    finally:
        args.reports.mkdir(parents=True, exist_ok=True)
        (args.reports / 'suite.json').write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    main()
