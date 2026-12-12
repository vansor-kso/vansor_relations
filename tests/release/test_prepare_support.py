"""Temporary committed source fixtures for real release preparation checks."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))


def git(root: Path, *args: str) -> str:
    """Use actual isolated Git repositories without network access."""
    result = subprocess.run(['git', *args], cwd=root, capture_output=True, text=True, check=True,
                            env=dict(os.environ, GIT_AUTHOR_NAME='Fixture', GIT_AUTHOR_EMAIL='fixture@example.invalid',
                                     GIT_COMMITTER_NAME='Fixture', GIT_COMMITTER_EMAIL='fixture@example.invalid'))
    return result.stdout.strip()


def source_fixture() -> tuple[tempfile.TemporaryDirectory, Path]:
    """Copy only ordinary source and make one local commit for worktree tests."""
    temporary = tempfile.TemporaryDirectory(prefix='release-source-test-')
    root = Path(temporary.name) / 'source'
    shutil.copytree(ROOT, root, ignore=shutil.ignore_patterns(
        '.git', 'node_modules', '.npm', 'build', 'dist', 'artifacts', '__pycache__', '.docker-review',
        '.openai', '.codex', '.agents', '.sites-runtime', '.wrangler'))
    git(root, 'init', '--quiet', '-b', 'main')
    git(root, 'add', '.')
    git(root, 'commit', '--quiet', '-m', 'Committed fictional source fixture')
    return temporary, root


def next_version(root: Path) -> str:
    """Advance the current source patch version without a hard-coded release."""
    version = json.loads((root / 'package.json').read_text())['version']
    major, minor, patch = (int(value) for value in version.split('.'))
    return f'{major}.{minor}.{patch + 1}'


def context(root: Path) -> dict:
    """Return a fictional protected manual pipeline, never actual credentials."""
    return {'CI': 'true', 'CI_DEFAULT_BRANCH': 'main', 'CI_COMMIT_BRANCH': 'main',
            'CI_COMMIT_REF_PROTECTED': 'true', 'CI_PIPELINE_SOURCE': 'web',
            'CI_COMMIT_SHA': git(root, 'rev-parse', 'HEAD'),
            'CI_API_V4_URL': 'https://gitlab.example.invalid/api/v4', 'CI_PROJECT_ID': '17',
            'CI_PROJECT_PATH': 'fixture/workspace',
            'RELEASE_REPOSITORY_TOKEN': 'fictional-test-token'}


class FakeGitLab:
    """Model read-only policy/ref responses without reaching any real repository."""

    def __init__(self, source: str, tag_results: list):
        """Retain an explicit ordered sequence for preflight/reconciliation reads."""
        self.source = source
        self.tag_results = list(tag_results)
        self.events = []

    def project(self, branch, project_path):
        """Return the one fictional HTTPS repository."""
        self.events.append('project')
        return 'https://gitlab.example.invalid/fixture/workspace.git'

    def branch(self, branch):
        """Expose the simulated current protected branch head."""
        self.events.append('branch')
        return {'name': branch, 'protected': True, 'commit': {'id': self.source}}

    def require_tag_policy(self, tag):
        """Record that protection was checked before a push."""
        self.events.append('policy')

    def require_latest(self, version):
        """Record that the release cannot go backwards."""
        self.events.append('latest')

    def require_unambiguous_tag(self, tag):
        """Record that no branch shares the selected release tag name."""
        self.events.append('unambiguous')

    def tag(self, name):
        """Supply preflight and uncertain-outcome reconciliation separately."""
        self.events.append('tag')
        value = self.tag_results.pop(0)
        if isinstance(value, Exception):
            raise value
        return value
