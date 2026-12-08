"""Exercise discovery identity and incomplete-snapshot boundaries offline."""
import importlib.util
from pathlib import Path
import unittest
import os
import sys

# The public skill mirror must remain byte-exact after a test import.
sys.dont_write_bytecode = True

ROOT=Path(__file__).resolve().parents[1]
DEFAULT=ROOT/'docs/agent-skill/scripts/intake_plan.py'
SOURCE=Path(os.environ.get('RELATIONS_INTAKE_SCRIPT', str(DEFAULT)))
spec=importlib.util.spec_from_file_location('intake_plan',SOURCE)
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)


class IntakePlanTests(unittest.TestCase):
    """Ensure hints cannot be mistaken for an upsert or complete funding coverage."""
    def candidate(self, **fields):
        """Return a fictional official-source candidate."""
        return dict(candidateId='c1',name='Pilot fund',sourceUrl='https://agency.example/call?id=one&utm_source=mail#x',sourceReference='CALL-1',**fields)
    def record(self, **fields):
        """Return an existing funding snapshot for identity checks."""
        row=dict(id='f1',kind='funding',revision=4,name='Pilot fund',data={'sourceUrl':'https://agency.example/call?id=one','sourceReference':'CALL-1'})
        row.update(fields);return row
    def test_exact_identity_only_proposes_current_record_review(self):
        x=module.plan([self.candidate()],{'records':[self.record()],'complete':True})
        self.assertEqual(x['items'][0]['action'],'review-update-existing')
        self.assertTrue(x['planOnly'])
        self.assertEqual(x['items'][0]['matches'][0]['snapshotRevision'],4)
    def test_meaningful_query_is_preserved(self):
        self.assertNotEqual(module.normalize_url('https://a.example/call?id=one'),module.normalize_url('https://a.example/call?id=two'))
    def test_missing_coverage_blocks_create(self):
        x=module.plan([self.candidate()],{'records':[],'complete':False})
        self.assertEqual(x['items'][0]['action'],'blocked-incomplete-snapshot')
    def test_name_or_conflicting_matches_require_review(self):
        row=self.record(data={'sourceUrl':'https://other.example/new','sourceReference':'OTHER'})
        self.assertEqual(module.plan([self.candidate()],{'records':[row],'complete':True})['items'][0]['action'],'review-required')
        row=self.record(id='f2')
        self.assertEqual(module.plan([self.candidate()],{'records':[self.record(),row],'complete':True})['items'][0]['action'],'review-required')
    def test_duplicate_batch_and_url_credentials_are_not_create(self):
        first=self.candidate();second=dict(first,candidateId='c2')
        x=module.plan([first,second],{'records':[],'complete':True})
        self.assertEqual([r['action'] for r in x['items']],['create-candidate','review-required'])
        first['sourceUrl']='https://user:secret@agency.example/call'
        self.assertEqual(module.plan([first],{'records':[],'complete':True})['items'][0]['action'],'review-required')
    def test_snapshot_and_identifier_errors(self):
        for snapshot in [{'records':[]},{'records':[self.record(),self.record()],'complete':True}]:
            with self.assertRaises(ValueError):module.plan([self.candidate()],snapshot)


if __name__=='__main__':unittest.main()
