#!/usr/bin/env python3
"""Compare a trusted signed candidate to the exact unsigned CI artifact."""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
from pathlib import Path

from release_acceptance.artifacts import VERSION, compare_runtime, require, sha256


def verify_source_report(path: Path, archive: Path, version: str, commit: str) -> dict:
    """Bind the tested archive bytes to the successful source job's exact source identity."""
    require(path.is_file() and 0 < path.stat().st_size <= 1_000_000, 'Source check report is unavailable or too large')
    report = json.loads(path.read_text())
    require(isinstance(report, dict) and report.get('status') == 'passed'
            and report.get('sourceCommit') == commit and report.get('version') == version,
            'Source checks did not pass for this exact source commit and version')
    evidence = report.get('unsignedArchive')
    require(isinstance(evidence, dict) and evidence.get('name') == archive.name
            and evidence.get('sha256') == sha256(archive),
            'Unsigned archive differs from the exact artifact recorded by source checks')
    return report


def verify(unsigned: Path, directory: Path, tag: str, commit: str,
           nextcloud: Path, source_report: Path, php: str = 'php') -> dict:
    """Verify source provenance, trusted signing and complete byte equivalence."""
    require(tag.startswith('v') and VERSION.fullmatch(tag[1:]) is not None,
            'Select a stable v<major.minor.patch> release tag')
    require(re.fullmatch(r'[0-9a-f]{40}', commit) is not None,
            'Provide the exact tested source commit')
    verify_source_report(source_report, unsigned, tag[1:], commit)
    spec = importlib.util.spec_from_file_location('release_upload_checker',
                                                Path(__file__).with_name('draft-release.py'))
    checker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(checker)
    candidate, _ = checker.validate_candidate(directory, tag)
    require(candidate['source']['commit'] == commit,
            'Signed candidate source differs from the tested commit')
    result = compare_runtime(unsigned, directory / candidate['archive'], tag[1:])
    checker.verify_trusted_archive(directory, candidate, nextcloud, php)
    result.update(sourceCommit=commit, sourceTag=tag, trustedSignedArchiveVerified=True,
                  sourceReportSha256=sha256(source_report), sourceReportVerified=True,
                  unsignedArtifactOrigin='Exact hash recorded by successful source_checks and required needs:artifacts')
    return result


def main() -> None:
    """Save bounded public evidence even if the comparison gate fails."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--unsigned-archive', type=Path, required=True)
    parser.add_argument('--signed-directory', type=Path, required=True)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--source-commit', required=True)
    parser.add_argument('--source-report', type=Path, required=True)
    parser.add_argument('--nextcloud-root', type=Path, required=True)
    parser.add_argument('--php', default='php')
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report = {'status': 'failed', 'appId': 'vansor_relations'}
    try:
        report = verify(args.unsigned_archive, args.signed_directory, args.tag,
                        args.source_commit, args.nextcloud_root, args.source_report, args.php)
    except Exception as error:
        report['errorType'] = type(error).__name__
        report['error'] = 'Release artifact equivalence or trusted signature verification failed.'
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    if report['status'] != 'passed':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
