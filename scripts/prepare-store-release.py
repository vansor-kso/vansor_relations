#!/usr/bin/env python3
"""Bind a one-dispatch GitHub release to the exact source and native CI artifact."""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import tarfile
import xml.etree.ElementTree as ET
from pathlib import Path

from release_acceptance.artifacts import APP_ID, compare_runtime, inspect_archive, require, sha256
from release_prepare.version import stable_version

REPO = 'vansor-kso/vansor_relations'
ROOT = Path(__file__).resolve().parents[1]


def source_version(root: Path = ROOT) -> str:
    """Check all version declarations used to identify the stable package."""
    version = json.loads((root / 'package.json').read_text())['version']
    lock = json.loads((root / 'package-lock.json').read_text())
    native = ET.parse(root / 'nextcloud' / APP_ID / 'appinfo/info.xml').getroot()
    stable_version(version)
    require(native.findtext('id') == APP_ID and native.findtext('version') == version
            and lock.get('version') == version and lock.get('packages', {}).get('', {}).get('version') == version,
            'App ID, package version, lockfile version and native metadata must agree')
    return version


def command(*args: str) -> str:
    """Do not echo raw Git transport or authentication errors."""
    result = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, timeout=120)
    if result.returncode:
        raise RuntimeError(f'{args[0]} failed (exit {result.returncode})')
    return result.stdout.strip()


def resolve(*, resume: bool = False) -> dict:
    """Accept only the dispatched main commit and a stable non-downgrade."""
    require(os.environ.get('GITHUB_REPOSITORY') == REPO
            and os.environ.get('GITHUB_REF') == 'refs/heads/main'
            and os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch',
            'Dispatch this workflow on main in the official repository')
    version = source_version()
    commit = command('git', 'rev-parse', 'HEAD')
    require(commit == os.environ.get('GITHUB_SHA') and re.fullmatch(r'[a-f0-9]{40}', commit),
            'Checkout does not match the dispatched source commit')
    require(not command('git', 'status', '--porcelain', '--untracked-files=all'),
            'Release source is not clean')
    latest = command('gh', 'api', f'repos/{REPO}/releases/latest', '--jq', '.tag_name')
    require(latest.startswith('v') and (stable_version(version) > stable_version(latest[1:])
            or (resume and latest == 'v' + version)),
            'Version is already published or older. Commit a new stable version first.')
    return {'version': version, 'tag': 'v' + version, 'commit': commit}


def create_tag(source: dict) -> bool:
    """Create a missing tag without force and identify an existing release for retry."""
    tag, commit = source['tag'], source['commit']
    require(os.environ.get('RELEASE_TAG') == tag and os.environ.get('SOURCE_COMMIT') == commit,
            'The signing job does not match the CI-verified source')
    remote_main = command('gh', 'api', f'repos/{REPO}/commits/main', '--jq', '.sha')
    require(remote_main == commit, 'Main changed during verification. Dispatch a new run.')
    remote = command('git', 'ls-remote', '--tags', 'origin', f'refs/tags/{tag}', f'refs/tags/{tag}^{{}}')
    if not remote:
        command('gh', 'api', '--method', 'POST', f'repos/{REPO}/git/refs',
                '-f', f'ref=refs/tags/{tag}', '-f', f'sha={commit}')
    # Fetch only this public tag. Refuse any competing update.
    command('git', 'fetch', 'origin', f'refs/tags/{tag}:refs/tags/{tag}')
    local = command('git', 'rev-parse', '--verify', f'refs/tags/{tag}^{{commit}}')
    remote_commit = command('gh', 'api', f'repos/{REPO}/commits/{tag}', '--jq', '.sha')
    require(local == commit and remote_commit == commit, 'Tag does not identify the exact tested source')
    # The authenticated listing includes drafts. A transport failure must stop
    # the job instead of being interpreted as permission to create a release.
    releases = command('gh', 'api', '--paginate', f'repos/{REPO}/releases?per_page=100',
                       '--jq', '.[].tag_name').splitlines()
    require(releases.count(tag) <= 1, 'Conflicting GitHub releases require review')
    return tag in releases


def unsigned_archive(folder: Path, version: str) -> Path:
    """Locate the single package even when Actions preserves a common parent."""
    matches = list(folder.rglob('*-unsigned.tar.gz'))
    require(len(matches) == 1 and matches[0].name == f'{APP_ID}-{version}-unsigned.tar.gz',
            'Expected exactly one native CI archive for this version')
    path = matches[0]
    report = json.loads(path.with_name(path.name + '.json').read_text())
    require(report.get('appId') == APP_ID and report.get('version') == version
            and report.get('archive') == path.name and report.get('sha256') == sha256(path)
            and report.get('distributionStatus') == 'unsigned-review-build',
            'Unsigned package differs from the CI manifest')
    return path


def restore_generated(package: Path, version: str, root: Path = ROOT) -> None:
    """Reuse tested build outputs without installing npm packages in the signing job."""
    contents = inspect_archive(package, signed=False)
    require(contents['version'] == version, 'Unexpected native CI version')
    app = root / 'nextcloud' / APP_ID
    # Never extract the archive over source. Only the ignored, generated files
    # may be created. Every other packaged file must match the reviewed checkout.
    with tarfile.open(package, 'r:gz') as archive:
        for name, digest in contents['files'].items():
            target = app / name
            require(target.resolve().is_relative_to(app.resolve()) and not target.is_symlink(),
                    'Native package destination is unsafe')
            if name.startswith(('js/', 'css/', 'resources/licenses/')) or name == 'THIRD_PARTY_NOTICES.md':
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as output:
                    output.write(archive.extractfile(f'{APP_ID}/{name}').read())
            require(target.is_file() and sha256(target) == digest, f'CI file differs from checkout: {name}')


def signed_evidence(package: Path, folder: Path, source: dict) -> dict:
    """Verify every runtime byte and bind the signing receipt to the tested commit."""
    signed = folder / f"{APP_ID}-{source['version']}-signed.tar.gz"
    receipt = json.loads(signed.with_name(signed.name + '.json').read_text())
    result = compare_runtime(package, signed, source['version'])
    require(receipt.get('source', {}).get('commit') == source['commit']
            and receipt.get('sha256') == result['signedSha256']
            and receipt.get('files') == result['signedFiles'],
            'Signed artifact identity differs from the tested commit or runtime')
    return dict(result, sourceCommit=source['commit'], sourceTag=source['tag'])


def main() -> None:
    """Prepare GitHub outputs and release evidence with no implicit remote writes."""
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--create-tag', action='store_true')
    mode.add_argument('--restore-ci', type=Path)
    mode.add_argument('--verify-signed', type=Path)
    parser.add_argument('--ci-directory', type=Path)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    try:
        if args.restore_ci or args.verify_signed:
            version = source_version()
            if args.restore_ci:
                restore_generated(unsigned_archive(args.restore_ci, version), version)
                return
            if not args.ci_directory or not args.report:
                parser.error('--verify-signed needs --ci-directory and --report')
            source = {'version': version, 'tag': 'v' + version, 'commit': os.environ['SOURCE_COMMIT']}
            result = signed_evidence(unsigned_archive(args.ci_directory, version), args.verify_signed, source)
            args.report.write_text(json.dumps(result, indent=2) + '\n')
            print(json.dumps(result))
            return
        retry = args.create_tag and int(os.environ.get('GITHUB_RUN_ATTEMPT', '1')) > 1
        source = resolve(resume=retry)
        if args.create_tag:
            source['existing'] = str(create_tag(source)).lower()
        with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
            for key, value in source.items():
                out.write(f'{key}={value}\n')
        print(json.dumps(source))
    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as error:
        raise SystemExit(f'Release preparation stopped: {error}') from None


if __name__ == '__main__':
    main()
