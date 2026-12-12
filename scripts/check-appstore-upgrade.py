#!/usr/bin/env python3
"""Verify an ordinary Store app update and coordinated restore in an isolated server."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from release_acceptance.artifacts import VERSION
from release_acceptance.baselines import load_receipt
from release_acceptance.store_upgrade import publication_inputs, run


def main() -> None:
    """Keep production credentials out and retain a public-safe acceptance receipt."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publication-report', type=Path, required=True)
    parser.add_argument('--baseline-report', type=Path, required=True,
                        help='Prior signed release captured before candidate publication')
    parser.add_argument('--previous-version', default='auto', help='Optional check against the captured prior version')
    parser.add_argument('--nextcloud-version', default='35.0.3')
    parser.add_argument('--wait-for-catalogue-minutes', type=int, default=240)
    parser.add_argument('--target', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--php', default='php')
    parser.add_argument('--server-archive', type=Path, help='Reuse a cached official server archive after checksum verification')
    args = parser.parse_args()
    if not VERSION.fullmatch(args.nextcloud_version) or not 0 <= args.wait_for_catalogue_minutes <= 240:
        parser.error('Use a stable Nextcloud version and a catalogue wait between 0 and 240 minutes')
    if args.previous_version != 'auto' and not VERSION.fullmatch(args.previous_version):
        parser.error('--previous-version must be auto or a stable major.minor.patch version')
    os.umask(0o077)
    sys.dont_write_bytecode = True
    report = {'status': 'failed', 'suite': 'ordinary-store-upgrade-and-restore',
              'appId': 'vansor_relations', 'nextcloudVersion': args.nextcloud_version,
              'upgradeMethod': 'official-occ-app-update', 'productionAccessed': False,
              'phase': 'validate-publication-and-captured-baseline', 'checks': []}
    try:
        publication = publication_inputs(args.publication_report)
        report.update(expectedVersion=publication['version'], expectedArchiveSha256=publication['sha256'],
                      sourceCommit=publication['sourceCommit'], downloadUrl=publication['download'])
        captured = load_receipt(args.baseline_report, publication['version'], publication['sourceCommit'], args.previous_version)
        report['baselineSource'] = captured['source']
        run(publication, args.target.resolve(), report, report_path=args.report, baseline=captured['baseline'],
            nextcloud_version=args.nextcloud_version, php=args.php, wait_minutes=args.wait_for_catalogue_minutes,
            server_archive=args.server_archive)
    except Exception as error:
        report.update(status='failed', errorType=type(error).__name__,
                      error=str(error) if isinstance(error, ValueError) else
                      'Isolated Store update or coordinated restore acceptance failed; see the last recorded phase.')
    finally:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    if report['status'] != 'passed':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
