import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecord } from '../../review/validation.js';
import { validatePriorityWeights } from '../../review/planning-fields.js';
import { PRIORITY_WEIGHTS } from '../../shared/constants.js';

const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} };
const funding = data => validateRecord({ kind: 'funding', name: 'Research programme', data }, context);
const phase = overrides => ({ id: 'full', name: 'Full proposal', dueAt: '2027-06-10', dateStatus: 'confirmed', ...overrides });

test('funding preserves independent money ranges, month windows and source context', () => {
  const data = { amountMin: 0, amountMax: 100000, currency: 'HUF', referenceMin: 5000000, referenceMax: 10000000,
    deadlineStatus: 'rolling', deadlineText: 'Continuous review', windowStartMonth: '2027-01', windowEndMonth: '2027-06',
    sourceData: '{"original":"Preserved"}', sourceRelevance: 4, latitude: 0, longitude: 0 };
  assert.deepEqual(funding(data).data, { ...data, description: '' });
  for (const invalid of [{ amountMin: 100, amountMax: 5 }, { referenceMin: 30, referenceMax: 10 }, { windowStartMonth: '2027-12', windowEndMonth: '2027-01' }, { windowStartMonth: '2027-13' }, { latitude: 45 }, { deadlineAt: '2027-01-01', deadlineStatus: 'rolling' }]) assert.throws(() => funding(invalid));
});

test('funding deadline phase identities survive reordering and reject inconsistent certainty', () => {
  assert.equal(funding({ deadlineStatus: 'confirmed', deadlines: [phase({})] }).data.deadlines.length, 1);
  assert.throws(() => funding({ deadlineStatus: 'confirmed', deadlines: [] }));
  assert.throws(() => funding({ deadlineStatus: 'rolling', deadlineAt: '2027-01-01', deadlines: [phase({})] }));
  const record = funding({ deadlines: [phase({ id: 'one' }), phase({ id: 'two', dateStatus: 'planned', dueAt: '2027-07-01' })] });
  record.data.deadlines.reverse();
  assert.deepEqual(funding(record.data).data.deadlines.map(item => item.id), ['two', 'one']);
  for (const invalid of [phase({ id: 'bad.id' }), phase({ dueAt: null }), phase({ dueAt: '2027-02-29' }), phase({ dateStatus: 'unknown' }), phase({ sourceUrl: 'javascript:alert(1)' }), phase({ done: 'false' })]) assert.throws(() => funding({ deadlines: [invalid] }));
  assert.throws(() => funding({ deadlines: [phase({}), phase({})] }));
});

test('funding cutoffs retain the supplied timezone and reject an imaginary clock time', () => {
  const data = funding({ deadlines: [phase({ time: '17:00', timezone: 'Etc/GMT-1' })] }).data;
  assert.equal(data.deadlines[0].timezone, 'Etc/GMT-1');
  for (const invalid of [phase({ time: '17:00' }), phase({ time: '24:00', timezone: 'UTC' }), phase({ time: '17:00', timezone: 'Invented/City' }), phase({ dueAt: '2027-03-28', time: '02:30', timezone: 'Europe/Copenhagen' })]) assert.throws(() => funding({ deadlines: [invalid] }));
});

test('initiative ratings distinguish unknown from zero and reject submitted derived scores', () => {
  const record = validateRecord({ kind: 'initiative', name: 'Product idea', data: { initiativeType: 'product', valueScore: null, easeScore: 0, demandScore: 5, valueAmount: 0, currency: 'EUR' } }, context);
  assert.equal(record.data.valueScore, null);
  assert.equal(record.data.easeScore, 0);
  for (const invalid of [{ valueScore: 6 }, { easeScore: '3' }, { fitScore: 2.5 }, { score: 100 }, { valueAmount: 100 }, { startAt: '2027-06-01', endAt: '2027-05-01' }]) assert.throws(() => validateRecord({ kind: 'initiative', name: 'Idea', data: invalid }, context));
});

test('workspace priority weights require exactly five whole percentages totalling 100', () => {
  assert.deepEqual(validatePriorityWeights(PRIORITY_WEIGHTS), PRIORITY_WEIGHTS);
  assert.deepEqual(validatePriorityWeights({ valueScore: 0, easeScore: 0, demandScore: 0, fitScore: 100, confidenceScore: 0 }).fitScore, 100);
  for (const invalid of [{ ...PRIORITY_WEIGHTS, fitScore: 0 }, { ...PRIORITY_WEIGHTS, fitScore: 30.5 }, { ...PRIORITY_WEIGHTS, added: 0 }, { fitScore: 100 }]) assert.throws(() => validatePriorityWeights(invalid));
});
