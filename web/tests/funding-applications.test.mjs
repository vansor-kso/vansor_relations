import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeFundingApplications, fundingApplicationDates } from '../../shared/funding-applications.js'
import { summariseFundingApplications, applicationIsSubmitted, applicationValidation, applicationOutstandingAmount } from '../lib/funding/applications.js'
import { buildDeadlines } from '../lib/deadlines.js'
import { buildFundingTimeline } from '../lib/funding/timeline.js'
import { filterFundingView, fundingFilters } from '../lib/funding/quick-views.js'
import { buildStakeholderDeadlineIndex, matchesDeadlineRange } from '../lib/map/deadlines.js'
import { validateRecordDraft } from '../lib/recordValidation.js'
import { validateRecord } from '../../review/validation.js'

const application = (id, values = {}) => ({ id, name: `Example ${id}`, status: 'draft', currency: 'EUR', ...values })
const fund = (id, applications = [], values = {}) => ({ id, name: `Example funding ${id}`, kind: 'funding', status: 'active', ownerId: 'alice', data: { applications }, ...values })
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice', role: 'admin' }], settings: {} }

test('applications preserve unknown amounts and historical dates while generating stable nested identities', () => {
  const input = [{ name: 'Historical award', status: 'awarded', currency: 'EUR', requestedAmount: null, awardedAmount: 0,
    scheduledDates: [{ label: 'Reporting', dueAt: '2027-01-15T10:00:00+01:00' }], payments: [{ amount: 0, receivedAt: '2026-12-01' }] }]
  const before = structuredClone(input)
  const normalized = normalizeFundingApplications(input)
  assert.deepEqual(input, before)
  assert.equal(normalized[0].requestedAmount, null)
  assert.equal(normalized[0].awardedAmount, 0)
  assert.equal(normalized[0].submittedAt, '')
  assert.equal(normalized[0].decisionAt, '')
  assert.equal(normalized[0].scheduledDates[0].completed, false)
  assert.equal(new Set([normalized[0].id, normalized[0].scheduledDates[0].id, normalized[0].payments[0].id]).size, 3)
  assert.deepEqual(normalizeFundingApplications(normalized), normalized)
})

test('application validation rejects unsupported fields, duplicate IDs and invalid money, receipts or dates', () => {
  const invalid = [
    { requestedAmount: -1 }, { requestedAmount: Infinity }, { requestedAmount: '100' }, { requestedAmount: 1e12 + 1 },
    { currency: '', requestedAmount: 0 }, { currency: 'eur' }, { status: 'automatically-awarded' },
    { submittedAt: '2027-02-29' }, { decisionExpectedAt: '2027-01-01T10:00:00' },
    { payments: [{ amount: 10 }] }, { payments: [{ receivedAt: '2027-01-01' }] },
    { payments: [{ amount: 10, receivedAt: '2027-01-01', ownerId: 'someone' }] },
    { scheduledDates: [{ id: 'same', label: 'One', dueAt: '2027-01-01' }, { id: 'same', label: 'Two', dueAt: '2027-01-02' }] },
    { payments: [{ id: 'same', amount: 1, receivedAt: '2027-01-01' }, { id: 'same', amount: 1, receivedAt: '2027-01-02' }] },
    { sourceUrl: 'javascript:alert(1)' }, { sourceUrl: 'https://user:pass@example.invalid/' }, { integration: { calendarId: 'private' } },
  ]
  for (const values of invalid) {
    const item = application('round', values)
    assert.throws(() => normalizeFundingApplications([item]), Error)
    assert.equal(applicationValidation(item).length, 1)
    assert.ok(validateRecordDraft(fund('f', [item])).some(problem => problem.section === 'applications'))
    assert.throws(() => validateRecord(fund('f', [item]), context), { status: 422 })
  }
  assert.throws(() => normalizeFundingApplications([application('same'), application('same')]), /identifier/)
  assert.throws(() => normalizeFundingApplications(Array.from({ length: 51 }, (_, index) => application(`r-${index}`))), /50/)
  assert.throws(() => normalizeFundingApplications([application('round', { payments: Array.from({ length: 101 }, () => ({ amount: 1, receivedAt: '2027-01-01' })) })]), /100/)
})

test('financial summaries separate requests, explicit awards, actual receipts and unknowns by currency', () => {
  const records = [
    fund('eur', [application('pending', { status: 'submitted', requestedAmount: 1000 }),
      application('award', { status: 'awarded', requestedAmount: 500, awardedAmount: 400, payments: [{ amount: 100 }, { amount: 50 }] }),
      application('reject', { status: 'rejected', requestedAmount: 200 }), application('withdraw', { status: 'withdrawn', requestedAmount: 50 }),
      application('draft', { requestedAmount: 200 }), application('unknown', { status: 'submitted', requestedAmount: null })]),
    fund('usd', [application('dollars', { status: 'awarded', currency: 'USD', requestedAmount: 700, awardedAmount: 600, payments: [{ amount: 700 }] })]),
    fund('history', [application('past', { status: 'awarded', requestedAmount: 100, awardedAmount: 100, payments: [{ amount: 100 }] })], { status: 'archived' }),
    fund('uncertain', [application('unknown-currency', { status: 'submitted', currency: '', requestedAmount: null })]),
    fund('legacy', [], { data: { stage: 'awarded', amountMax: 1e9, currency: 'EUR' } }),
    fund('not-applied'), fund('deleted', [application('deleted', { status: 'awarded', awardedAmount: 1e9 })], { deletedAt: '2026-12-07' }),
  ]
  const totals = summariseFundingApplications(records)
  const eur = totals.currencies.find(item => item.currency === 'EUR')
  assert.deepEqual([eur.requested, eur.awarded, eur.received, eur.pending, eur.rejected, eur.outstanding], [1850, 500, 250, 1000, 200, 250])
  assert.deepEqual(eur.unknown, { requested: 1, awarded: 0, pending: 1, rejected: 0, outstanding: 0 })
  const usd = totals.currencies.find(item => item.currency === 'USD')
  assert.equal(usd.received, 700)
  assert.equal(usd.outstanding, 0)
  assert.equal(totals.currencies.find(item => item.currency === '').unknown.pending, 1)
  assert.deepEqual(totals.counts, { draft: 1, submitted: 3, awarded: 3, rejected: 1, withdrawn: 1, applications: 9, opportunities: 6, notApplied: 1, legacyUntracked: 1 })
  assert.equal(totals.legacyUntracked[0].id, 'legacy')
})

test('status remains explicit, past submissions count once and receipts never manufacture awards', () => {
  const item = application('receipt', { submittedAt: '2026-12-01', payments: [{ amount: 50 }] })
  assert.equal(applicationIsSubmitted(item), true)
  assert.equal(applicationOutstandingAmount(item), null)
  const summary = summariseFundingApplications([fund('f', [item])])
  assert.equal(summary.currencies[0].received, 50)
  assert.equal(summary.currencies[0].awarded, 0)
  assert.equal(summary.currencies[0].unknown.requested, 1)
  assert.equal(summary.counts.draft, 1)
  assert.equal(item.status, 'draft')
})

test('post-award obligations remain actionable on deadlines, Gantt and deadline-filtered maps', () => {
  const item = fund('f', normalizeFundingApplications([application('round', { status: 'awarded', awardedAmount: 300, decisionExpectedAt: '2027-01-15',
    scheduledDates: [{ id: 'report', label: 'First report', dueAt: '2027-03-01' }, { id: 'done', label: 'Agreement', dueAt: '2027-02-01', completed: true }] })]))
  item.data.stage = 'awarded'
  item.data.relatedIds = ['customer']
  const dates = buildDeadlines([item], '2027-02-15')
  assert.equal(dates.find(date => date.id === 'f:application:round:date:report').completed, false)
  assert.equal(dates.find(date => date.id === 'f:application:round:decision').completed, true)
  assert.equal(dates.find(date => date.scheduledDateId === 'done').completed, true)
  const timeline = buildFundingTimeline([item])
  assert.equal(timeline.items.find(date => date.label.includes('First report')).completed, false)
  assert.equal(timeline.items.find(date => date.label.includes('expected decision')).completed, true)
  const filters = fundingFilters({ deadlineMode: 'year', deadlineYear: '2027', horizon: '90', certainty: 'confirmed' })
  assert.deepEqual(filterFundingView([item], filters, '2027-02-15').map(row => row.id), ['f'])
  const customer = { id: 'customer', kind: 'organization', name: 'Example organisation', status: 'active', data: {} }
  const index = buildStakeholderDeadlineIndex([item, customer])
  assert.equal(matchesDeadlineRange(customer, index, { deadlineMode: 'range', deadlineFrom: '2027-03-01', deadlineTo: '2027-03-01' }), true)
})

test('reordering and renaming preserves application deadline identity and accepts repeated date IDs across rounds', () => {
  const item = fund('f', normalizeFundingApplications([application('one', { scheduledDates: [{ id: 'report', label: 'Report one', dueAt: '2027-03-01' }] }), application('two', { scheduledDates: [{ id: 'report', label: 'Report two', dueAt: '2027-04-01' }] })]))
  const before = fundingApplicationDates(item).map(row => row.id).sort()
  item.data.applications.reverse()
  item.data.applications[0].name = 'Renamed round'
  item.data.applications[0].scheduledDates[0].label = 'Renamed report'
  assert.deepEqual(fundingApplicationDates(item).map(row => row.id).sort(), before)
  assert.equal(new Set(before).size, 2)
})

test('normalization expansion cannot bypass the 128 KiB record limit', () => {
  const item = fund('bounded', Array.from({ length: 20 }, (_, index) => ({ name: `Round ${index}`, scheduledDates: Array.from({ length: 70 }, () => ({ label: 'Report', dueAt: '2027-01-01' })) })))
  assert.ok(new TextEncoder().encode(JSON.stringify(item.data)).length < 131072)
  assert.throws(() => validateRecord(item, context), /128 KiB/)
})
