"""Create deterministic version commits and atomically publish guarded refs."""
from __future__ import annotations

import base64
from contextlib import contextmanager
import os
from pathlib import Path
import re
import subprocess
import tempfile

from .errors import PreparationError
from .version import NATIVE, public_source_links, update, validate

SHA = re.compile(r'[0-9a-f]{40}')


def run(root: Path, *args: str, env: dict | None = None, input: str | None = None) -> str:
    """Run Git with bounded, captured diagnostics; never print transport details."""
    try:
        result = subprocess.run(['git', *args], cwd=root, env=env, input=input,
                                capture_output=True, text=True, timeout=180, check=True)
    except (OSError, subprocess.SubprocessError):
        raise PreparationError('A Git preparation operation failed; inspect the source and selected refs before retrying.') from None
    return result.stdout.strip()


def clean_head(root: Path) -> str:
    """Reject dirty sources, including untracked files that could enter a release."""
    if run(root, 'status', '--porcelain', '--untracked-files=all'):
        raise PreparationError('Release preparation requires a clean committed source checkout.')
    head = run(root, 'rev-parse', 'HEAD')
    if not SHA.fullmatch(head):
        raise PreparationError('The source must identify one complete Git commit.')
    return head


@contextmanager
def worktree(root: Path, commit: str):
    """Keep generated version edits separate from the operator's checkout."""
    with tempfile.TemporaryDirectory(prefix='vansor-release-') as directory:
        target = Path(directory) / 'source'
        run(root, 'worktree', 'add', '--quiet', '--detach', str(target), commit)
        try:
            yield target
        finally:
            run(root, 'worktree', 'remove', '--force', str(target))


def allowed_path(name: str, version: str) -> bool:
    """Only release-owned metadata and its exact generated mirrors may change."""
    if name in {
        'package.json', 'package-lock.json', 'shared/constants.js', 'AGENTS.md',
        'README.md', 'CHANGELOG.md', 'docs/API_CONTRACT.md', 'docs/release-status.json',
        str(NATIVE / 'appinfo/info.xml'), str(NATIVE / 'lib/AppInfo/Application.php'),
        str(NATIVE / 'docs/AGENTS.md'), str(NATIVE / 'CHANGELOG.md'),
        str(NATIVE / 'docs/API_CONTRACT.md'),
        'docs/downloads/vansor-agent-import-kit-' + version + '.zip',
        str(NATIVE / 'docs/relations-workspace-skill.zip'),
    }:
        return True
    return any(name.startswith(prefix) for prefix in (
        'docs/import-templates/', str(NATIVE / 'docs/import-templates') + '/',
        'docs/agent-skill/', str(NATIVE / 'docs/agent-skill') + '/',
    ))


def candidate(root: Path, requested: str, *, public_url: str | None = None) -> dict:
    """Calculate an exact candidate commit; do not move a local or remote ref."""
    base = clean_head(root)
    with worktree(root, base) as target:
        previous, version = update(target, requested)
        if public_url is not None:
            public_source_links(target, version, public_url)
            validate(target, version)
        changed = set(filter(None, run(target, 'diff', '--name-only', '-z').split('\0')))
        changed.update(filter(None, run(target, 'ls-files', '--others', '--exclude-standard', '-z').split('\0')))
        if len(changed) > 100 or any(not allowed_path(path, version) for path in changed):
            raise PreparationError('Version generation changed a file outside the release metadata contract.')
        commit = base
        if changed:
            run(target, 'add', '--', *sorted(changed))
            tree = run(target, 'write-tree')
            # Fixed parent-derived metadata gives retries exactly the same SHA.
            instant = str(int(run(root, 'show', '-s', '--format=%ct', base)) + 1) + ' +0000'
            env = dict(os.environ, GIT_AUTHOR_NAME='VANSOR Release Bot',
                       GIT_AUTHOR_EMAIL='release-bot@example.invalid', GIT_AUTHOR_DATE=instant,
                       GIT_COMMITTER_NAME='VANSOR Release Bot',
                       GIT_COMMITTER_EMAIL='release-bot@example.invalid', GIT_COMMITTER_DATE=instant)
            commit = run(target, '-c', 'commit.gpgSign=false', 'commit-tree', tree, '-p', base,
                         env=env, input=f'Prepare VANSOR Workspace {version}\n\nSource: {base}\n')
            if run(root, 'rev-parse', commit + '^') != base:
                raise PreparationError('Release preparation did not retain the exact source parent.')
        return {'previousCommit': base, 'commit': commit, 'version': version,
                'previousVersion': previous, 'tag': 'v' + version, 'changedFiles': sorted(changed),
                'publicSourceConfigured': public_url is not None}


def push_environment(remote: str, token: str) -> dict:
    """Scope HTTPS credentials to one verified URL, without command-line secrets."""
    if not token or len(token) > 4096 or any(not 33 <= ord(char) <= 126 for char in token):
        raise PreparationError('Configure the protected masked RELEASE_REPOSITORY_TOKEN.')
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(('GIT_CONFIG_', 'GIT_TRACE')) and key not in {'GIT_CURL_VERBOSE'}}
    auth = base64.b64encode(('oauth2:' + token).encode()).decode()
    settings = [
        ('http.followRedirects', 'false'), ('http.extraHeader', ''),
        ('http.' + remote + '.extraHeader', 'Authorization: Basic ' + auth),
        ('credential.helper', ''),
    ]
    env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull,
               GIT_TERMINAL_PROMPT='0', GIT_ASKPASS='/bin/false', SSH_ASKPASS='/bin/false',
               GIT_CONFIG_COUNT=str(len(settings)))
    for index, (key, value) in enumerate(settings):
        env[f'GIT_CONFIG_KEY_{index}'] = key
        env[f'GIT_CONFIG_VALUE_{index}'] = value
    return env


def atomic_push(root: Path, remote: str, branch: str, plan: dict, token: str) -> bool:
    """Compare branch and absent-tag refs atomically; an uncertain result is reconciled by reads."""
    args = ['git', 'push', '--atomic', '--porcelain',
            '--force-with-lease=refs/heads/' + branch + ':' + plan['previousCommit'],
            '--force-with-lease=refs/tags/' + plan['tag'] + ':', '-o', 'ci.skip', remote,
            plan['commit'] + ':refs/heads/' + branch, plan['commit'] + ':refs/tags/' + plan['tag']]
    try:
        result = subprocess.run(args, cwd=root, env=push_environment(remote, token),
                                capture_output=True, timeout=180, check=False)
        return result.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False
