import assert from 'node:assert/strict'
import test from 'node:test'
import { productPortfolio } from '../lib/products/model.js'
import { filterProductPortfolio, productOverview, sortProductPortfolio } from '../lib/products/overview.js'
import { buildOverview } from '../lib/overview/model.js'

const ratings = value => ({ valueScore: value, easeScore: value, demandScore: value, fitScore: value, confidenceScore: value })
const product = (id, value = 3, data = {}, extra = {}) => ({ id, name: id, kind: 'initiative', status: 'active', ownerId: 'owner-a', data: { initiativeType: 'product', stage: 'evaluating', ...ratings(value), ...data }, ...extra })
const ids = items => items.map(item => item.record.id)

test('the top three contain only active, fully answered, unblocked products in score order', () => {
  const records = [product('Third', 3), product('First', 5), product('Second', 4), product('Fourth', 2),
    product('Idea', 5, { initiativeType: 'idea' }), product('Theme', 5, { initiativeType: 'theme' }),
    product('Partial', 5, { confidenceScore: null }), product('Blocked', 5, { easeScore: 0 }),
    product('Finished', 5, { stage: 'completed' }), product('Parked', 5, { stage: 'parked' }),
    product('Status closed', 5, {}, { status: 'closed' }), product('Removed', 5, {}, { deletedAt: '2026-12-01' }),
  ]
  const result = productOverview(productPortfolio(records))
  assert.deepEqual(ids(result.topProducts), ['First', 'Second', 'Third'])
  assert.deepEqual(ids(result.topIdeas), ['Idea'])
  assert.deepEqual(ids(result.needsAssessment), ['Partial'])
  assert.deepEqual(ids(result.blocked), ['Blocked'])
  assert.equal(result.counts.products, 9)
  assert.equal(result.counts.ideas, 1)
  assert.equal(result.counts.themes, 1)
})

test('zero-weight questions do not block a complete product assessment or its shortlist position', () => {
  const partial = product('Partial', 5, { easeScore: null, confidenceScore: null })
  const weights = { valueScore: 100, easeScore: 0, demandScore: 0, fitScore: 0, confidenceScore: 0 }
  const result = productOverview(productPortfolio([partial], weights))
  assert.equal(result.products[0].score, 100)
  assert.equal(result.topProducts.length, 1)
  assert.equal(result.products[0].answered, 1)
  assert.equal(result.products[0].total, 1)
  assert.equal(result.counts.needsAssessment, 0)
})

test('top-product shortlist can be empty or shorter than three without filling with ideas or unknowns', () => {
  assert.deepEqual(productOverview([]).topProducts, [])
  const result = productOverview(productPortfolio([product('Only product'), product('Idea', 5, { initiativeType: 'idea' })]))
  assert.deepEqual(ids(result.topProducts), ['Only product'])
  assert.equal(result.topProducts.length, 1)
})

test('type, stage and product-line filters combine without altering their canonical portfolio', () => {
  const portfolio = productPortfolio([
    product('Radar', 4, { productLine: 'Sensing', stage: 'planned' }),
    product('Radio idea', 5, { productLine: 'Sensing', stage: 'idea', initiativeType: 'idea' }),
    product('Fusion', 3, { productLine: 'Software', stage: 'planned' }),
  ])
  const before = JSON.stringify(portfolio)
  assert.deepEqual(ids(filterProductPortfolio(portfolio, { category: 'idea' })), ['Radio idea'])
  assert.deepEqual(ids(filterProductPortfolio(portfolio, { category: 'product', stage: 'planned', line: 'Sensing' })), ['Radar'])
  assert.deepEqual(ids(filterProductPortfolio(portfolio, { category: 'idea', stage: 'planned' })), [])
  assert.equal(JSON.stringify(portfolio), before)
})

test('priority sorting keeps genuine zero scores, unknowns last and inactive work below active work', () => {
  const portfolio = productPortfolio([product('Unknown', 3, { confidenceScore: null }), product('High', 5), product('Zero', 0), product('Finished', 5, { stage: 'completed' })])
  const before = JSON.stringify(portfolio)
  assert.deepEqual(ids(sortProductPortfolio(portfolio)), ['High', 'Zero', 'Unknown', 'Finished'])
  assert.deepEqual(ids(sortProductPortfolio(portfolio, 'priority-asc')), ['Zero', 'High', 'Unknown', 'Finished'])
  assert.equal(JSON.stringify(portfolio), before)
})

test('alternative sorts keep unknown TRL and dates honest and ties deterministic', () => {
  const portfolio = productPortfolio([
    product('B', 4, { trl: 7, dueAt: '2027-03-01' }), product('A', 4, { trl: 7, dueAt: '2027-02-01' }),
    product('C', 5, { trl: 2 }), product('D', 3),
  ])
  assert.deepEqual(ids(sortProductPortfolio(portfolio, 'name')), ['A', 'B', 'C', 'D'])
  assert.deepEqual(ids(sortProductPortfolio(portfolio, 'trl')), ['A', 'B', 'C', 'D'])
  assert.deepEqual(ids(sortProductPortfolio(portfolio, 'date')), ['A', 'B', 'C', 'D'])
})

test('workspace product highlights preserve owner and search scope while using shared assessment rules', () => {
  const mine = product('My product', 4)
  const mineIdea = product('My idea', 3, { initiativeType: 'idea' })
  const theirs = product('Their high product', 5, {}, { ownerId: 'owner-b' })
  const all = [mine, mineIdea, theirs]
  const overview = buildOverview(all, { ownerId: 'owner-a', today: '2026-12-07' })
  const focus = productOverview(overview.products.ranked)
  assert.deepEqual(ids(focus.topProducts), [mine.id])
  assert.deepEqual(ids(focus.ideas), [mineIdea.id])
  const searched = buildOverview([mineIdea], { contextRecords: all, today: '2026-12-07' })
  assert.deepEqual(productOverview(searched.products.ranked).topProducts, [])
})
