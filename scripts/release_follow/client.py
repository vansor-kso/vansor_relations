"""Bounded GitLab API reads and the single deliberate pipeline-trigger write."""
from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request

from release_prepare.errors import PreparationError
from release_prepare.gitlab import GitLab
from release_prepare.transport import NoRedirect


class ReleaseClient(GitLab):
    """Use repository credentials for reads and a running job token for triggering."""

    def records(self, path: str, **query) -> list[dict]:
        """Read a complete bounded inventory, including retries when requested."""
        result = []
        for page in range(1, 101):
            suffix = urllib.parse.urlencode(dict(query, per_page=100, page=page))
            batch = self.get(path + '?' + suffix)
            if not isinstance(batch, list) or not all(isinstance(item, dict) for item in batch):
                raise PreparationError('GitLab returned invalid release pipeline metadata.')
            result.extend(batch)
            if len(batch) < 100:
                return result
        raise PreparationError('Release pipeline inventory exceeded its 10,000-entry limit.')

    def matching(self, name: str, tag: str, commit: str) -> list[dict]:
        """Find the exact deterministic request without relying on the latest pipeline."""
        return self.records('/pipelines', name=name, ref=tag, sha=commit, source='pipeline')

    def attempts(self, pipeline_id: str) -> list[dict]:
        """Include earlier attempts so a retry never blindly repeats a lost POST."""
        if not re.fullmatch(r'[1-9][0-9]*', pipeline_id):
            raise PreparationError('Invalid source pipeline identifier.')
        return self.records('/pipelines/' + pipeline_id + '/jobs', include_retried='true')

    def pipeline(self, pipeline_id: int) -> dict:
        """Read one canonical pipeline after trigger or discovery."""
        if type(pipeline_id) is not int or pipeline_id <= 0:
            raise PreparationError('GitLab returned an invalid pipeline identifier.')
        return self.get('/pipelines/' + str(pipeline_id))

    def trigger(self, tag: str, inputs: dict, job_token: str) -> dict:
        """Issue exactly one POST; callers must reconcile an ambiguous response by reads."""
        if (not job_token or len(job_token) > 4096
                or any(not 33 <= ord(char) <= 126 for char in job_token)):
            raise PreparationError('A valid running CI_JOB_TOKEN is required to start the release pipeline.')
        # The token stays in the request body, never its URL, command line or report.
        data = json.dumps({'ref': tag, 'token': job_token, 'inputs': inputs}).encode()
        request = urllib.request.Request(self.base + '/trigger/pipeline', data=data,
                                         headers={'Content-Type': 'application/json'}, method='POST')
        try:
            with urllib.request.build_opener(NoRedirect()).open(request, timeout=60) as response:
                content = response.read(2_000_001)
            if len(content) > 2_000_000:
                raise PreparationError('Release trigger response exceeded its bounded limit.')
            value = json.loads(content)
            if not isinstance(value, dict):
                raise PreparationError('Release trigger returned invalid pipeline metadata.')
            return value
        except urllib.error.HTTPError as error:
            raise PreparationError(f'Release trigger was not confirmed (HTTP {error.code}); reconcile before retrying.') from None
        except (OSError, TimeoutError, ValueError):
            raise PreparationError('Release trigger response was not confirmed; reconcile before retrying.') from None
