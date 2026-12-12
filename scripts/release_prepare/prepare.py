"""Connect exact local release preparation to protected GitLab ref publication."""
from __future__ import annotations

import os
from pathlib import Path
import re

from .errors import PreparationError
from .git import atomic_push, candidate, clean_head, run
from .gitlab import GitLab


def ci_context(root: Path, env: dict) -> tuple[str, str]:
    """Only a deliberate protected-default-branch pipeline may create release refs."""
    branch = env.get('CI_DEFAULT_BRANCH', '')
    source = env.get('CI_COMMIT_SHA', '')
    project_path = env.get('CI_PROJECT_PATH', '')
    if (env.get('CI') != 'true' or env.get('CI_COMMIT_REF_PROTECTED') != 'true'
            or env.get('CI_COMMIT_BRANCH') != branch or not branch
            or env.get('CI_PIPELINE_SOURCE') not in {'web', 'api'}
            or not re.fullmatch(r'[0-9a-f]{40}', source)
            or len(project_path) > 512
            or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)+', project_path)):
        raise PreparationError('Start release preparation from a protected default-branch web/API pipeline.')
    run(root, 'check-ref-format', '--branch', branch)
    if clean_head(root) != source:
        raise PreparationError('The checked-out source does not match this pipeline commit.')
    return branch, source


def matching_tag(item: dict | None, plan: dict) -> bool:
    """An existing protected tag is reusable only for the exact prepared commit."""
    if item is None:
        return False
    if (not isinstance(item, dict) or item.get('name') != plan['tag'] or item.get('protected') is not True
            or not isinstance(item.get('commit'), dict) or item['commit'].get('id') != plan['commit']):
        raise PreparationError('The release tag already exists with different source or protection; it will not be replaced.')
    return True


def prepare(root: Path, requested: str, *, publish: bool = False, env: dict | None = None,
            client: GitLab | None = None, push=atomic_push) -> dict:
    """Prepare a plan, or atomically publish it once after policy/identity checks."""
    env = dict(os.environ) if env is None else env
    branch = ''
    api = None
    remote = None
    if publish:
        branch, source = ci_context(root, env)
        token = env.get('RELEASE_REPOSITORY_TOKEN', '')
        api = client or GitLab(env.get('CI_API_V4_URL', ''), env.get('CI_PROJECT_ID', ''), token)
        remote = api.project(branch, env['CI_PROJECT_PATH'])
    plan = candidate(root, requested, public_url=remote[:-4] if remote else None)
    report = dict(plan, schemaVersion=1, appId='vansor_relations',
                  status='planned', remoteVerified=False, repositoryUpdated=False,
                  existingTagReused=False, verificationPending=True, dryRun=True,
                  projectPath=env.get('CI_PROJECT_PATH') if publish else None)
    if not publish:
        return report
    if source != plan['previousCommit']:
        raise PreparationError('The source changed while release preparation was running.')
    branch_state = api.branch(branch)
    api.require_tag_policy(plan['tag'])
    api.require_unambiguous_tag(plan['tag'])
    api.require_latest(plan['version'])
    existing = api.tag(plan['tag'])
    if matching_tag(existing, plan):
        return dict(report, status='prepared', remoteVerified=True, existingTagReused=True, dryRun=False)
    if branch_state['commit']['id'] != source:
        raise PreparationError('The default branch advanced; start a new pipeline from its current source.')
    # Do not retry an uncertain push. One read reconciles the intended immutable tag.
    acknowledged = push(root, remote, branch, plan, token)
    try:
        settled = api.tag(plan['tag'])
        matched = matching_tag(settled, plan)
    except PreparationError:
        raise PreparationError('Repository push outcome could not be reconciled. Inspect the selected tag before retrying this job.') from None
    if not matched:
        suffix = 'The push was not acknowledged.' if not acknowledged else 'The new tag was not readable.'
        raise PreparationError('Release preparation did not verify the new tag. ' + suffix + ' Inspect repository refs before retrying.')
    return dict(report, status='prepared', remoteVerified=True, repositoryUpdated=True,
                pushAcknowledged=acknowledged, uncertainPushReconciled=not acknowledged, dryRun=False)
