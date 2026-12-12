#!/usr/bin/env python3
"""Run and follow one exact protected-tag pipeline without duplicate trigger retries."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import signal
import sys

from release_follow.follow import follow
from release_prepare.errors import PreparationError


def main() -> int:
    """Keep a public progress receipt even when the observer stops or times out."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preparation', type=Path, required=True)
    parser.add_argument('--action', choices=['release', 'release-and-update'], required=True)
    parser.add_argument('--previous-version', default='auto')
    parser.add_argument('--report', type=Path, default=Path('artifacts/full-release.json'))
    parser.add_argument('--timeout-minutes', type=int, default=840)
    args = parser.parse_args()
    latest = {'schemaVersion': 1, 'status': 'failed', 'remoteVerified': False, 'dryRun': False}

    def save(report):
        """Atomically replace a credential-free receipt, preserving terminal failure."""
        latest.clear()
        latest.update(report)
        args.report.parent.mkdir(parents=True, exist_ok=True)
        temporary = args.report.with_suffix(args.report.suffix + '.tmp')
        temporary.write_text(json.dumps(report, indent=2) + '\n')
        temporary.replace(args.report)

    def interrupted(signum, frame):
        """Let normal cleanup report a canceled observer without canceling the release."""
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, interrupted)
    try:
        if args.preparation.stat().st_size > 1_000_000:
            raise PreparationError('Preparation receipt is larger than the supported limit.')
        preparation = json.loads(args.preparation.read_text())
        result = follow(preparation, args.action, args.previous_version,
                        timeout_seconds=args.timeout_minutes * 60, progress=save)
    except KeyboardInterrupt:
        result = dict(latest, status='interrupted', message='Observer interrupted; the remote release was not canceled.')
    except (OSError, ValueError, PreparationError):
        result = dict(latest, status='failed', message='Release follow preflight or receipt could not be verified.')
    save(result)
    print(json.dumps({key: result[key] for key in ('status', 'tag', 'pipelineId', 'pipelineUrl') if key in result}))
    return 0 if result['status'] == 'succeeded' else 1


if __name__ == '__main__':
    sys.exit(main())
