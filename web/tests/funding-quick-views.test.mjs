import test from 'node:test'
import assert from 'node:assert/strict'
import { activeFundingQuickView, filterFundingView, fundingFilterChips, fundingFilters, fundingSortDate } from '../lib/funding/quick-views.js'

const TODAY = '2026-12-07'
const fund = (id, data = {}, extra = {}) => ({ id, kind: 'funding', name: id, status: 'active', ownerId: 'alice', data: { country: 'Denmark', stage: 'researching', eligibilityStatus: 'unassessed', ...data }, ...extra })
const phase = (date, status = 'confirmed', extra = {}) => ({ id: date, dueAt: date, dateStatus: status, ...extra })

test('upcoming view finds later confirmed rounds without treating an earlier estimate as confirmed', () => {
  const records = [
    fund('later-confirmed', { deadlines: [phase('2026-12-10', 'planned'), phase('2027-01-20')] }),
    fund('estimate-only', { deadlines: [phase('2026-12-10', 'planned')] }),
    fund('outside-horizon', { deadlines: [phase('2027-06-01')] }),
    fund('past', { deadlines: [phase('2026-12-01')] }),
    fund('done', { deadlines: [phase('2027-01-20', 'confirmed', { done: true })] }),
  ]
  assert.deepEqual(filterFundingView(records, fundingFilters({ quickView: 'upcoming' }), TODAY).map(record => record.id), ['later-confirmed'])
})

test('time and certainty must match the same phase, with inclusive boundaries', () => {
  const records = [
    fund('different-phases', { deadlines: [phase('2026-12-10', 'planned'), phase('2027-06-01')] }),
    fund('today', { deadlines: [phase(TODAY)] }),
    fund('day-thirty', { deadlines: [phase('2027-01-06')] }),
    fund('day-thirty-one', { deadlines: [phase('2027-01-07')] }),
  ]
  assert.deepEqual(filterFundingView(records, fundingFilters({ quickView: 'upcoming', horizon: '30' }), TODAY).map(record => record.id), ['today', 'day-thirty'])
})

test('eligibility queue includes unassessed and needs-check records, respecting other criteria', () => {
  const records = [fund('new'), fund('check', { eligibilityStatus: 'needs-check' }), fund('eligible', { eligibilityStatus: 'eligible' }), fund('ineligible', { eligibilityStatus: 'ineligible' }), fund('elsewhere', { country: 'Sweden' })]
  assert.deepEqual(filterFundingView(records, fundingFilters({ quickView: 'eligibility', country: 'Denmark' }), TODAY).map(record => record.id), ['new', 'check'])
})

test('explicitly closed records leave upcoming work while decisions keep unfinished obligations visible', () => {
  const records = [fund('open', { deadlines: [phase('2026-12-10')] }), fund('closed', { stage: 'closed', deadlines: [phase('2026-12-10')] }), fund('awarded', { stage: 'awarded', deadlines: [phase('2026-12-10')] }), fund('rejected', { stage: 'rejected', deadlines: [phase('2026-12-10')] }), fund('withdrawn', { stage: 'withdrawn', deadlines: [phase('2026-12-10')] }), fund('closed-status', { deadlines: [phase('2026-12-10')] }, { status: 'closed' }), fund('done', { deadlines: [phase('2026-12-10')] }, { status: 'completed' }), fund('cancelled', { deadlines: [phase('2026-12-10')] }, { status: 'cancelled' }), fund('archived', {}, { status: 'archived' }), fund('deleted', {}, { deletedAt: TODAY })]
  assert.deepEqual(filterFundingView(records, fundingFilters({ quickView: 'upcoming' }), TODAY).map(record => record.id), ['open', 'closed', 'awarded', 'rejected', 'withdrawn'])
  assert.deepEqual(filterFundingView(records, fundingFilters({ stage: 'closed' }), TODAY).map(record => record.id), ['closed'])
  assert.ok(!filterFundingView(records, fundingFilters(), TODAY).some(record => record.id === 'cancelled'))
})

test('Overview drill-downs produce independent visible filters and retain ownership scope', () => {
  const first = fundingFilters({ quickView: 'upcoming', horizon: '30', ownerId: 'alice', ignored: 'bad' })
  const second = fundingFilters()
  assert.deepEqual(fundingFilters(null), second)
  first.country = 'Denmark'
  assert.equal(second.country, '')
  assert.equal(first.ignored, undefined)
  assert.equal(activeFundingQuickView(first), '')
  assert.equal(activeFundingQuickView(fundingFilters({ quickView: 'preparing', country: 'Sweden' })), 'preparing')
  assert.equal(activeFundingQuickView(second), 'all')
  assert.deepEqual(filterFundingView([fund('mine'), fund('other', {}, { ownerId: 'bob' })], { ownerId: 'alice' }, TODAY).map(record => record.id), ['mine'])
  assert.ok(fundingFilterChips(first, 'Alice').some(chip => chip.key === 'ownerId' && chip.label === 'Owner: Alice'))
  assert.ok(fundingFilterChips(first).some(chip => chip.key === 'horizon' && chip.label === 'Next 30 days'))
})

test('upcoming sorting uses the matching confirmed phase rather than an earlier estimate', () => {
  const filters = fundingFilters({ quickView: 'upcoming' })
  const late = fund('late-confirmed', { deadlines: [phase('2026-12-10', 'planned'), phase('2027-02-01')] })
  const early = fund('early-confirmed', { deadlines: [phase('2027-01-01')] })
  assert.equal(fundingSortDate(late, filters, TODAY), '2027-02-01')
  assert.equal(fundingSortDate(late, {}, TODAY), '2026-12-10')
  assert.deepEqual([late, early].sort((a, b) => fundingSortDate(a, filters, TODAY).localeCompare(fundingSortDate(b, filters, TODAY))).map(record => record.id), ['early-confirmed', 'late-confirmed'])
})

test('undated and scalar deadlines preserve rolling routes and authoritative repeated phases', () => {
  const records = [fund('rolling', { deadlineStatus: 'rolling' }), fund('scalar', { deadlineAt: '2027-01-01', deadlineStatus: 'confirmed' }), fund('phases', { deadlineAt: '2027-01-01', deadlineStatus: 'confirmed', deadlines: [phase('2026-12-20', 'planned')] })]
  assert.deepEqual(filterFundingView(records, { horizon: 'undated' }, TODAY).map(record => record.id), ['rolling'])
  assert.deepEqual(filterFundingView(records, { certainty: 'rolling' }, TODAY).map(record => record.id), ['rolling'])
  assert.deepEqual(filterFundingView(records, fundingFilters({ quickView: 'upcoming' }), TODAY).map(record => record.id), ['scalar'])
})
