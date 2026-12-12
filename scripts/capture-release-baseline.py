#!/usr/bin/env python3
"""Capture the currently published prior signed release before publishing its successor."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from release_acceptance.baselines import capture


def main() -> None:
    """Persist immutable, public-safe baseline evidence or a failed gate receipt."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target-version', required=True)
    parser.add_argument('--source-commit', required=True)
    parser.add_argument('--previous-version', default='auto')
    parser.add_argument('--nextcloud-root', type=Path, required=True)
    parser.add_argument('--php', default='php')
    parser.add_argument('--api-url', default=os.environ.get('CI_API_V4_URL', ''))
    parser.add_argument('--project-id', default=os.environ.get('CI_PROJECT_ID', ''))
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    report, original = {'status': 'failed', 'appId': 'vansor_relations'}, None
    try:
        report, original = capture(args.target_version, args.source_commit, args.nextcloud_root,
                                   php=args.php, previous=args.previous_version,
                                   api_url=args.api_url, project_id=args.project_id)
    except Exception as error:
        report.update(errorType=type(error).__name__,
                      error=str(error) if isinstance(error, ValueError) else 'Prior-release capture or trusted verification failed.')
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_bytes(original if original is not None else (json.dumps(report, indent=2) + '\n').encode())
    print(json.dumps({'status': report['status'], 'targetVersion': report.get('targetVersion'),
                      'priorVersion': report.get('baseline', {}).get('version'),
                      'reusedImmutableReceipt': original is not None,
                      **({'error': report['error']} if 'error' in report else {})}, indent=2))
    if report['status'] != 'captured':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
