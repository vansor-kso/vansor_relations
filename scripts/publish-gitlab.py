#!/usr/bin/env python3
"""Publish the same trusted signed candidate from GitLab to Nextcloud App Store.

Generic Package Registry assets are immutable here: existing bytes must match.
Only the selected public project receives CI_JOB_TOKEN; the Store receives only
APPSTORE_TOKEN. This command never changes project visibility or creates tags.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

if str(Path(__file__).parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).parent))
from release_acceptance.baselines import baseline_name, verify_receipt

SPEC = importlib.util.spec_from_file_location('publish_appstore', Path(__file__).with_name('publish-appstore.py'))
store = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(store)


def project_api(api_url: str, project_id: str) -> str:
    """Construct an HTTPS API prefix for one explicit numeric GitLab project."""
    store.require_public_url(api_url)
    parsed = urllib.parse.urlsplit(api_url)
    if not re.fullmatch(r'[1-9][0-9]*', project_id) or not parsed.path.rstrip('/').endswith('/api/v4') or parsed.query:
        raise store.PublicationError('Supply CI_API_V4_URL and the numeric CI_PROJECT_ID')
    return api_url.rstrip('/') + '/projects/' + project_id


def api_request(base: str, path: str, token: str, method: str = 'GET', body=None, *, missing=False):
    """Call the selected project without redirects or credential-bearing diagnostics."""
    if not token or any(char.isspace() for char in token):
        raise store.PublicationError('CI_JOB_TOKEN is missing or malformed')
    if not path.startswith('/') or '..' in path or urllib.parse.urlsplit(path).netloc:
        raise store.PublicationError('Invalid GitLab project API path')
    data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
    headers = {'JOB-TOKEN': token, 'Content-Type': 'application/octet-stream' if isinstance(body, bytes) else 'application/json'}
    request = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.build_opener(store.NoRedirect()).open(request, timeout=120) as response:
            raw = response.read(2_000_001)
            if len(raw) > 2_000_000:
                raise store.PublicationError('GitLab API response exceeded its limit')
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        if missing and method == 'GET' and error.code == 404:
            return None
        raise store.PublicationError(f'GitLab {method} failed (HTTP {error.code}); inspect the project before retrying') from None
    except (OSError, TimeoutError):
        raise store.PublicationError('GitLab request outcome is uncertain; inspect the project before retrying') from None


def public_json(url: str) -> dict:
    """Require publicly accessible metadata before any release upload."""
    result = json.loads(store.public_bytes(url, 2_000_000))
    if not isinstance(result, dict):
        raise store.PublicationError('Unexpected public GitLab metadata')
    return result


def verify_tag(base: str, tag: str, commit: str) -> None:
    """Require a protected, existing public tag to identify the tested commit."""
    metadata = public_json(base + '/repository/tags/' + urllib.parse.quote(tag, safe=''))
    if metadata.get('name') != tag or metadata.get('commit', {}).get('id') != commit:
        raise store.PublicationError('GitLab tag does not identify the verified source commit')
    if metadata.get('protected') is not True:
        raise store.PublicationError('Protect the release tag before publishing')


def publish_assets(base: str, version: str, assets: list[Path], token: str) -> list[dict]:
    """Upload absent public package files and reject any conflicting existing bytes."""
    links = []
    for asset in assets:
        path = '/packages/generic/vansor_relations/' + version + '/' + urllib.parse.quote(asset.name, safe='')
        url = base + path
        expected = asset.read_bytes()
        try:
            existing = store.public_bytes(url, len(expected))
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise store.PublicationError('GitLab package is not anonymously readable; check its access settings') from None
            api_request(base, path, token, 'PUT', expected)
            existing = store.public_bytes(url, len(expected))
        if hashlib.sha256(existing).digest() != hashlib.sha256(expected).digest():
            raise store.PublicationError('Existing GitLab package bytes differ; use a new version instead of replacing them')
        links.append({'name': asset.name, 'url': url, 'link_type': 'package'})
    return links


def ensure_release(base: str, tag: str, report: dict, links: list[dict], token: str) -> None:
    """Create a GitLab release once, or reconcile an identical existing release."""
    existing = api_request(base, '/releases/' + urllib.parse.quote(tag, safe=''), token, missing=True)
    expected = {(link['name'], link['url']) for link in links}
    if existing is not None:
        actual = existing.get('assets', {}).get('links', [])
        if (existing.get('tag_name') != tag or existing.get('commit', {}).get('id') != report['source']['commit']
                or len(actual) != len(expected) or {(link.get('name'), link.get('url')) for link in actual} != expected):
            raise store.PublicationError('Existing GitLab release differs from the verified candidate')
        return
    api_request(base, '/releases', token, 'POST', {
        'tag_name': tag,
        'name': 'VANSOR Workspace ' + report['version'],
        'description': 'Verified native Nextcloud application.\n\nSource commit: `' + report['source']['commit']
                       + '`\n\nArchive SHA256: `' + report['sha256'] + '`\n\nApp Store acceptance is recorded separately.',
        'assets': {'links': links},
    })


def publish(tag: str, directory: Path, nextcloud: Path, api_url: str, project_id: str,
            job_token: str, store_token: str, baseline_report: Path | None = None) -> dict:
    """Verify the candidate, publish immutable assets, and submit the stable version."""
    store.version_tuple(tag)
    if not store_token or any(char.isspace() for char in store_token):
        raise store.PublicationError('Configure the protected APPSTORE_TOKEN before publication')
    base = project_api(api_url, project_id)
    project = public_json(base)
    if str(project.get('id')) != project_id or project.get('visibility') != 'public':
        raise store.PublicationError('The selected GitLab project must already be public for Store downloads')
    checker = store.upload_checker()
    report, assets = checker.validate_candidate(directory, tag)
    checker.verify_trusted_archive(directory, report, nextcloud, 'php')
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip()
    if commit != report['source']['commit']:
        raise store.PublicationError('The checkout does not identify the verified source commit')
    verify_tag(base, tag, commit)
    if baseline_report is not None:
        verify_receipt(baseline_report, report['version'], commit, nextcloud)
    archive_path = '/packages/generic/vansor_relations/' + report['version'] + '/' + report['archive']
    url = base + archive_path
    signature = (directory / (report['archive'] + '.sig')).read_text().strip()
    store.store_state(tag, url, signature)
    with tempfile.TemporaryDirectory(prefix='vansor-public-baseline-') as name:
        if baseline_report is not None:
            # Keep the six signed candidate assets unchanged; add the receipt separately.
            receipt = Path(name) / baseline_name(report['version'])
            receipt.write_bytes(baseline_report.read_bytes())
            assets = [*assets, receipt]
        links = publish_assets(base, report['version'], assets, job_token)
        ensure_release(base, tag, report, links, job_token)
    verify_tag(base, tag, commit)
    result = store.submit_verified(tag, url, signature, report, store_token)
    if baseline_report is not None:
        result['baselineReceipt'] = {'name': baseline_name(report['version']),
            'url': next(link['url'] for link in links if link['name'] == baseline_name(report['version'])),
            'sha256': hashlib.sha256(baseline_report.read_bytes()).hexdigest()}
    return result


def main() -> None:
    """Use GitLab's scoped job token and retain sanitized publication evidence."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--directory', type=Path, required=True)
    parser.add_argument('--nextcloud-root', type=Path, required=True)
    parser.add_argument('--baseline-report', type=Path,
                        help='Publish the prepublication captured baseline as an immutable seventh public asset')
    parser.add_argument('--api-url', default=os.environ.get('CI_API_V4_URL', ''))
    parser.add_argument('--project-id', default=os.environ.get('CI_PROJECT_ID', ''))
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = {'version': args.tag.removeprefix('v'), 'storeAccepted': False, 'installationVerified': False}
    try:
        report = publish(args.tag, args.directory, args.nextcloud_root, args.api_url, args.project_id,
                         os.environ.get('CI_JOB_TOKEN', ''), os.environ.get('APPSTORE_TOKEN', ''), args.baseline_report)
    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as error:
        report.update(status='failed', errorType=type(error).__name__,
                      error=str(error) if isinstance(error, store.PublicationError) else 'Check candidate integrity, connectivity and configuration.')
    finally:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    if not report['storeAccepted']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
