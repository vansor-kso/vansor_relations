import assert from 'node:assert/strict'
import test from 'node:test'
import { commercialEstimate, productRoadmap, roadmapInYear, roadmapYears, trlLabel } from '../lib/products/roadmap.js'
import { priorityScore } from '../lib/funding/priorities.js'

const product = (id, data = {}) => ({ id, kind: 'initiative', name: id, status: 'active', data: { initiativeType: 'product', ...data } })

test('product roadmap keeps exact named dates and planned spans without inventing schedules', () => {
  const dated = product('Dated', { startAt: '2027-01-05', endAt: '2027-03-10', dueAt: '2027-03-11', scheduledDates: [
    { id: 'demo', label: 'Customer demo', dueAt: '2027-02-01', category: 'meeting', completed: false },
    { id: 'review', label: 'Design review', dueAt: '2027-01-20', category: 'review', completed: true },
  ] })
  const unknown = product('Unknown')
  const application = product('Funding assessment', { initiativeType: 'funding', dueAt: '2027-02-01' })
  const removed = { ...product('Removed', { dueAt: '2027-02-01' }), deletedAt: '2026-12-01' }
  const before = JSON.stringify(dated)
  const timeline = productRoadmap([dated, unknown, application, removed])
  assert.equal(timeline.recordCount, 2)
  assert.equal(timeline.items.length, 4)
  assert.equal(timeline.items.find(item => item.type === 'range').end, '2027-03-10')
  assert.equal(timeline.items.find(item => item.label.includes('Design review')).completed, true)
  assert.equal(timeline.items.find(item => item.label.includes('Customer demo')).start, '2027-02-01')
  assert.deepEqual(timeline.unscheduled.map(item => item.recordId), ['Unknown'])
  assert.equal(JSON.stringify(dated), before)
})

test('roadmap year counts deduplicate product milestones and include cross-year work', () => {
  const timeline = productRoadmap([
    product('Across years', { startAt: '2026-11-01', endAt: '2028-02-01', dueAt: '2027-04-01' }),
    product('One year', { dueAt: '2027-05-01' }),
  ])
  assert.deepEqual(roadmapYears(timeline.items), [{ year: '2026', count: 1 }, { year: '2027', count: 2 }, { year: '2028', count: 1 }])
  assert.equal(roadmapInYear(timeline.items, '2027').length, 3)
  assert.equal(roadmapInYear(timeline.items, '2028').length, 1)
  assert.equal(roadmapInYear(timeline.items, '2029').length, 0)
})

test('roadmap rejects impossible dates and bounds extremely long schedules', () => {
  const invalid = productRoadmap([product('Invalid date', { dueAt: '2027-02-30' })])
  assert.equal(invalid.items.length, 0)
  assert.equal(invalid.unscheduled.length, 1)
  const years = roadmapYears([{ start: '1900-01-01', end: '9999-12-31', recordId: 'Long range' }])
  assert.equal(years.length, 151)
  assert.equal(years.at(-1).year, '9999')
  assert.deepEqual(roadmapYears([{ start: '2027-02-30', end: '2027-03-01', recordId: 'Bad date' }]), [])
})

test('commercial estimates preserve zero, uncertainty, currency and period without derived forecasts', () => {
  assert.deepEqual(commercialEstimate(product('Unknown')), { amount: null, currency: null, probability: null, horizon: '', basis: '' })
  const estimate = commercialEstimate(product('Estimate', { valueAmount: 0, currency: 'EUR', revenueProbability: 0, revenueHorizon: 'First year after launch', valueBasis: 'Annual revenue' }))
  assert.equal(estimate.amount, 0); assert.equal(estimate.probability, 0)
  assert.equal(estimate.currency, 'EUR'); assert.equal(estimate.horizon, 'First year after launch')
  assert.equal('expectedRevenue' in estimate, false)
  assert.equal(commercialEstimate(product('Invalid', { valueAmount: -1, currency: 'eu', revenueProbability: 101 })).amount, null)
  assert.equal(commercialEstimate(product('Invalid', { revenueProbability: NaN })).probability, null)
})

test('TRL is technical evidence and cannot silently change the priority ranking', () => {
  assert.equal(trlLabel(null), 'Not assessed')
  assert.equal(trlLabel(1), 'Basic principles')
  assert.equal(trlLabel(9), 'Proven in operation')
  assert.equal(trlLabel(10), 'Not assessed')
  assert.equal(trlLabel('5'), 'Not assessed')
  const ratings = { valueScore: 4, easeScore: 2, demandScore: 3, fitScore: 5, confidenceScore: 1 }
  assert.deepEqual(priorityScore(product('Low TRL', { ...ratings, trl: 1, revenueProbability: 1 })), priorityScore(product('High TRL', { ...ratings, trl: 9, revenueProbability: 100 })))
})
