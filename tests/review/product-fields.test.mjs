import test from 'node:test'
import assert from 'node:assert/strict'
import { validateRecord } from '../../review/validation.js'
import { validateRecordDraft } from '../../web/lib/recordValidation.js'

const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }
const product = data => ({ kind: 'initiative', name: 'Fictional product', data: { initiativeType: 'product', ...data } })

test('product maturity and commercial evidence persist without generating a priority score', () => {
  const data = {
    trl: 4, targetTrl: 7, trlEvidence: 'Laboratory report pending independent review.',
    topic: 'Maritime sensing', productLine: 'Example hardware', technologies: 'RF; signal processing', offeringType: 'hardware',
    valueAmount: 0, currency: 'EUR', valueBasis: 'Illustrative first-year sales', revenueProbability: 0,
    revenueHorizon: '2027', tamAmount: 1200000, tamCurrency: 'EUR', tamBasis: 'Illustrative annual global market',
    developmentCost: 0, customerEvidence: 'No commitment yet', strategicFitNotes: 'Needs review',
    marketEvidenceUrl: 'https://example.invalid/evidence',
  }
  const saved = validateRecord(product(data), context)
  for (const [key, value] of Object.entries(data)) assert.deepEqual(saved.data[key], value, key)
  assert.equal(saved.data.valueScore, undefined)
  assert.equal(validateRecord(product({ trl: null }), context).data.trl, null)
  assert.equal(validateRecord(product({}), context).data.trl, undefined)
})

test('product estimates reject missing units, impossible maturity and unsafe evidence', () => {
  for (const data of [
    { trl: 0 }, { trl: 10 }, { trl: 2.5 }, { trl: '4' }, { trl: 6, targetTrl: 4 },
    { revenueProbability: 101 }, { revenueProbability: -1 }, { developmentCost: 12 },
    { tamAmount: 0 }, { tamAmount: -1, tamCurrency: 'EUR' },
    { offeringType: 'invented' }, { marketEvidenceUrl: 'javascript:alert(1)' },
  ]) assert.throws(() => validateRecord(product(data), context), undefined, JSON.stringify(data))
  const errors = validateRecordDraft(product({ trl: 6, targetTrl: 4, tamAmount: 0, developmentCost: 1 }))
  for (const key of ['targetTrl', 'tamCurrency', 'currency']) assert.ok(errors.some(error => error.field === key), key)
})

test('map markers store identifiers only and reject executable, invented or misplaced values', () => {
  for (const kind of ['organization', 'person', 'site']) {
    const data = { mapIcon: 'satellite', mapColor: 'white', ...(kind === 'site' ? { organizationId: 'example' } : {}) }
    const saved = validateRecord({ kind, name: 'Fictional marker', data }, context)
    assert.equal(saved.data.mapIcon, 'satellite')
    assert.equal(saved.data.mapColor, 'white')
    for (const change of [{ mapIcon: '<svg onload=alert(1)>' }, { mapColor: 'url(javascript:evil)' }, { mapIcon: 'unknown-symbol' }]) {
      assert.throws(() => validateRecord({ kind, name: 'Invalid marker', data: { ...data, ...change } }, context))
    }
  }
  assert.throws(() => validateRecord(product({ mapIcon: 'satellite' }), context))
})
