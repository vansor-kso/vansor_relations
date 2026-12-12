"""Deterministic HTTP-boundary fixtures for tagged release observation."""
from __future__ import annotations

import copy
import urllib.parse

from test_prepare_support import ROOT
from release_follow.request import request


def environment() -> dict:
    """Use reserved infrastructure and fictional nonfunctional credentials."""
    return {'CI': 'true', 'CI_DEFAULT_BRANCH': 'main', 'CI_COMMIT_BRANCH': 'main',
            'CI_COMMIT_REF_PROTECTED': 'true', 'CI_PIPELINE_SOURCE': 'web',
            'CI_COMMIT_SHA': 'a' * 40, 'CI_PROJECT_PATH': 'fixture/workspace', 'CI_PROJECT_ID': '17',
            'CI_PIPELINE_ID': '91', 'CI_JOB_ID': '151', 'CI_JOB_NAME': 'follow_full_release',
            'CI_API_V4_URL': 'https://gitlab.example.invalid/api/v4',
            'CI_JOB_TOKEN': 'fictional-job-token', 'RELEASE_REPOSITORY_TOKEN': 'fictional-repository-token'}


def receipt() -> dict:
    """Describe a verified fictional release, without treating it as real evidence."""
    return {'status': 'prepared', 'remoteVerified': True, 'dryRun': False,
            'projectPath': 'fixture/workspace', 'previousCommit': 'a' * 40,
            'commit': 'b' * 40, 'tag': 'v0.1.6', 'version': '0.1.6'}


class Clock:
    """Advance observation deadlines instantly instead of sleeping in unit tests."""

    def __init__(self):
        self.value = 0

    def now(self):
        return self.value

    def sleep(self, seconds):
        self.value += seconds


class FakeRelease:
    """Expose policy, source job retries and explicit downstream state transitions."""

    def __init__(self, *, action='release', previous='auto', matches=None, states=None, trigger_error=None):
        self.origin = urllib.parse.urlsplit(environment()['CI_API_V4_URL'])
        self.report = request(receipt(), action, previous, environment())
        self.matches = list(matches or [[]])
        self.states = list(states or ['success'])
        self.trigger_error = trigger_error
        self.trigger_calls = []
        self.jobs = [{'id': 151, 'name': 'follow_full_release', 'status': 'running'}]
        self.parent = {'id': 91, 'project_id': 17, 'sha': 'a' * 40, 'source': 'web', 'ref': 'main', 'tag': False}
        self.downstream = {'id': 201, 'project_id': 17, 'sha': 'b' * 40, 'source': 'pipeline',
                           'ref': 'v0.1.6', 'tag': True, 'name': self.report['pipelineName'], 'yaml_errors': None,
                           'web_url': 'https://gitlab.example.invalid/fixture/workspace/-/pipelines/201'}
        self.tag_value = {'name': 'v0.1.6', 'protected': True, 'commit': {'id': 'b' * 40}}
        self.events = []

    def project(self, *args):
        self.events.append('project')

    def branch(self, *args):
        self.events.append('branch')

    def require_unambiguous_tag(self, *args):
        self.events.append('unambiguous')

    def tag(self, *args):
        self.events.append('tag')
        return copy.deepcopy(self.tag_value)

    def matching(self, *args):
        self.events.append('matching')
        value = self.matches.pop(0) if len(self.matches) > 1 else self.matches[0]
        if isinstance(value, Exception):
            raise value
        return value

    def attempts(self, *args):
        self.events.append('attempts')
        return self.jobs

    def trigger(self, tag, inputs, job_token):
        self.events.append('trigger')
        self.trigger_calls.append((tag, inputs, job_token))
        if self.trigger_error:
            raise self.trigger_error
        return {'id': 201}

    def pipeline(self, pipeline_id):
        self.events.append('pipeline')
        if pipeline_id == 91:
            return self.parent
        if pipeline_id != 201:
            raise AssertionError('Unexpected fixture pipeline')
        status = self.states.pop(0) if len(self.states) > 1 else self.states[0]
        if isinstance(status, Exception):
            raise status
        return dict(self.downstream, status=status)
