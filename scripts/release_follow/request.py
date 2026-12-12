"""Validate trusted preparation evidence and derive a stable release request."""
from __future__ import annotations

import hashlib
import json
import re

from release_prepare.errors import PreparationError
from release_prepare.gitlab import https_url
from release_prepare.version import stable_version

SHA = re.compile(r'[0-9a-f]{40}')
ID = re.compile(r'[1-9][0-9]{0,19}')
PATH = re.compile(r'[A-Za-z0-9_][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)+')
ACTIVE = {'created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'scheduled', 'manual'}
TERMINAL = {'success', 'failed', 'canceled', 'skipped'}


def request(preparation: dict, action: str, previous: str, env: dict) -> dict:
    """Bind one protected default-branch request to the exact prepared tag and SHA."""
    project = env.get('CI_PROJECT_PATH', '')
    source = env.get('CI_COMMIT_SHA', '')
    if (env.get('CI') != 'true' or env.get('CI_COMMIT_REF_PROTECTED') != 'true'
            or not env.get('CI_DEFAULT_BRANCH')
            or env.get('CI_COMMIT_BRANCH') != env['CI_DEFAULT_BRANCH']
            or env.get('CI_PIPELINE_SOURCE') not in {'web', 'api'}
            or not isinstance(project, str) or len(project) > 512 or not PATH.fullmatch(project)
            or not SHA.fullmatch(source)
            or any(not ID.fullmatch(env.get(key, '')) for key in ('CI_PROJECT_ID', 'CI_PIPELINE_ID', 'CI_JOB_ID'))
            or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_ .:-]{0,127}', env.get('CI_JOB_NAME', ''))):
        raise PreparationError('Follow releases only from a protected default-branch web/API pipeline job.')
    if (not isinstance(preparation, dict) or preparation.get('status') != 'prepared'
            or preparation.get('remoteVerified') is not True or preparation.get('dryRun') is not False
            or preparation.get('projectPath') != project or preparation.get('previousCommit') != source
            or not isinstance(preparation.get('commit'), str) or not SHA.fullmatch(preparation['commit'])
            or not isinstance(preparation.get('version'), str)):
        raise PreparationError('A verified preparation receipt for this project and source pipeline is required.')
    stable_version(preparation['version'])
    if preparation.get('tag') != 'v' + preparation['version']:
        raise PreparationError('Prepared release tag must match the stable version exactly.')
    if action not in {'release', 'release-and-update'}:
        raise PreparationError('Choose release or release-and-update to follow a tagged release.')
    if previous != 'auto' and stable_version(previous) >= stable_version(preparation['version']):
        raise PreparationError('The upgrade baseline must be older than the prepared release.')
    fields = [env['CI_PROJECT_ID'], env['CI_PIPELINE_ID'], action, preparation['tag'], preparation['commit'], previous]
    digest = hashlib.sha256(json.dumps(fields, separators=(',', ':')).encode()).hexdigest()[:16]
    nonce = f"r{env['CI_PROJECT_ID']}-{env['CI_PIPELINE_ID']}-{digest}"
    return {'schemaVersion': 1, 'appId': 'vansor_relations', 'status': 'preflight', 'action': action,
            'projectPath': project, 'projectId': int(env['CI_PROJECT_ID']),
            'sourcePipelineId': int(env['CI_PIPELINE_ID']), 'sourceCommit': source,
            'tag': preparation['tag'], 'commit': preparation['commit'], 'version': preparation['version'],
            'previousVersion': previous, 'requestNonce': nonce, 'pipelineName': f'VANSOR {action} {nonce}',
            'triggerAttempted': False, 'existingPipelineReused': False, 'remoteVerified': False,
            'dryRun': False, 'pipelineId': None, 'pipelineStatus': None}


def validate_pipeline(item: dict, report: dict, api_origin) -> dict:
    """Reject wrong project/ref/source/name/status before accepting any pipeline state."""
    if (not isinstance(item, dict) or type(item.get('id')) is not int or item['id'] <= 0
            or item.get('project_id') != report['projectId'] or item.get('source') != 'pipeline'
            or item.get('ref') != report['tag'] or item.get('sha') != report['commit']
            or item.get('name') != report['pipelineName'] or item.get('tag') is not True
            or item.get('status') not in ACTIVE | TERMINAL or item.get('yaml_errors')
            or (report.get('pipelineId') is not None and item['id'] != report['pipelineId'])):
        raise PreparationError('The downstream pipeline does not match the exact protected release request.')
    url = https_url(item.get('web_url', ''))
    prefix = api_origin.path.rstrip('/')[:-len('/api/v4')]
    expected = f"{prefix}/{report['projectPath']}/-/pipelines/{item['id']}"
    if url.netloc != api_origin.netloc or url.path != expected:
        raise PreparationError('The downstream pipeline URL does not identify this GitLab project.')
    return item


def validate_parent(item: dict, report: dict, env: dict) -> None:
    """Verify environment identities against the live parent pipeline before POST."""
    if (not isinstance(item, dict) or item.get('id') != report['sourcePipelineId']
            or item.get('project_id') != report['projectId'] or item.get('sha') != report['sourceCommit']
            or item.get('source') != env['CI_PIPELINE_SOURCE'] or item.get('ref') != env['CI_DEFAULT_BRANCH']
            or item.get('tag') is not False):
        raise PreparationError('GitLab does not confirm the protected source pipeline identity.')
