import test from 'node:test';
import assert from 'node:assert/strict';
import schema from '../../shared/detail-schema.json' with { type: 'json' };
import { validateRecord } from '../../review/validation.js';
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} };

test('review accepts every expanded schema field with its declared type', () => {
  for (const [kind, fields] of Object.entries(schema)) {
    const data = kind === 'site' ? { organizationId: 'org' } : kind === 'relationship' ? { sourceId: 'a', targetId: 'b' } : {};
    for (const [key, rule] of Object.entries(fields)) data[key] = rule.options?.[0] ?? ({ integer: rule.min, number: rule.min, boolean: true, currency: 'DKK', date: '2026-12-07', month: '2026-12', email: 'a@example.invalid', url: 'https://example.invalid', 'email-list': ['a@example.invalid'], 'domain-list': ['example.invalid'], 'text-list': ['Capability'] }[rule.type] ?? 'Context');
    if (kind === 'funding') data.deadlineStatus = 'confirmed';
    const record = validateRecord({ kind, name: 'Expanded', data }, context);
    for (const key of Object.keys(fields)) assert.deepEqual(record.data[key], data[key], kind + '.' + key);
  }
});

test('review rejects invalid expanded scalar types and configured custom values', () => {
  for (const [kind, key, value] of [['organization', 'employeeCount', '12'], ['organization', 'relationshipHealth', 'invented'], ['person', 'doNotContact', 'false'], ['person', 'linkedInUrl', 'javascript:alert(1)'], ['person', 'nextReviewAt', '2026-02-31']]) assert.throws(() => validateRecord({ kind, name: 'Invalid', data: { [key]: value } }, context));
  const configured = { ...context, settings: { customFields: [{ key: 'budget', label: 'Budget', type: 'number', required: true }] } };
  assert.throws(() => validateRecord({ kind: 'organization', name: 'Missing' }, configured));
  assert.throws(() => validateRecord({ kind: 'organization', name: 'Wrong', data: { customFields: { budget: '12' } } }, configured));
  assert.equal(validateRecord({ kind: 'organization', name: 'Valid', data: { customFields: { budget: 0, imported: 'Retained' } } }, configured).data.customFields.imported, 'Retained');
});

test('review milestones receive stable identifiers and cannot reuse them in one project', () => {
  const input = { kind: 'project', name: 'Project', data: { milestones: [{ name: 'First', dueAt: '2026-12-08' }, { name: 'Second', dueAt: '2026-12-10' }] } };
  const record = validateRecord(input, context); const ids = record.data.milestones.map(item => item.id);
  assert.equal(new Set(ids).size, 2);
  record.data.milestones.reverse();
  assert.deepEqual(validateRecord(record, context).data.milestones.map(item => item.id), ids.reverse());
  record.data.milestones[1].id = record.data.milestones[0].id;
  assert.throws(() => validateRecord(record, context));
});

test('review imports strip server-local connection identities without changing regular edits or custom data', () => {
  const customFields = { deckSource: 'deck:12:34', calendarSource: 'calendar:events/old.ics', deckSourceNotes: 'User note', budget: 0, verified: false };
  const input = { kind: 'task', name: 'Transfer', data: { customFields, assigneeId: 'foreign-user', assigneeIds: ['foreign-user'] } };
  const imported = validateRecord(input, context, null, true);
  assert.deepEqual(imported.data.customFields, { deckSourceNotes: 'User note', budget: 0, verified: false });
  assert.equal(imported.data.assigneeIds, undefined);
  assert.equal(customFields.deckSource, 'deck:12:34');
  assert.equal(customFields.calendarSource, 'calendar:events/old.ics');
  assert.deepEqual(validateRecord({ kind: 'task', name: 'Existing connection', data: { customFields } }, context).data.customFields, customFields);
});
