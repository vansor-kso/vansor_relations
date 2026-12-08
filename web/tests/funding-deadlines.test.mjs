import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeadlines } from '../lib/deadlines.js';

test('deadline overview preserves estimates, phase certainty and conditional dates without duplicate scalar deadlines', () => {
  const fund = { id: 'f1', kind: 'funding', name: 'Programme', status: 'active', ownerId: 'alice', data: {
    deadlineAt: '2027-06-01', deadlineStatus: 'confirmed', nextReviewAt: '2027-01-01', deadlines: [
      { id: 'full', name: 'Full proposal', dueAt: '2027-06-01', dateStatus: 'confirmed', time: '17:00', timezone: 'Etc/GMT-1', condition: 'If invited' },
      { id: 'plan', name: 'Estimated opening', dueAt: '2027-03-01', dateStatus: 'planned' },
      { id: 'rolling', name: 'Rolling application', dueAt: null, dateStatus: 'rolling' },
    ],
  } };
  const items = buildDeadlines([fund], '2026-12-07');
  assert.equal(items.length, 3);
  assert.equal(items.find(item => item.phaseId === 'full').certainty, 'confirmed');
  assert.match(items.find(item => item.phaseId === 'full').label, /conditional/);
  assert.match(items.find(item => item.phaseId === 'plan').label, /estimate/);
  assert.equal(items.find(item => item.phaseId === 'full').time, '17:00');
  assert.deepEqual(buildDeadlines([{ ...fund, status: 'cancelled' }]), []);
});

test('initiative delivery dates appear once and reflect completion', () => {
  const items = buildDeadlines([{ id: 'i1', kind: 'initiative', name: 'Build product', status: 'active', data: { dueAt: '2027-02-01', stage: 'completed' } }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].category, 'initiative');
  assert.equal(items[0].completed, true);
});
