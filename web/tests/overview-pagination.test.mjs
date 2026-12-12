import assert from 'node:assert/strict'
import test from 'node:test'
import { overviewAttention } from '../lib/overview/attention.js'

function fixture() {
  return {
    deadlines: {
      overdue: Array.from({ length: 15 }, (_, i) => ({ record: { id: `task-${i}`, kind: 'task', name: `Task ${i}` }, days: -2, date: '2027-01-02' })),
      upcoming: [],
    },
    funding: { unassessed: [], upcoming: [] },
    products: { ranked: [{ record: { id: 'product', name: 'Fictional product', data: {} }, score: null }] },
    stakeholders: { noFollowup: [{ id: 'person' }], stale: [{ id: 'person', name: 'Fictional contact', priority: 'high', data: {} }], lastContact: {} },
  }
}

test('expanded attention preserves the balanced first page and all other eligible actions exactly once', () => {
  const first = overviewAttention(fixture())
  const all = overviewAttention(fixture(), { includeAll: true })
  assert.equal(first.length, 6)
  assert.equal(all.length, 17)
  assert.deepEqual(all.slice(0, 6), first)
  assert.equal(new Set(all.map(item => item.recordId)).size, 17)
})

test('empty attention queue has no placeholder actions', () => {
  const input = { deadlines: { overdue: [], upcoming: [] }, funding: { unassessed: [], upcoming: [] }, products: { ranked: [] }, stakeholders: { stale: [], noFollowup: [], lastContact: {} } }
  assert.deepEqual(overviewAttention(input, { includeAll: true }), [])
})
