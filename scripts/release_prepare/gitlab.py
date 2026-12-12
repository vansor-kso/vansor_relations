"""Bounded read-only GitLab policy and release-ref discovery."""
from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request

from .errors import PreparationError
from .transport import NoRedirect
from .version import STABLE, stable_version


def https_url(value: str) -> urllib.parse.SplitResult:
    """Validate a credential-free HTTPS origin and path before authentication."""
    if not isinstance(value, str):
        raise PreparationError('GitLab release URLs must be HTTPS strings.')
    try:
        result = urllib.parse.urlsplit(value)
        valid = (result.scheme == 'https' and result.hostname and not result.username
                 and not result.password and not result.query and not result.fragment
                 and not any(char.isspace() for char in value)
                 and '..' not in result.path.split('/') and '\\' not in value)
        result.port
    except (ValueError, TypeError):
        valid = False
    if not valid:
        raise PreparationError('GitLab release URLs must be explicit HTTPS URLs without embedded credentials.')
    return result


class GitLab:
    """Read one configured project; this client never mutates access or repository refs."""

    def __init__(self, api_url: str, project_id: str, token: str):
        """Validate the project-scoped endpoint and keep the token out of public state."""
        self.origin = https_url(api_url)
        if (not self.origin.path.rstrip('/').endswith('/api/v4')
                or not re.fullmatch(r'[1-9][0-9]*', project_id)):
            raise PreparationError('CI_API_V4_URL and CI_PROJECT_ID must identify the selected GitLab project.')
        if not token or len(token) > 4096 or any(not 33 <= ord(char) <= 126 for char in token):
            raise PreparationError('Configure the protected masked RELEASE_REPOSITORY_TOKEN.')
        self.base = api_url.rstrip('/') + '/projects/' + project_id
        self.project_id = project_id
        self._token = token

    def get(self, path: str = '', *, missing: bool = False):
        """Read bounded JSON without printing private API errors or headers."""
        if path and (not path.startswith('/') or path.startswith('//') or '..' in path):
            raise PreparationError('Invalid project API path.')
        request = urllib.request.Request(self.base + path, headers={'PRIVATE-TOKEN': self._token})
        try:
            with urllib.request.build_opener(NoRedirect()).open(request, timeout=60) as response:
                data = response.read(2_000_001)
            if len(data) > 2_000_000:
                raise PreparationError('GitLab metadata exceeded the bounded release-check limit.')
            return json.loads(data)
        except urllib.error.HTTPError as error:
            if missing and error.code == 404:
                return None
            raise PreparationError(f'GitLab metadata could not be verified (HTTP {error.code}).') from None
        except (OSError, TimeoutError, ValueError):
            raise PreparationError('GitLab metadata could not be verified; no further mutation is allowed.') from None

    def collection(self, path: str) -> list[dict]:
        """Require a complete paginated inventory instead of guessing beyond its cap."""
        result = []
        for page in range(1, 101):
            values = self.get(path + f'?per_page=100&page={page}')
            if not isinstance(values, list) or not all(isinstance(item, dict) for item in values):
                raise PreparationError('GitLab returned invalid release policy metadata.')
            result.extend(values)
            if len(values) < 100:
                return result
        raise PreparationError('GitLab release policy inventory exceeded its 10,000-entry limit.')

    def project(self, branch: str, project_path: str) -> str:
        """Require the selected public project, current default branch and matching HTTPS remote."""
        item = self.get()
        if (not isinstance(item, dict) or str(item.get('id')) != self.project_id
                or item.get('visibility') != 'public' or item.get('default_branch') != branch
                or item.get('path_with_namespace') != project_path):
            raise PreparationError('Release preparation requires this public project and its default branch.')
        remote = item.get('http_url_to_repo', '')
        parsed = https_url(remote)
        prefix = self.origin.path.rstrip('/')[:-len('/api/v4')]
        if (parsed.netloc != self.origin.netloc or parsed.path != prefix + '/' + project_path + '.git'):
            raise PreparationError('The Git repository URL does not belong to the configured GitLab origin.')
        return remote

    def branch(self, name: str) -> dict:
        """Read effective branch protection and its current commit."""
        item = self.get('/repository/branches/' + urllib.parse.quote(name, safe=''))
        if (not isinstance(item, dict) or item.get('name') != name or item.get('protected') is not True
                or not isinstance(item.get('commit'), dict)
                or not isinstance(item['commit'].get('id'), str)
                or not re.fullmatch(r'[0-9a-f]{40}', item['commit']['id'])):
            raise PreparationError('The selected default branch must be protected and readable.')
        return item

    def tag(self, name: str) -> dict | None:
        """Read one immutable release tag, including effective protection."""
        item = self.get('/repository/tags/' + urllib.parse.quote(name, safe=''), missing=True)
        if item is not None and (not isinstance(item, dict) or item.get('name') != name):
            raise PreparationError('GitLab returned an unexpected release tag.')
        return item

    def require_unambiguous_tag(self, name: str) -> None:
        """Reject a same-named branch before GitLab resolves a pipeline tag ref."""
        item = self.get('/repository/branches/' + urllib.parse.quote(name, safe=''), missing=True)
        if item is not None:
            raise PreparationError('A branch has the release tag name; GitLab cannot select that tag unambiguously.')

    def require_tag_policy(self, tag: str) -> None:
        """Require existing matching protection; never broaden it to enable a release."""
        for policy in self.collection('/protected_tags'):
            pattern = policy.get('name')
            levels = policy.get('create_access_levels', [])
            if (isinstance(pattern, str) and len(pattern) <= 255
                    and re.fullmatch(re.escape(pattern).replace(r'\*', '.*'), tag)
                    and isinstance(levels, list)
                    and any(isinstance(level, dict) and any(isinstance(level.get(key), int) and level[key] > 0
                            for key in ('access_level', 'user_id', 'group_id', 'deploy_key_id')) for level in levels)):
                return
        raise PreparationError('Configure a protected v* tag rule with authorized release access before preparation.')

    def require_latest(self, version: str) -> None:
        """Reject a release below any stable tag already present in the repository."""
        selected = stable_version(version)
        for item in self.collection('/repository/tags'):
            name = item.get('name', '')
            if isinstance(name, str) and name.startswith('v') and STABLE.fullmatch(name[1:]):
                if stable_version(name[1:]) > selected:
                    raise PreparationError('A newer stable release tag already exists; choose a newer source version.')
