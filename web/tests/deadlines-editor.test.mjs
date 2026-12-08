import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDeadlines, deadlineDays, shiftDeadline } from '../lib/deadlines.js'
import { validateRecordDraft } from '../lib/recordValidation.js'

test('agreement notice deadlines remain correct across calendar and daylight-saving boundaries', () => {
  assert.equal(deadlineDays('2026-03-30', '2026-03-29'), 1)
  assert.equal(shiftDeadline('2028-03-01', -1), '2028-02-29')
  const agreement = {
    id: 'agreement', kind: 'agreement', name: 'Contract', status: 'active', ownerId: 'sam',
    data: { organizationId: 'organization', renewalAt: '2026-12-30', endAt: '2027-01-30', noticeDays: 30 },
  }
  const deadlines = buildDeadlines([agreement], '2026-12-07')
  const notice = deadlines.find(item => item.category === 'notice')
  assert.equal(notice.date, '2026-11-30')
  assert.equal(notice.days, -7)
  assert.deepEqual(buildDeadlines([{ ...agreement, status: 'archived' }], '2026-12-07'), [])
})

test('a location accepts zero coordinates while requiring one clear record owner', () => {
  const site = { kind: 'site', name: 'Office', data: { organizationId: 'organization', latitude: 0, longitude: 0 } }
  assert.deepEqual(validateRecordDraft(site), [])
  const problems = validateRecordDraft({ ...site, data: { ...site.data, personId: 'person' } })
  assert.ok(problems.some(problem => problem.field === 'organizationId'))
})

test('required custom details accept false and zero, validate dates and respect record-type scope', () => {
  const record = { kind: 'organization', name: 'Company', data: { customFields: { approval: false, amount: 0, review: '2028-02-29' } } }
  const definitions = [
    { key: 'approval', label: 'Approval', type: 'boolean', required: true },
    { key: 'amount', label: 'Amount', type: 'number', required: true },
    { key: 'review', label: 'Review', type: 'date' },
  ]
  assert.deepEqual(validateRecordDraft(record, definitions), [])
  record.data.customFields.review = '2027-02-29'
  assert.deepEqual(validateRecordDraft(record, definitions).map(problem => problem.field), ['review'])
  assert.deepEqual(validateRecordDraft(
    { kind: 'person', name: 'Sam', data: {} },
    [{ key: 'rating', label: 'Rating', required: true, kinds: ['organization'] }],
  ), [])
})
