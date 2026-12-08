import assert from 'node:assert/strict'
import test from 'node:test'
import { createDocumentSummaryState } from '../composables/useDocumentSummaries.js'

/** A delayed transport deliberately ignores abort to exercise the generation guard. */
function harness() {
  const calls = []
  const state = createDocumentSummaryState({ native: () => true, request(ids, signal) {
    return new Promise((resolve, reject) => calls.push({ ids, signal, resolve, reject }))
  } })
  return { state, calls }
}
const record = id => ({ id, data: { documentChecklist: [{ id: 'proposal', label: 'Proposal' }] } })

test('a late document summary cannot reveal a former record or restore an old ready state', async () => {
  const { state, calls } = harness()
  const old = state.load([record('old')])
  const current = state.load([record('current')])
  calls[1].resolve({ items: [{ recordId: 'current', progress: { readyToSubmit: false } }] })
  await current
  calls[0].resolve({ items: [{ recordId: 'old', progress: { readyToSubmit: true } }] })
  await old
  assert.equal(calls[0].signal.aborted, true)
  assert.deepEqual(Object.keys(state.items.value), ['current'])
  state.stop()
  assert.deepEqual(state.items.value, {})
})

test('revoked Files access or a failed later batch clears readiness instead of displaying a partial snapshot', async () => {
  const { state, calls } = harness()
  const load = state.load(Array.from({ length: 51 }, (_, index) => record(String(index))))
  assert.equal(calls[0].ids.length, 50)
  calls[0].resolve({ items: [{ recordId: '0', progress: { readyToSubmit: true } }] })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls[1].ids.length, 1)
  calls[1].reject(new Error('Folder is no longer accessible.'))
  await load
  assert.deepEqual(state.items.value, {})
  assert.equal(state.error.value, 'Folder is no longer accessible.')
  assert.equal(state.loading.value, false)
})
