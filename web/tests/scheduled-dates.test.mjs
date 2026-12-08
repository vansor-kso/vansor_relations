import test from 'node:test'
import assert from 'node:assert/strict'
import { validateRecord } from '../../review/validation.js'
import { validateRecordDraft } from '../lib/recordValidation.js'
import { buildDeadlines } from '../lib/deadlines.js'
import { buildStakeholderDeadlineIndex, matchesDeadlineRange } from '../lib/map/deadlines.js'
import { jsonSourceRows } from '../lib/import/records.js'
import { SCHEDULED_DATE_KINDS } from '../lib/scheduled-dates.js'

const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }
const row = (id, dueAt = '2027-01-15', extra = {}) => ({ id, label: id, dueAt, category: 'meeting', notes: '', completed: false, ...extra })
const record = (kind = 'organization', data = {}, extra = {}) => ({ id: 'source', kind, name: 'Fictional source', status: 'active', ownerId: 'alice', data, ...extra })

test('named dates validate for every supported business record and receive stable missing IDs', () => {
  for (const kind of SCHEDULED_DATE_KINDS) {
    const saved = validateRecord(record(kind, { scheduledDates: [row(undefined, '2027-01-15', { label: 'Meeting' }), row('proposal', '2027-01-15T17:00:00+01:00')] }), context)
    assert.ok(saved.data.scheduledDates[0].id)
    assert.equal(saved.data.scheduledDates[1].dueAt, '2027-01-15T17:00:00+01:00')
    saved.data.scheduledDates.reverse()
    assert.deepEqual(validateRecord(saved, context).data.scheduledDates, saved.data.scheduledDates)
  }
})

test('draft and review reject duplicate dates and malformed rows without hiding the date tab', () => {
  const valid = row('one')
  for (const dates of [null, {}, [valid, valid], [row('bad', '2027-02-29')], [row('bad', '2027-01-15T12:00')], [row('bad', '2027-01-15', { completed: 'true' })], [row('bad', '2027-01-15', { label: ' ' })], [row('bad', '2027-01-15', { remoteUrl: 'https://example.invalid' })]]) {
    const input = record('organization', { scheduledDates: dates })
    assert.throws(() => validateRecord(input, context))
    const problems = validateRecordDraft(input)
    assert.ok(problems.some(item => item.field === 'scheduledDates' && item.section === 'dates'))
  }
  assert.throws(() => validateRecord(record('task', { scheduledDates: [valid] }), context))
})

test('named dates enforce count and bounded detail limits', () => {
  assert.equal(validateRecord(record('organization', { scheduledDates: Array.from({ length: 100 }, (_, i) => row(`d${i}`)) }), context).data.scheduledDates.length, 100)
  for (const dates of [Array.from({ length: 101 }, (_, i) => row(`d${i}`)), [row('x', '2027-01-15', { label: 'x'.repeat(181) })], [row('x', '2027-01-15', { notes: 'x'.repeat(4001) })]]) {
    assert.throws(() => validateRecord(record('organization', { scheduledDates: dates }), context))
  }
})

test('distinct same-day dates and existing review dates remain separate in the deadline overview', () => {
  const customer = record('organization', { nextReviewAt: '2027-02-01', scheduledDates: [row('call'), row('proposal')] })
  const deadlines = buildDeadlines([customer], '2027-01-01')
  assert.equal(deadlines.length, 3)
  assert.deepEqual(deadlines.filter(item => item.category === 'scheduled').map(item => item.scheduledDateId), ['call', 'proposal'])
  assert.ok(deadlines.every(item => item.recordId === 'source'))
  assert.equal(deadlines[0].dueAt, '2027-01-15')
})

test('named-date IDs survive reordering and labels can change without changing identity', () => {
  const customer = record('organization', { scheduledDates: [row('call'), row('proposal')] })
  const before = buildDeadlines([customer]).map(item => item.id).sort()
  customer.data.scheduledDates.reverse()
  customer.data.scheduledDates[0].label = 'Updated proposal'
  assert.deepEqual(buildDeadlines([customer]).map(item => item.id).sort(), before)
})

test('proposal dates and contact dates roll up to their explicitly linked customer on the map', () => {
  const customer = record('organization', {}, { id: 'customer' })
  const proposal = record('opportunity', { organizationId: 'customer', scheduledDates: [row('proposal')] }, { id: 'proposal' })
  const person = record('person', { organizationId: 'customer', scheduledDates: [row('call', '2027-02-01')] }, { id: 'contact' })
  const other = record('organization', {}, { id: 'other' })
  const index = buildStakeholderDeadlineIndex([customer, proposal, person, other])
  assert.equal(index.get('customer').length, 2)
  assert.equal(index.get('contact').length, 1)
  assert.equal(index.get('other').length, 0)
  assert.equal(matchesDeadlineRange(customer, index, { deadlineMode: 'year', deadlineYear: '2027' }), true)
})

test('completed and closed named dates require the map completed-work option', () => {
  const customer = record('organization', { scheduledDates: [row('done', '2027-01-15', { completed: true })] })
  const filters = { deadlineMode: 'year', deadlineYear: '2027' }
  const index = buildStakeholderDeadlineIndex([customer])
  assert.equal(matchesDeadlineRange(customer, index, filters), false)
  assert.equal(matchesDeadlineRange(customer, index, { ...filters, deadlineIncludeCompleted: true }), true)
  for (const [kind, data] of [['opportunity', { stage: 'won' }], ['project', { deliveryStatus: 'completed' }], ['initiative', { stage: 'completed' }]]) {
    assert.equal(buildDeadlines([record(kind, { ...data, scheduledDates: [row('done')] })])[0].completed, true)
  }
  assert.equal(buildDeadlines([record('funding', { stage: 'awarded', scheduledDates: [row('report')] })])[0].completed, false)
  assert.equal(buildDeadlines([record('organization', { scheduledDates: [row('date')] }, { status: 'archived' })]).length, 0)
})

test('timed named dates use the local day while date-only dates retain their written date', () => {
  const original = process.env.TZ
  process.env.TZ = 'Europe/Copenhagen'
  try {
    const dates = buildDeadlines([record('organization', { scheduledDates: [row('timed', '2026-12-31T23:30:00Z'), row('all-day', '2026-12-31')] })], '2026-12-01')
    assert.equal(dates.find(item => item.scheduledDateId === 'timed').date, '2027-01-01')
    assert.equal(dates.find(item => item.scheduledDateId === 'all-day').date, '2026-12-31')
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original }
})

test('JSON portability retains named dates without mutating their source graph', () => {
  const input = [record('organization', { scheduledDates: [row('proposal')] })]
  const copy = structuredClone(input)
  const parsed = jsonSourceRows(input)
  assert.deepEqual(parsed[0].records[0].data.scheduledDates, input[0].data.scheduledDates)
  assert.deepEqual(input, copy)
})
