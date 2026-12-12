"""Update authoritative release metadata without rewriting historical evidence."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape
from pathlib import Path

from .errors import PreparationError

STABLE = re.compile(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)')
NATIVE = Path('nextcloud/vansor_relations')


def stable_version(value: str) -> tuple[int, int, int]:
    """Accept only bounded stable SemVer, not tags, prereleases or expressions."""
    if not isinstance(value, str) or len(value) > 40 or not STABLE.fullmatch(value):
        raise PreparationError('Select current or an explicit stable version such as 0.1.6.')
    return tuple(int(part) for part in value.split('.'))


def current_version(root: Path) -> str:
    """Read and validate the frontend's authoritative release version."""
    value = json.loads((root / 'package.json').read_text())['version']
    stable_version(value)
    return value


def replace_once(path: Path, old: str, new: str) -> None:
    """Fail on unexpected input instead of silently publishing stale metadata."""
    text = path.read_text()
    if text.count(old) != 1:
        raise PreparationError(f'Expected exactly one current version declaration in {path.name}.')
    path.write_text(text.replace(old, new, 1))


def write_json(path: Path, data: dict) -> None:
    """Keep generated JSON readable and deterministic."""
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')


def command(root: Path, args: list[str]) -> None:
    """Run a bounded public generator/check without leaking command output."""
    try:
        subprocess.run(args, cwd=root, capture_output=True, check=True, timeout=180)
    except (OSError, subprocess.SubprocessError):
        raise PreparationError('Release metadata generation or validation failed; run the documented checks locally.') from None


def validate(root: Path, version: str) -> None:
    """Require matching runtime, lockfile, generated contracts and source mirrors."""
    package = json.loads((root / 'package.json').read_text())
    lock = json.loads((root / 'package-lock.json').read_text())
    native = ET.parse(root / NATIVE / 'appinfo/info.xml').getroot()
    if (package['version'] != version or lock['version'] != version
            or lock['packages']['']['version'] != version
            or native.findtext('version') != version or native.findtext('id') != 'vansor_relations'):
        raise PreparationError('Package, lockfile and native app versions do not agree.')
    contract = json.loads((root / 'docs/import-templates/import-contract.json').read_text())
    if contract.get('appVersion') != version:
        raise PreparationError('The generated import contract does not match the release.')
    command(root, ['node', 'scripts/check-source.mjs'])
    command(root, [sys.executable, 'scripts/check-document-mirrors.py'])
    command(root, [sys.executable, 'scripts/package-agent-skill.py', '--source', 'docs/agent-skill', '--check'])


def reset_status(root: Path, version: str, previous: str) -> None:
    """Never transfer the preceding candidate's passed evidence to a new version."""
    path = root / 'docs/release-status.json'
    data = json.loads(path.read_text())
    prior = data.get('verificationEvidence', {})
    data.update(version=version, sourceTag='v' + version, releaseChannel='candidate',
                stage='Release prepared; exact tagged-source verification pending',
                productionReady=False, nativePackageSigned=False, appStorePublished=False,
                productionReadinessScope='The new version requires its own CI, signing, Store and deployment receipts.',
                localValidation='pending', verificationEvidence={}, previousSourceVersion=previous,
                priorCandidateVerification=prior, sourceIteration=0,
                remoteChangesPerformed=False, productionChangesPerformed=False)
    for key in ('baseCommit', 'baseCandidateCommit', 'sourceArchive'):
        data.pop(key, None)
    if isinstance(data.get('guides'), dict):
        data['guides'].pop('handoff', None)
    write_json(path, data)


def public_source_links(root: Path, version: str, canonical: str) -> None:
    """Set current app metadata from the caller's verified public GitLab project."""
    # The publisher supplies this only after GitLab project/origin/path verification.
    # Keep historical guide links unchanged; current docs resolve at the immutable tag.
    import urllib.parse
    parsed = urllib.parse.urlsplit(canonical)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or canonical.endswith('/')
            or any(char.isspace() for char in canonical) or '..' in parsed.path.split('/')):
        raise PreparationError('Current public release links require the verified GitLab project URL.')
    prefix = canonical + '/-/blob/v' + version + '/'
    links = {'user': prefix + 'docs/OVERVIEW.md', 'admin': prefix + 'docs/INSTALL.md',
             'developer': prefix + 'CONTRIBUTING.md', 'website': canonical,
             'bugs': canonical + '/-/issues', 'repository': canonical + '.git'}
    path = root / NATIVE / 'appinfo/info.xml'
    text = path.read_text()
    for tag, value in links.items():
        text, count = re.subn(r'(<'+tag+r'\b[^>]*>)[^<]*(</'+tag+r'>)',
                              lambda match: match[1] + escape(value) + match[2], text)
        if count != 1:
            raise PreparationError('A current native public-source metadata link is missing or ambiguous.')
    path.write_text(text)


def update(root: Path, requested: str) -> tuple[str, str]:
    """Prepare current or a newer release inside an isolated disposable worktree."""
    old = current_version(root)
    version = old if requested == 'current' else requested
    if stable_version(version) < stable_version(old):
        raise PreparationError('A release version cannot be lower than the current source version.')
    validate(root, old)
    if version == old:
        return old, version
    package = json.loads((root / 'package.json').read_text())
    package['version'] = version
    write_json(root / 'package.json', package)
    lock = json.loads((root / 'package-lock.json').read_text())
    lock['version'] = lock['packages']['']['version'] = version
    write_json(root / 'package-lock.json', lock)
    for relative, before, after in (
        ('shared/constants.js', f"export const VERSION = '{old}';", f"export const VERSION = '{version}';"),
        (NATIVE / 'lib/AppInfo/Application.php', f"public const VERSION = '{old}';", f"public const VERSION = '{version}';"),
        (NATIVE / 'appinfo/info.xml', f'<version>{old}</version>', f'<version>{version}</version>'),
        ('docs/API_CONTRACT.md', f'Release version: **{old}**.', f'Release version: **{version}**.'),
    ):
        replace_once(root / relative, before, after)
    guide = root / 'AGENTS.md'
    text, count = re.subn(r'(guide targets contract \*\*\d+ / )' + re.escape(old) + r'(\*\*)',
                          lambda match: match[1] + version + match[2], guide.read_text())
    if count != 1:
        raise PreparationError('The current agent guide version declaration is missing or ambiguous.')
    guide.write_text(text)
    readme = root / 'README.md'
    text = readme.read_text().replace('Current source candidate: ' + old, 'Current source candidate: ' + version)
    text = text.replace('**VANSOR Workspace ' + old + '**', '**VANSOR Workspace ' + version + '**')
    readme.write_text(text)
    changelog = root / 'CHANGELOG.md'
    lines = changelog.read_text().splitlines(keepends=True)
    lines[1:1] = [f'\n## {version}\n\n', f'- Prepare release metadata from {old}; exact-version CI and publication receipts establish release acceptance.\n']
    changelog.write_text(''.join(lines))
    reset_status(root, version, old)
    for source, target in [('AGENTS.md', NATIVE / 'docs/AGENTS.md'),
                           ('CHANGELOG.md', NATIVE / 'CHANGELOG.md'),
                           ('docs/API_CONTRACT.md', NATIVE / 'docs/API_CONTRACT.md')]:
        shutil.copyfile(root / source, root / target)
    command(root, ['node', 'scripts/generate-import-kit.mjs'])
    for source, target in [('import-contract.json', 'import-contract.json'),
                           ('agent-instructions.md', 'import-instructions.md')]:
        shutil.copyfile(root / 'docs/import-templates' / source, root / 'docs/agent-skill/assets' / target)
    command(root, [sys.executable, 'scripts/package-agent-skill.py', '--source', 'docs/agent-skill'])
    validate(root, version)
    return old, version
