import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diagramPreferences, productDiagram } from '../lib/products/diagrams.js'
import { productVisuals } from '../lib/products/visuals.js'

test('only known diagram ids and styles survive, without saved chart or record data', () => {
  assert.deepEqual(diagramPreferences({}), [])
  assert.deepEqual(diagramPreferences([null, {}, { id: 'unknown' }, { id: 'funding', style: 'bars', name: 'Private' },
    { id: 'funding' }, { id: 'tasks', style: 'bad' }]), [{ id: 'funding', style: 'bars' }, { id: 'tasks', style: 'ring' }])
})

test('product charts use visible links and backlinks once, leaving missing data unassessed', () => {
  const product = { id: 'p', kind: 'initiative', name: 'Example', data: { initiativeType: 'product', relatedIds: ['idea', 'fund', 't', 'lab'] } }
  const records = [
    { id: 'idea', kind: 'initiative', name: 'Concept', data: { initiativeType: 'idea' } },
    { id: 'lab', kind: 'organization', name: 'Lab', data: {} },
    { id: 'fund', kind: 'funding', name: 'Grant', data: { stage: 'preparing', relatedIds: ['p'] } },
    { id: 'second', kind: 'funding', name: 'Second', data: { relatedIds: ['p'] } },
    { id: 'unrelated', kind: 'funding', name: 'Unrelated', data: {} },
    { id: 'old', kind: 'funding', name: 'Old', status: 'archived', data: { relatedIds: ['p'] } },
    { id: 't', kind: 'task', name: 'Task', data: { completedAt: '2026-07-01' } },
  ]
  const { groups } = productVisuals(product, records)
  const chart = id => productDiagram(id, [...groups, ...groups])
  assert.equal(chart('connections').total, 5)
  assert.deepEqual(chart('funding').rows.map(row => [row.label, row.size]), [['Preparing', 50], ['Unknown', 50]])
  assert.equal(chart('maturity').rows[0].label, 'Unassessed')
  assert.equal(chart('tasks').rows[0].label, 'Completed')
  assert.equal(chart('stakeholders').rows[0].records[0].id, 'lab')
  assert.deepEqual(productDiagram('funding', []), { total: 0, rows: [], fill: '' })
})
