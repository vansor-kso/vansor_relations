"""One trigger request followed by explicit, bounded release status observation."""
from __future__ import annotations

import os
import time

from release_prepare.errors import PreparationError
from release_prepare.prepare import matching_tag

from .client import ReleaseClient
from .request import ACTIVE, request, validate_parent, validate_pipeline


def discover(api: ReleaseClient, report: dict) -> dict | None:
    """Reconcile by deterministic request name, tag and SHA, never by newest pipeline."""
    items = api.matching(report['pipelineName'], report['tag'], report['commit'])
    if not isinstance(items, list) or len(items) > 1:
        raise PreparationError('The release request is ambiguous; inspect its matching pipelines before continuing.')
    if not items:
        return None
    item = items[0]
    if not isinstance(item, dict) or type(item.get('id')) is not int:
        raise PreparationError('GitLab returned an invalid release pipeline inventory.')
    return validate_pipeline(api.pipeline(item['id']), report, api.origin)


def first_attempt(api: ReleaseClient, env: dict) -> bool:
    """A job retry cannot POST again when a previous request might still be settling."""
    attempts = [item for item in api.attempts(env['CI_PIPELINE_ID']) if item.get('name') == env['CI_JOB_NAME']]
    current = [item for item in attempts if item.get('id') == int(env['CI_JOB_ID'])]
    if len(current) != 1 or current[0].get('status') != 'running':
        raise PreparationError('GitLab does not confirm this running follow job; no pipeline was triggered.')
    return len(attempts) == 1


def follow(preparation: dict, action: str, previous: str = 'auto', *, env: dict | None = None,
           client: ReleaseClient | None = None, timeout_seconds: int = 46_800,
           poll_seconds: float = 30, reconcile_seconds: float = 120,
           clock=time.monotonic, sleep=time.sleep, progress=lambda value: None) -> dict:
    """Follow the exact tag to a terminal result; timeouts and uncertainty never pass."""
    env = dict(os.environ) if env is None else env
    report = request(preparation, action, previous, env)
    if not 1 <= timeout_seconds <= 50_400 or not 0 < poll_seconds <= 60 or not 0 <= reconcile_seconds <= 300:
        raise PreparationError('Release follow time limits are outside their supported bounds.')
    deadline = clock() + timeout_seconds

    def update(**values):
        """Persist only sanitized release metadata after each meaningful transition."""
        report.update(values)
        progress(dict(report))

    def finish(status, message=None):
        """Record an explicit terminal observer result without changing remote jobs."""
        update(status=status, **({'message': message} if message else {}))
        return report

    update()
    try:
        api = client or ReleaseClient(env.get('CI_API_V4_URL', ''), env['CI_PROJECT_ID'],
                                      env.get('RELEASE_REPOSITORY_TOKEN', ''))
        api.project(env['CI_DEFAULT_BRANCH'], env['CI_PROJECT_PATH'])
        api.branch(env['CI_DEFAULT_BRANCH'])
        validate_parent(api.pipeline(report['sourcePipelineId']), report, env)
        api.require_unambiguous_tag(report['tag'])
        if not matching_tag(api.tag(report['tag']), report):
            raise PreparationError('The prepared protected tag is no longer available.')
        pipeline = discover(api, report)
        if pipeline is not None:
            update(existingPipelineReused=True)
        else:
            if not first_attempt(api, env):
                return finish('uncertain', 'An earlier follow job may have triggered this request. No matching pipeline is visible; no second trigger was sent.')
            inputs = {'action': action, 'release_version': 'current', 'expected_commit': report['commit'],
                      'previous_version': previous, 'release_request': report['requestNonce']}
            update(status='triggering', triggerAttempted=True)
            try:
                result = api.trigger(report['tag'], inputs, env.get('CI_JOB_TOKEN', ''))
                pipeline = validate_pipeline(api.pipeline(result.get('id')), report, api.origin)
            except PreparationError:
                # HTTP failure, timeout or malformed response may follow a committed write.
                # Never repeat POST. Give read-only discovery a bounded settling window.
                update(status='reconciling')
                settle_deadline = min(deadline, clock() + reconcile_seconds)
                while True:
                    try:
                        pipeline = discover(api, report)
                    except PreparationError:
                        pipeline = None
                    if pipeline is not None or clock() >= settle_deadline:
                        break
                    sleep(min(poll_seconds, max(0, settle_deadline - clock())))
                if pipeline is None:
                    return finish('uncertain', 'Release trigger outcome could not be established. Inspect the request nonce and retry only to observe; no second trigger was sent.')
                update(uncertainTriggerReconciled=True)
        while True:
            update(status='following', pipelineId=pipeline['id'], pipelineStatus=pipeline['status'],
                   pipelineUrl=pipeline['web_url'], remoteVerified=True)
            if pipeline['status'] not in ACTIVE:
                if pipeline['status'] == 'success':
                    if not matching_tag(api.tag(report['tag']), report):
                        raise PreparationError('Release finished but its protected tag could not be verified.')
                    return finish('succeeded')
                return finish('failed', 'The tagged release pipeline ended with status ' + pipeline['status'] + '.')
            if clock() >= deadline:
                return finish('timed_out', 'The release is still unfinished. Retry this follow job to observe the same pipeline; its remote jobs were not canceled.')
            sleep(min(poll_seconds, max(0, deadline - clock())))
            pipeline = validate_pipeline(api.pipeline(report['pipelineId']), report, api.origin)
    except PreparationError as error:
        return finish('failed', str(error))
