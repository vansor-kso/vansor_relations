#!/usr/bin/env python3
"""Run bounded real Chromium acceptance on a disposable native Nextcloud fixture."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SUITES = ['desktop-native-workflow', 'mobile-native-navigation']


class BrowserBlocked(RuntimeError):
    """The environment cannot execute the standard real browser/server process."""


def command(args: list[str], *, env=None, timeout: int = 60) -> subprocess.CompletedProcess:
    """Capture potentially sensitive setup diagnostics outside public artifacts."""
    return subprocess.run(args, cwd=ROOT, env=env, capture_output=True, text=True, timeout=timeout)


def fixture_command(server: Path, phase: str, manifest: Path, nonce: str, *, password='') -> dict:
    """Address only this invocation's PHP fixture and keep passwords in its environment."""
    result = command(['php', 'tests/browser/fixture.php', str(server), phase, str(manifest), nonce],
                     env=dict(os.environ, VANSOR_BROWSER_PASSWORD=password))
    if result.returncode:
        raise RuntimeError('The isolated browser fixture ' + phase + ' operation failed.')
    return json.loads(result.stdout)


def verify_disposable(server: Path, credentials: Path) -> tuple[str, list[dict]]:
    """Require setup.py's colocated fixture evidence and identical compiled app bytes."""
    if server.name != 'nextcloud' or credentials != server.parent / 'credentials.json':
        raise ValueError('Browser acceptance requires setup.py server and credential paths in one disposable target.')
    setup = json.loads((server.parent / 'setup-report.json').read_text())
    passwords = json.loads(credentials.read_text())
    if (setup.get('nextcloud') != '35.0.3' or setup.get('appId') != 'vansor_relations'
            or not isinstance(passwords, dict) or set(passwords) != {'admin', 'editor', 'viewer', 'outsider'}):
        raise ValueError('The supplied target is not the expected disposable native fixture.')
    source = ROOT / 'nextcloud/vansor_relations'
    installed = server / 'apps/vansor_relations'
    version = ET.parse(source / 'appinfo/info.xml').findtext('version')
    if ET.parse(installed / 'appinfo/info.xml').findtext('version') != version:
        raise ValueError('Installed app version differs from the selected source.')
    assets = []
    for path in ['js/vansor_relations-main.js', 'css/vansor_relations-main.css']:
        expected, actual = (source / path).read_bytes(), (installed / path).read_bytes()
        if actual != expected or not actual:
            raise ValueError('Native browser assets do not match the current source build.')
        assets.append({'path': path, 'sha256': hashlib.sha256(actual).hexdigest(), 'bytes': len(actual)})
    return version, assets


def browser_probe() -> dict:
    """Try the ordinary pinned framework once, without alternate downloads or flags."""
    result = command(['node', 'tests/browser/probe.mjs'], timeout=45)
    if result.returncode:
        raise BrowserBlocked('Standard Chromium is unavailable; install the pinned Playwright browser and system dependencies on the CI runner.')
    probe = json.loads(result.stdout)
    if probe.get('status') != 'passed':
        raise BrowserBlocked('Standard Chromium could not execute its page probe.')
    return probe


def start_server(server: Path, log) -> subprocess.Popen:
    """Bind only loopback and retain ownership of the precise PHP process group."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as check:
            # The preceding HTTP suite can leave connections in TIME_WAIT.
            # A live listener still owns the port and must never be replaced.
            check.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            check.bind(('127.0.0.1', 8765))
    except OSError:
        raise BrowserBlocked('The disposable loopback HTTP port is unavailable; no existing process was stopped.') from None
    process = subprocess.Popen(['php', '-S', '127.0.0.1:8765', '-t', str(server)], cwd=server,
                               env=dict(os.environ, PHP_CLI_SERVER_WORKERS='2'),
                               stdout=log, stderr=log, start_new_session=True)
    return process


def wait_server(process: subprocess.Popen) -> None:
    """Check readiness only while the owned server process remains alive."""
    for _ in range(50):
        if process.poll() is not None:
            raise BrowserBlocked('The disposable PHP server could not start.')
        try:
            with urllib.request.urlopen('http://127.0.0.1:8765/status.php', timeout=2) as response:
                if json.load(response).get('installed') is True:
                    return
        except (OSError, ValueError, urllib.error.URLError):
            pass
        time.sleep(0.2)
    raise BrowserBlocked('The disposable PHP server did not become ready.')


def summarize_tests(results: dict) -> tuple[dict, list[str]]:
    """Extract only fixed suite names and statuses, never raw logs, DOM or input values."""
    statuses = []

    def walk(suite):
        for spec in suite.get('specs', []):
            for test in spec.get('tests', []):
                runs = test.get('results', [])
                status = runs[-1].get('status') if len(runs) == 1 else 'failed'
                statuses.append((spec.get('title'), status))
        for child in suite.get('suites', []):
            walk(child)

    walk(results)
    names = [name for name, _ in statuses]
    counts = {'expected': len(SUITES), 'passed': sum(status == 'passed' for _, status in statuses),
              'failed': sum(status not in {'passed', 'skipped'} for _, status in statuses),
              'skipped': sum(status == 'skipped' for _, status in statuses)}
    if sorted(names) != sorted(SUITES) or results.get('errors'):
        counts['failed'] += 1
    return counts, [name for name, status in statuses if name in SUITES and status == 'passed']


def finalize_report(report: dict) -> dict:
    """Prevent a green upstream gate unless every provenance and cleanup condition passed."""
    if report.get('status') == 'passed':
        ready = (report.get('sourceDirty') is False
                 and all(report.get(key) is True for key in (
                     'browserExecuted', 'fixtureCreated', 'nativePersistenceVerified', 'cleanupVerified'))
                 and report.get('tests') == {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0}
                 and sorted(report.get('passedSuites', [])) == sorted(SUITES))
        if not ready:
            report.update(status='failed', reason='Browser acceptance lacks clean source, complete execution or verified fixture cleanup.')
    return report


def run(server: Path, credentials: Path, report_path: Path) -> dict:
    """Create, exercise and clean one owned fictional fixture; never mutate production."""
    report = {'schemaVersion': 1, 'status': 'failed', 'appId': 'vansor_relations',
              'framework': '@playwright/test', 'frameworkVersion': '1.65.2', 'browser': 'chromium',
              'browserExecuted': False, 'fictionalFixture': True, 'fixtureCreated': False,
              'cleanupVerified': True, 'nativePersistenceVerified': False, 'suiteNames': SUITES,
              'tests': {'expected': 2, 'passed': 0, 'failed': 0, 'skipped': 0}, 'screenshots': []}
    process = None
    nonce = secrets.token_hex(12)
    with tempfile.TemporaryDirectory(prefix='vansor-browser-') as temporary:
        private = Path(temporary)
        manifest = private / 'manifest.json'
        try:
            report['sourceCommit'] = command(['git', 'rev-parse', 'HEAD']).stdout.strip()
            if not re.fullmatch(r'[0-9a-f]{40}', report['sourceCommit']):
                raise ValueError('Browser acceptance requires a committed source identity.')
            report['sourceDirty'] = bool(command(['git', 'status', '--porcelain', '--untracked-files=all']).stdout.strip())
            installed_framework = json.loads((ROOT / 'node_modules/@playwright/test/package.json').read_text())['version']
            if installed_framework != report['frameworkVersion']:
                raise ValueError('The installed browser framework differs from the pinned test contract.')
            report['version'], report['assets'] = verify_disposable(server, credentials)
            report['browserVersion'] = browser_probe()['browserVersion']
            report['browserExecuted'] = True
            password = secrets.token_urlsafe(32)
            fixture_command(server, 'seed', manifest, nonce, password=password)
            report.update(fixtureCreated=True, cleanupVerified=False)
            state = json.loads(manifest.read_text())
            state['password'] = password
            browser_fixture = private / 'browser.json'
            browser_fixture.write_text(json.dumps(state))
            browser_fixture.chmod(0o600)
            with (private / 'server.log').open('w') as log:
                process = start_server(server, log)
                wait_server(process)
                output, results = private / 'results', private / 'playwright.json'
                environment = dict(os.environ, VANSOR_BROWSER_FIXTURE=str(browser_fixture),
                                   VANSOR_BROWSER_OUTPUT=str(output), VANSOR_BROWSER_RESULTS=str(results))
                test_run = command(['node', 'node_modules/@playwright/test/cli.js', 'test',
                                    '--config', 'tests/browser/playwright.config.mjs'], env=environment, timeout=255)
                if results.is_file():
                    report['tests'], report['passedSuites'] = summarize_tests(json.loads(results.read_text()))
                counts = report['tests']
                if test_run.returncode == 0 and counts == {'expected': 2, 'passed': 2, 'failed': 0, 'skipped': 0}:
                    fixture_command(server, 'verify', manifest, nonce)
                    report.update(status='passed', nativePersistenceVerified=True)
                else:
                    report['reason'] = 'Native browser acceptance failed; inspect fictional screenshots and rerun the failing test locally.'
                    for index, screenshot in enumerate(sorted(output.rglob('*.png'))[:4]):
                        if screenshot.stat().st_size <= 10_000_000:
                            target = report_path.parent / 'screenshots' / f'{nonce}-{index + 1}.png'
                            target.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copyfile(screenshot, target)
                            report['screenshots'].append(str(target.relative_to(report_path.parent)))
        except BrowserBlocked as error:
            report.update(status='blocked', reason=str(error))
        except KeyboardInterrupt:
            report.update(status='failed', reason='Native browser acceptance was interrupted before completion.')
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
            report.update(status='failed', reason='Native browser fixture, test execution or evidence validation failed.')
        finally:
            if process is not None:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait(timeout=5)
                    except (OSError, subprocess.SubprocessError):
                        report.update(status='failed', reason='The owned browser HTTP process did not stop cleanly.')
                except ProcessLookupError:
                    pass
                except OSError:
                    report.update(status='failed', reason='The owned browser HTTP process did not stop cleanly.')
            if manifest.exists():
                try:
                    report['cleanupVerified'] = fixture_command(server, 'cleanup', manifest, nonce).get('cleanupVerified') is True
                except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                    report.update(status='failed', cleanupVerified=False, reason='The owned browser fixture could not be completely cleaned up.')
            finalize_report(report)
            report_path.parent.mkdir(parents=True, exist_ok=True)
            report_path.write_text(json.dumps(report, indent=2) + '\n')
    return report


def main() -> None:
    """Expose the same fixture paths used by native_sqlite and fail on incomplete acceptance."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server-root', type=Path, required=True)
    parser.add_argument('--credentials', type=Path, required=True)
    parser.add_argument('--report', type=Path, default=Path('artifacts/browser/report.json'))
    args = parser.parse_args()
    def interrupted(signum, frame):
        """Allow scoped fixture cleanup when the CI runner cancels its observer."""
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, interrupted)
    report = run(args.server_root.resolve(), args.credentials.resolve(), args.report.resolve())
    print(json.dumps({key: report[key] for key in ('status', 'browserExecuted', 'tests', 'cleanupVerified')}))
    raise SystemExit(0 if report['status'] == 'passed' else 1)


if __name__ == '__main__':
    main()
