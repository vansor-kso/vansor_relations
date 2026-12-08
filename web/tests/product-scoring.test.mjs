import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultProductPriorityRubric, normalizeProductPriorityRubric, normalizeProductPriorityRatings, resolveProductPriorityRubric } from '../../shared/product-priority-rubric.js'
import { productPriorityBlockers, productPriorityScore } from '../lib/products/scoring.js'
import { productPortfolio } from '../lib/products/model.js'
import { productOverview, sortProductPortfolio } from '../lib/products/overview.js'
import { priorityScore, DEFAULT_PRIORITY_WEIGHTS } from '../lib/funding/priorities.js'
import { importFields } from '../lib/import/fields.js'
import { parseStructuredCell } from '../lib/import/structured.js'
import { parseCsvRecords } from '../lib/import/records.js'
import { writeCsv } from '../lib/import/csv.js'
import { importContract } from '../lib/import/contract.js'
import { validateRecordDraft } from '../lib/recordValidation.js'
import { validateRecord } from '../../review/validation.js'
import { validateProductPriorityRubric } from '../../review/planning-fields.js'

const product = (name, data = {}) => ({ id: name, kind: 'initiative', name, status: 'active', data: { initiativeType: 'product', ...data } })
const ratings = value => ({ valueScore: value, easeScore: value, demandScore: value, fitScore: value, confidenceScore: value })
const context = { user: { id: 'alice' }, members: [{ userId: 'alice' }], settings: {} }
function customRubric() {
  const rubric = defaultProductPriorityRubric()
  rubric.criteria.forEach(item => { item.weight = 0 })
  rubric.criteria.push({ key: 'custom_reuse', label: 'Existing technology reuse', question: 'How much can we reuse?', weight: 100, enabled: true, options: ['None', 'Very little', 'Some', 'Half', 'Most', 'All'] })
  return rubric
}

test('factory product defaults retain original percentages, contribution arithmetic and independent copies', () => {
  const rubric = defaultProductPriorityRubric()
  assert.deepEqual(Object.fromEntries(rubric.criteria.map(item => [item.key, item.weight])), DEFAULT_PRIORITY_WEIGHTS)
  const record = product('Default', { valueScore: 4, easeScore: 3, demandScore: 2, fitScore: 5, confidenceScore: 1 })
  assert.equal(productPriorityScore(record, rubric).score, 69)
  assert.deepEqual(productPriorityScore(record, rubric).contributions.map(part => part.points), [20, 9, 8, 30, 2])
  rubric.criteria[0].options[0] = 'Changed locally'
  assert.equal(defaultProductPriorityRubric().criteria[0].options[0], 'No useful value')
})

test('migration without an explicit product rubric preserves valid legacy workspace scores', () => {
  const weights = { valueScore: 50, easeScore: 10, demandScore: 10, fitScore: 20, confidenceScore: 10 }
  const item = product('Existing', { ...ratings(5), valueScore: 0 })
  assert.equal(productPriorityScore(item, null, weights).score, priorityScore(item, weights).score)
  assert.equal(productPriorityScore(item, null, weights).score, 50)
  assert.equal(productPriorityScore(item, defaultProductPriorityRubric(), weights).score, 75)
  assert.equal(resolveProductPriorityRubric(null, { broken: true }).criteria[0].weight, 25)
})

test('custom criteria change product order, shortlist and completeness while funding scores remain separate', () => {
  const rubric = customRubric()
  const existingBest = product('Earlier favourite', { ...ratings(5), priorityRatings: { custom_reuse: 1 } })
  const newBest = product('High reuse', { ...ratings(2), priorityRatings: { custom_reuse: 5 } })
  const unknown = product('Unassessed reuse', ratings(5))
  const completed = { ...newBest, id: 'completed', status: 'completed' }
  const records = [existingBest, unknown, completed, newBest]
  const ranked = productPortfolio(records, DEFAULT_PRIORITY_WEIGHTS, records, rubric)
  assert.deepEqual(ranked.map(item => item.record.id), ['High reuse', 'Earlier favourite', 'Unassessed reuse', 'completed'])
  assert.deepEqual(productOverview(ranked).topProducts.map(item => item.record.id), ['High reuse', 'Earlier favourite'])
  assert.equal(productOverview(ranked).counts.needsAssessment, 1)
  assert.deepEqual(sortProductPortfolio(ranked, 'priority-asc').map(item => item.record.id), ['Earlier favourite', 'High reuse', 'Unassessed reuse', 'completed'])
  assert.equal(priorityScore({ ...existingBest, data: { ...existingBest.data, initiativeType: 'funding' } }).score, 100)
  assert.equal(ranked[0].answered, 1); assert.equal(ranked[0].total, 1)
})

test('missing custom answers create honest ranges while zero and disabled answers retain their meaning', () => {
  const rubric = customRubric()
  rubric.criteria[0].weight = 25; rubric.criteria.at(-1).weight = 75
  const partial = productPriorityScore(product('Partial', { valueScore: 4 }), rubric)
  assert.equal(partial.score, null); assert.equal(partial.lower, 20); assert.equal(partial.upper, 95)
  assert.equal(partial.answered, 1); assert.equal(partial.total, 2)
  assert.equal(productPriorityScore(product('Zero', { valueScore: 4, priorityRatings: { custom_reuse: 0 } }), rubric).score, 20)
  rubric.criteria[0].enabled = false; rubric.criteria.at(-1).weight = 100
  assert.equal(productPriorityScore(product('Only reuse', { priorityRatings: { custom_reuse: 3 } }), rubric).score, 60)
  assert.equal(productPriorityScore(product('Unknown', { priorityRatings: { custom_reuse: null } }), rubric).score, null)
})

test('criterion renaming and reordering retain stable answers and legacy builtin input', () => {
  const rubric = customRubric()
  const record = product('Stable', { ...ratings(3), priorityRatings: { custom_reuse: 4, custom_retired: 2 } })
  const before = JSON.stringify(record)
  rubric.criteria.at(-1).label = 'Reusable assets'; rubric.criteria.at(-1).question = 'What existing assets can we use?'
  rubric.criteria.reverse()
  const scored = productPriorityScore(record, rubric)
  assert.equal(scored.score, 80); assert.equal(scored.contributions[0].label, 'Reusable assets')
  assert.equal(JSON.stringify(record), before)
  assert.equal(productPriorityScore(record, defaultProductPriorityRubric()).score, 60)
  assert.equal(record.data.priorityRatings.custom_retired, 2)
})

test('disabled and zero-weight builtin questions no longer create hidden shortlist blockers', () => {
  const item = product('Blocked by default', { ...ratings(5), easeScore: 0, fitScore: 0, priorityRatings: { custom_reuse: 5 } })
  assert.equal(productPriorityBlockers(item, defaultProductPriorityRubric()).length, 2)
  assert.deepEqual(productPriorityBlockers(item, customRubric()), [])
  const rubric = defaultProductPriorityRubric()
  rubric.criteria.find(item => item.key === 'easeScore').enabled = false
  rubric.criteria.find(item => item.key === 'valueScore').weight += 15
  assert.deepEqual(productPriorityBlockers(item, rubric), ['Outside our pathway'])
  const linkedFund = { id: 'fund', kind: 'funding', data: { eligibilityStatus: 'ineligible' } }
  assert.deepEqual(productPriorityBlockers({ ...item, data: { ...item.data, relatedId: 'fund' } }, customRubric(), undefined, [linkedFund]), ['Not eligible for linked funding'])
})

test('settings reject ambiguous definitions, unsafe identifiers and invalid enabled totals', () => {
  const mutate = change => { const rubric = defaultProductPriorityRubric(); change(rubric); return rubric }
  const invalid = [
    {}, { version: 2, criteria: [] },
    mutate(item => { item.criteria[0].weight = 24 }),
    mutate(item => { item.criteria[0].weight = 25.5 }),
    mutate(item => { item.criteria[0].enabled = 'false' }),
    mutate(item => { item.criteria[0].label = ' ' }),
    mutate(item => { item.criteria[0].options = ['Only one'] }),
    mutate(item => { item.criteria[0].question = 'x'.repeat(241) }),
    mutate(item => { item.criteria[0].key = '__proto__' }),
    mutate(item => { item.criteria[0].key = item.criteria[1].key }),
    mutate(item => { item.criteria[0].key = 'custom_missing_builtin' }),
    mutate(item => { item.criteria[0].formula = 'eval(user)' }),
    mutate(item => { item.criteria[0].options[0] = 'bad\0text' }),
  ]
  for (const rubric of invalid) {
    assert.throws(() => normalizeProductPriorityRubric(rubric))
    assert.throws(() => validateProductPriorityRubric(rubric))
  }
  assert.equal(normalizeProductPriorityRubric(null), null)
  const maximum = defaultProductPriorityRubric()
  for (let index = 0; index < 7; index++) maximum.criteria.push({ ...customRubric().criteria.at(-1), key: `custom_${index}`, enabled: false })
  assert.equal(normalizeProductPriorityRubric(maximum).criteria.length, 12)
  maximum.criteria.push({ ...maximum.criteria.at(-1), key: 'custom_extra' })
  assert.throws(() => normalizeProductPriorityRubric(maximum))
})

test('native-compatible review, draft and CSV validation retain custom answers without replacing builtin scores', () => {
  const data = { valueScore: 3, priorityRatings: { custom_reuse: 5, custom_retired: null } }
  const record = product('Imported', data)
  assert.deepEqual(validateRecordDraft(record), [])
  const saved = validateRecord(record, context, null, true)
  assert.deepEqual(saved.data.priorityRatings, data.priorityRatings); assert.equal(saved.data.valueScore, 3)
  const field = importFields('initiative').find(item => item.key === 'priorityRatings')
  assert.equal(field.shape, 'object'); assert.equal(field.maxEntries, 32)
  assert.deepEqual(parseStructuredCell(JSON.stringify(data.priorityRatings), field), data.priorityRatings)
  const csv = writeCsv([['kind', 'name', 'initiativeType', 'valueScore', 'priorityRatings'], ['initiative', 'Imported', 'product', '3', JSON.stringify(data.priorityRatings)]])
  const imported = parseCsvRecords(csv)[0]
  assert.deepEqual(imported.data.priorityRatings, data.priorityRatings); assert.equal(imported.data.valueScore, 3)
  const contract = importContract({ productPriorityRubric: customRubric(), secret: 'Never export this' })
  assert.equal(contract.structuredFields.priorityRatings.maxProperties, 32)
  assert.equal(contract.productScoring.current.criteria.at(-1).key, 'custom_reuse')
  assert.equal(contract.productScoring.inheritsLegacyWeights, false)
  assert.equal(contract.productScoring.factoryDefaults.criteria[0].weight, 25)
  assert.equal(JSON.stringify(contract).includes('Never export this'), false)
})

test('malformed, prototype, excessive and misplaced custom answers fail before persistence', () => {
  for (const answers of [null, [], { valueScore: 5 }, { custom_bad: 6 }, { custom_bad: -1 }, { custom_bad: 1.5 }, { custom_bad: '5' }, { custom_bad: true }, JSON.parse('{"__proto__":5}'), Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`custom_${index}`, 1]))]) {
    assert.throws(() => normalizeProductPriorityRatings(answers))
    assert.throws(() => validateRecord(product('Invalid', { priorityRatings: answers }), context))
    assert.ok(validateRecordDraft(product('Invalid', { priorityRatings: answers })).some(item => item.field === 'priorityRatings'))
  }
  assert.throws(() => validateRecord({ kind: 'funding', name: 'Wrong section', data: { priorityRatings: { custom_reuse: 5 } } }, context))
  assert.deepEqual(normalizeProductPriorityRatings({}), {})
})
