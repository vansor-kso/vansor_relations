import test from 'node:test'
import assert from 'node:assert/strict'
import { activeFundingQuickView, filterFundingView, fundingFilterChips, fundingFilters, fundingSortDate } from '../lib/funding/quick-views.js'

const TODAY = '2026-12-07'
const phase = (date, certainty = 'confirmed', extra = {}) => ({ id: `${date}-${certainty}`, name: 'Deadline', dueAt: date, dateStatus: certainty, ...extra })
const funding = (id, deadlines, data = {}, extra = {}) => ({ id, kind: 'funding', name: id, status: 'active', ownerId: 'alice', data: { deadlines, stage: 'researching', ...data }, ...extra })
const year2027 = { deadlineMode: 'year', deadlineYear: '2027' }
const ids = (records, filters) => filterFundingView(records, fundingFilters(filters), TODAY).map(record => record.id)

test('funding year includes both boundaries and skips undated and impossible phase dates', () => {
  const records = [funding('first', [phase('2027-01-01')]), funding('last', [phase('2027-12-31')]), funding('before', [phase('2026-12-31')]), funding('after', [phase('2028-01-01')]), funding('invalid', [phase('2027-02-31')]), funding('undated', [])]
  assert.deepEqual(ids(records, year2027), ['first', 'last'])
})

test('year/range and certainty must be satisfied by the same funding phase', () => {
  const records = [funding('wrong-phase', [phase('2027-06-01', 'planned'), phase('2028-06-01')]), funding('matching', [phase('2027-06-01'), phase('2028-06-01', 'planned')])]
  assert.deepEqual(ids(records, { ...year2027, certainty: 'confirmed' }), ['matching'])
  const range = { deadlineMode: 'range', deadlineFrom: '2027-06-01', deadlineTo: '2027-06-01', certainty: 'planned' }
  assert.deepEqual(ids(records, range), ['wrong-phase'])
})

test('custom range, upcoming horizon and certainty cannot be combined from different phases', () => {
  const records = [funding('split', [phase('2026-12-20'), phase('2027-02-01')]), funding('match', [phase('2027-01-01')]), funding('estimate', [phase('2027-01-01', 'planned')])]
  const filters = { ...year2027, horizon: '30', certainty: 'confirmed' }
  assert.deepEqual(ids(records, filters), ['match'])
  assert.equal(fundingSortDate(records[1], fundingFilters(filters), TODAY), '2027-01-01')
})

test('incomplete and inverted funding date ranges produce no matches, and clearing removes the period', () => {
  const records = [funding('fund', [phase('2027-04-01')])]
  assert.deepEqual(ids(records, { deadlineMode: 'range', deadlineFrom: '2027-04-01' }), [])
  assert.deepEqual(ids(records, { deadlineMode: 'range', deadlineFrom: '2027-04-02', deadlineTo: '2027-04-01' }), [])
  assert.deepEqual(ids(records, { deadlineMode: 'all', deadlineFrom: '2027-04-02', deadlineTo: '2027-04-01' }), ['fund'])
})

test('including completed phases works together with certainty and stage filters', () => {
  const records = [funding('complete-phase', [phase('2027-04-01', 'confirmed', { done: true })]), funding('awarded', [phase('2027-05-01', 'confirmed', { done: true })], { stage: 'awarded' }), funding('complete-record', [phase('2027-06-01')], {}, { status: 'completed' })]
  assert.deepEqual(ids(records, year2027), [])
  assert.deepEqual(ids(records, { ...year2027, deadlineIncludeCompleted: true }), ['complete-phase', 'awarded', 'complete-record'])
  assert.deepEqual(ids(records, { ...year2027, deadlineIncludeCompleted: true, certainty: 'confirmed' }), ['complete-phase', 'awarded', 'complete-record'])
  assert.deepEqual(ids(records, { ...year2027, deadlineIncludeCompleted: true, certainty: 'confirmed', stage: 'awarded' }), ['awarded'])
})

test('include-completed never restores archived, deleted or cancelled funding', () => {
  const records = [funding('archived', [phase('2027-01-01')], {}, { status: 'archived' }), funding('cancelled', [phase('2027-01-01')], {}, { status: 'cancelled' }), funding('deleted', [phase('2027-01-01')], {}, { deletedAt: TODAY })]
  assert.deepEqual(ids(records, { ...year2027, deadlineIncludeCompleted: true }), [])
})

test('custom date criteria stay visible, sort by their matching phase and survive filter seeding', () => {
  const filters = fundingFilters({ ...year2027, deadlineIncludeCompleted: true, ownerId: 'alice' })
  const record = funding('fund', [phase('2026-12-10', 'planned'), phase('2027-02-01')])
  assert.equal(activeFundingQuickView(filters), '')
  assert.equal(filters.deadlineIncludeCompleted, true)
  assert.equal(fundingSortDate(record, filters, TODAY), '2027-02-01')
  assert.ok(fundingFilterChips(filters).some(chip => chip.key === 'deadlineMode' && chip.label.includes('2027') && chip.label.includes('including completed')))
  assert.equal(fundingFilters().deadlineIncludeCompleted, false)
})
