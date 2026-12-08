import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { DEFAULT_PRIORITY_WEIGHTS, existingAssessment, priorityBlockers, priorityScore, rankPriorities, validWeights } from '../lib/funding/priorities.js'
import { filterFunding, fundingAmount, fundingDeadlines, hasFundingLocation, nextFundingDeadline } from '../lib/funding/model.js'

const record = (id, kind, data = {}) => ({ id, kind, name: id, status: 'active', data })
const ratings = (value = 5) => ({ valueScore: value, easeScore: value, demandScore: value, fitScore: value, confidenceScore: value })

test('new product creation cannot reopen unlinked records and funding reuses only its live assessment', () => {
  const fund = record('Fund', 'funding')
  const unlinked = record('Unlinked', 'initiative', { initiativeType: 'product' })
  const linkedProduct = record('Product', 'initiative', { initiativeType: 'product', relatedId: fund.id })
  const cancelled = { ...record('Cancelled', 'initiative', { initiativeType: 'funding', relatedId: fund.id }), status: 'cancelled' }
  const archived = { ...cancelled, id: 'Archived', status: 'archived' }
  const deleted = { ...cancelled, id: 'Deleted', status: 'active', deletedAt: '2026-12-01T10:00:00Z' }
  const assessment = record('Assessment', 'initiative', { initiativeType: 'funding', relatedId: fund.id })
  const items = [unlinked, linkedProduct, cancelled, archived, deleted, assessment]
  assert.equal(existingAssessment(null, items), null)
  assert.equal(existingAssessment(record('Org', 'organization'), items), null)
  assert.equal(existingAssessment(fund, items), assessment)
  assert.equal(existingAssessment(linkedProduct, items), linkedProduct)
  assert.equal(existingAssessment(fund, items.filter(item => item !== assessment)), null)
})

test('weighted priority score follows the displayed rubric, retaining individual contributions', () => {
  const result = priorityScore(record('A', 'initiative', { valueScore: 4, easeScore: 3, demandScore: 2, fitScore: 5, confidenceScore: 1 }))
  assert.equal(result.score, 69)
  assert.equal(result.lower, 69); assert.equal(result.upper, 69)
  assert.equal(result.answered, 5)
  assert.deepEqual(result.contributions.map(part => part.points), [20, 9, 8, 30, 2])
})

test('unknown, null, fractional and out-of-range ratings remain uncertainty, while zero is a real answer', () => {
  const blank = priorityScore(record('Blank', 'initiative'))
  assert.equal(blank.score, null); assert.equal(blank.lower, 0); assert.equal(blank.upper, 100)
  const partial = priorityScore(record('Partial', 'initiative', { valueScore: 0, easeScore: null, demandScore: 5, fitScore: 2.5, confidenceScore: 6 }))
  assert.equal(partial.score, null); assert.equal(partial.lower, 20); assert.equal(partial.upper, 75)
  assert.equal(partial.answered, 2)
  assert.equal(partial.contributions[0].points, 0)
  assert.equal(priorityScore(record('Zero', 'initiative', ratings(0))).score, 0)
})

test('zero-weight unknown questions intentionally do not prevent an exact weighted score', () => {
  const weights = { valueScore: 100, easeScore: 0, demandScore: 0, fitScore: 0, confidenceScore: 0 }
  const result = priorityScore(record('One criterion', 'initiative', { valueScore: 3 }), weights)
  assert.equal(result.score, 60)
  assert.equal(result.answered, 1)
  assert.equal(result.contributions.filter(part => part.rating === null).length, 4)
})

test('invalid weight sets cannot alter the score, while valid changed weights recalculate it', () => {
  assert.equal(validWeights(DEFAULT_PRIORITY_WEIGHTS), true)
  const item = record('A', 'initiative', { ...ratings(5), valueScore: 0 })
  for (const weights of [{}, { ...DEFAULT_PRIORITY_WEIGHTS, valueScore: -25 }, { ...DEFAULT_PRIORITY_WEIGHTS, valueScore: 25.5 }, { ...DEFAULT_PRIORITY_WEIGHTS, extra: 0 }, { ...DEFAULT_PRIORITY_WEIGHTS, valueScore: 24 }]) {
    assert.ok(!validWeights(weights))
    assert.equal(priorityScore(item, weights).score, 75)
  }
  assert.equal(priorityScore(item, { valueScore: 50, easeScore: 10, demandScore: 10, fitScore: 20, confidenceScore: 10 }).score, 50)
})

test('a high score cannot erase explicit feasibility, strategic or funding eligibility blockers', () => {
  const fund = record('Fund', 'funding', { eligibilityStatus: 'ineligible' })
  const item = record('Application', 'initiative', { ...ratings(), relatedId: fund.id, initiativeType: 'funding', easeScore: 0, fitScore: 0, demandScore: 0 })
  const blockers = priorityBlockers(item, [fund])
  assert.equal(blockers.length, 4)
  assert.ok(blockers.some(text => text.includes('Not eligible')))
  assert.deepEqual(priorityBlockers(record('Product', 'initiative', { ...ratings(), demandScore: 0, initiativeType: 'product' })), [])
})

test('ranking favours complete actionable assessments, while preserving incomplete and blocked items', () => {
  const ready = record('Ready', 'initiative', ratings(3))
  const blocked = record('Blocked', 'initiative', { ...ratings(), easeScore: 0 })
  const unknown = record('Unknown', 'initiative', { fitScore: 5 })
  const archived = { ...record('Archived', 'initiative', ratings()), status: 'archived' }
  const result = rankPriorities([unknown, blocked, archived, ready, record('Agency', 'organization')], DEFAULT_PRIORITY_WEIGHTS)
  assert.deepEqual(result.map(item => item.record.id), ['Ready', 'Blocked', 'Unknown'])
  assert.equal(result[2].score, null)
})

test('completed and parked initiatives remain visible below active work regardless of score', () => {
  const active = record('Active', 'initiative', ratings(2))
  const parked = record('Parked', 'initiative', { ...ratings(), stage: 'parked' })
  const completed = record('Completed', 'initiative', { ...ratings(), stage: 'completed' })
  const result = rankPriorities([parked, completed, active], DEFAULT_PRIORITY_WEIGHTS)
  assert.equal(result[0].record.id, 'Active')
  assert.deepEqual(result.map(item => item.inactive), [false, true, true])
})

test('deleted assessments and funding do not reappear in derived views', () => {
  const deleted = { ...record('Deleted', 'initiative', ratings()), deletedAt: '2026-12-01T10:00:00Z' }
  assert.equal(rankPriorities([deleted], DEFAULT_PRIORITY_WEIGHTS).length, 0)
  assert.equal(filterFunding([{ ...deleted, kind: 'funding' }]).length, 0)
})

test('money preserves zero, min/max bounds and currency without deriving a portfolio total', () => {
  assert.match(fundingAmount(record('Zero', 'funding', { amountMax: 0, currency: 'EUR' })), /^Up to .*0/)
  assert.match(fundingAmount(record('Range', 'funding', { amountMin: 100, amountMax: 200, currency: 'SEK' })), /100.*200/)
  assert.match(fundingAmount(record('Floor', 'funding', { amountMin: 100, currency: 'EUR' })), /^(From|At least) /)
  assert.equal(fundingAmount(record('Unknown', 'funding', { amountText: 'Programme budget: EUR 50m; share to us unknown' })), 'Programme budget: EUR 50m; share to us unknown')
  assert.notEqual(fundingAmount(record('DKK', 'funding', { amountMax: 500, currency: 'DKK' })), fundingAmount(record('EUR', 'funding', { amountMax: 500, currency: 'EUR' })))
})

test('structured phases override the scalar date, ignore completed phases and preserve the input order', () => {
  const phases = [{ id: 'later', dueAt: '2027-06-01', dateStatus: 'planned' }, { id: 'done', dueAt: '2027-01-10', dateStatus: 'confirmed', done: true }, { id: 'earlier', dueAt: '2027-02-01', dateStatus: 'confirmed' }]
  const item = record('Phases', 'funding', { deadlineAt: '2027-01-01', deadlineStatus: 'confirmed', deadlines: phases })
  assert.equal(fundingDeadlines(item).length, 3)
  assert.equal(nextFundingDeadline(item, '2027-01-01').id, 'earlier')
  assert.equal(nextFundingDeadline(item, '2027-12-01').id, 'later')
  assert.deepEqual(phases.map(phase => phase.id), ['later', 'done', 'earlier'])
})

test('horizon filters include boundary dates, exclude past phases and retain undated routes only when requested', () => {
  const items = [
    record('Today', 'funding', { deadlineAt: '2027-01-01', deadlineStatus: 'confirmed' }),
    record('Boundary', 'funding', { deadlineAt: '2027-01-31', deadlineStatus: 'confirmed' }),
    record('Later', 'funding', { deadlineAt: '2027-02-01', deadlineStatus: 'confirmed' }),
    record('Past', 'funding', { deadlineAt: '2026-12-31', deadlineStatus: 'confirmed' }),
    record('Rolling', 'funding', { deadlineStatus: 'rolling' }),
  ]
  assert.deepEqual(filterFunding(items, { horizon: '30' }, '2027-01-01').map(item => item.id), ['Today', 'Boundary'])
  assert.deepEqual(filterFunding(items, { horizon: 'undated' }, '2027-01-01').map(item => item.id), ['Rolling'])
  assert.equal(filterFunding(items, {}, '2027-01-01').length, 5)
})

test('date certainty follows the next displayed phase, not a stale record summary status', () => {
  const item = record('Mixed certainty', 'funding', { deadlineStatus: 'confirmed', deadlines: [
    { id: 'past', dueAt: '2026-11-01', dateStatus: 'confirmed' },
    { id: 'future', dueAt: '2027-02-01', dateStatus: 'planned' },
  ] })
  assert.equal(filterFunding([item], { certainty: 'confirmed' }, '2027-01-01').length, 0)
  assert.equal(filterFunding([item], { certainty: 'planned' }, '2027-01-01').length, 1)
})

test('a calendar-date deadline retains its day in a browser timezone west of UTC', () => {
  const script = "import { deadlineSummary } from './web/lib/funding/model.js'; console.log(deadlineSummary({data:{deadlineAt:'2027-01-15',deadlineStatus:'confirmed'}}))"
  const shown = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: new URL('../../', import.meta.url), env: { ...process.env, TZ: 'America/Los_Angeles' }, encoding: 'utf8' }).trim()
  assert.equal(shown, '15 Jan 2027')
})

test('eligibility and geography filters are exact and zero coordinates remain mapped', () => {
  const eligible = record('Eligible', 'funding', { country: 'Denmark', eligibilityStatus: 'eligible', latitude: 0, longitude: 0 })
  const unchecked = record('Unchecked', 'funding', { country: 'Denmark', eligibilityStatus: 'needs-check', latitude: null, longitude: 0 })
  const abroad = record('Abroad', 'funding', { country: 'Sweden', eligibilityStatus: 'eligible' })
  assert.deepEqual(filterFunding([eligible, unchecked, abroad], { country: 'Denmark', eligible: true }).map(item => item.id), ['Eligible'])
  assert.equal(hasFundingLocation(eligible), true)
  assert.equal(hasFundingLocation(unchecked), false)
})
