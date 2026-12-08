import assert from 'node:assert/strict'
import test from 'node:test'
import { fundingDashboard } from '../lib/funding/overview.js'

const record = (id, data, status = 'active') => ({ id, kind: 'funding', name: id, status, data })
test('funding dashboard separates applications, actual receipts and advertised programme amounts', () => {
  const records = [
    record('active', { amountMax: 1e9, applications: [
      { id: 'draft', status: 'draft', currency: 'EUR', requestedAmount: 100 },
      { id: 'pending', status: 'submitted', currency: 'EUR', requestedAmount: 500 },
      { id: 'won', status: 'awarded', currency: 'EUR', requestedAmount: 700, awardedAmount: 600, payments: [{ amount: 200 }] },
    ] }),
    record('history', { applications: [{ id: 'old', status: 'rejected', currency: 'DKK', requestedAmount: 250 }] }, 'archived'),
  ]
  const result = fundingDashboard(records, { today: '2027-01-01' })
  assert.equal(result.active.length, 1)
  assert.equal(result.preparing.length, 1)
  const eur = result.finances.currencies.find(group => group.currency === 'EUR')
  assert.equal(eur.requested, 1200)
  assert.equal(eur.awarded, 600)
  assert.equal(eur.received, 200)
  assert.equal(eur.outstanding, 400)
  assert.equal(result.finances.currencies.find(group => group.currency === 'DKK').rejected, 250)
})

test('funding dashboard separates estimates, past dates and upcoming obligations', () => {
  const result = fundingDashboard([record('dates', { deadlines: [
    { id: 'past', dueAt: '2026-12-01', dateStatus: 'confirmed' },
    { id: 'due', dueAt: '2027-01-15', dateStatus: 'confirmed' },
    { id: 'estimate', dueAt: '2027-01-20', dateStatus: 'planned' },
    { id: 'complete', dueAt: '2027-01-22', dateStatus: 'confirmed', done: true },
    { id: 'bad', dueAt: '2027-02-30', dateStatus: 'confirmed' },
  ] }), record('empty', {})], { today: '2027-01-01', horizonDays: 30 })
  assert.deepEqual(result.upcoming.map(date => date.id), ['due'])
  assert.deepEqual(result.estimates.map(date => date.id), ['estimate'])
  assert.deepEqual(result.overdue.map(date => date.id), ['past'])
  assert.deepEqual(result.undated.map(item => item.id), ['empty'])
})

test('deleted funding and completed work cannot inflate active dashboard counts', () => {
  const result = fundingDashboard([{ ...record('deleted', {}), deletedAt: '2027-01-01' }, record('done', {}, 'completed')], { today: '2027-01-01' })
  assert.equal(result.active.length, 0)
  assert.equal(result.finances.counts.opportunities, 1)
})
