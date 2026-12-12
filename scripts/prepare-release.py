#!/usr/bin/env python3
"""Prepare current/new release metadata and optionally publish protected GitLab refs."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from release_prepare.errors import PreparationError
from release_prepare.prepare import prepare

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    """Write sanitized evidence and optional dotenv values; never print credentials."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', default='current', help='current or an explicit newer stable SemVer')
    parser.add_argument('--publish', action='store_true', help='Atomically update the protected default branch and create its release tag')
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--dotenv', type=Path)
    args = parser.parse_args()
    report = {'schemaVersion': 1, 'appId': 'vansor_relations', 'status': 'failed',
              'remoteVerified': False, 'verificationPending': True, 'dryRun': not args.publish}
    exit_code = 0
    try:
        report = prepare(ROOT, args.version, publish=args.publish)
        if args.dotenv:
            args.dotenv.parent.mkdir(parents=True, exist_ok=True)
            args.dotenv.write_text('RELEASE_TAG=' + report['tag'] + '\nRELEASE_COMMIT=' + report['commit']
                                  + '\nRELEASE_VERSION=' + report['version'] + '\n')
    except (PreparationError, OSError, ValueError, KeyError) as error:
        exit_code = 1
        report['error'] = str(error) if isinstance(error, PreparationError) else 'Release preparation failed; inspect committed metadata and configuration.'
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    if exit_code:
        raise SystemExit(exit_code)


if __name__ == '__main__':
    main()
