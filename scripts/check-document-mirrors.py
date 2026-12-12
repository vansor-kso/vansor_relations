#!/usr/bin/env python3
"""Verify shipped contracts and import templates against their canonical sources.

Native-only administration guides and the native README are separate documents.
The operator skill's complete mirrors and ZIP have their own package --check gate.
"""
from __future__ import annotations

import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
NATIVE = Path('nextcloud/vansor_relations')
DOCS = (
    'API_CONTRACT.md', 'DOCUMENT_WORKSPACES.md', 'DOCUMENT_MIGRATION.md',
    'document-workspaces-api.md', 'agent-capabilities.json', 'AGENT_IMPORT.md',
)


def files(directory: Path) -> set[Path]:
    """List a complete template tree, rejecting missing roots and symbolic links."""
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError(f'Template directory is missing or unsafe: {directory.relative_to(ROOT)}')
    result = set()
    for path in directory.rglob('*'):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f'Unexpected template item: {path.relative_to(ROOT)}')
        if path.is_file():
            result.add(path.relative_to(directory))
    return result


def check() -> int:
    """Compare exact bytes and file sets without modifying either source or mirror."""
    pairs = [(Path('AGENTS.md'), NATIVE / 'docs/AGENTS.md'),
             (Path('CHANGELOG.md'), NATIVE / 'CHANGELOG.md')]
    pairs += [(Path('docs') / name, NATIVE / 'docs' / name) for name in DOCS]
    source, mirror = Path('docs/import-templates'), NATIVE / 'docs/import-templates'
    expected, actual = files(ROOT / source), files(ROOT / mirror)
    if actual != expected:
        missing, extra = sorted(map(str, expected - actual)), sorted(map(str, actual - expected))
        raise ValueError(f'Import template mirror differs; missing={missing}, extra={extra}')
    pairs += [(source / item, mirror / item) for item in sorted(expected)]
    failures = []
    for source, mirror in pairs:
        paths = ROOT / source, ROOT / mirror
        if any(path.is_symlink() or not path.is_file() for path in paths):
            failures.append(f'Missing or unsafe document pair: {source} -> {mirror}')
        elif paths[0].read_bytes() != paths[1].read_bytes():
            failures.append(f'Stale native document: {mirror} (source: {source})')
    if failures:
        raise ValueError('\n'.join(failures))
    return len(pairs)


def main() -> None:
    """Emit a compact CI result and a nonzero exit status for stale shipped content."""
    try:
        count = check()
    except ValueError as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1) from None
    print(json.dumps({'status': 'passed', 'mirroredFiles': count,
                      'scope': 'Canonical guides, contracts and import templates; read-only byte comparison'}))


if __name__ == '__main__':
    main()
