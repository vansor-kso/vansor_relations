import assert from 'node:assert/strict'
import test from 'node:test'
import { createPendingRecordQueue } from '../lib/integrations/pending-work.js'

/** Hold a record operation at its acknowledgement boundary without using timers. */
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

test('a saved customer arriving during a workspace scan runs before the remaining background records', async () => {
  const queue = createPendingRecordQueue(); const active = deferred(); const calls = []
  const flight = queue.drain(['current', 'background-one', 'background-two'], async id => {
    calls.push(id)
    if (id === 'current') await active.promise
  })
  queue.request(['customer', 'customer'])
  assert.deepEqual(calls, ['current'])
  active.resolve(); await flight
  assert.deepEqual(calls, ['current', 'customer', 'background-one', 'background-two'])
})

test('saving the same record during its synchronization schedules another pass without interrupting the first', async () => {
  const queue = createPendingRecordQueue(); const active = deferred(); const calls = []
  const flight = queue.drain(['proposal', 'background'], async id => {
    calls.push(id)
    if (calls.length === 1) await active.promise
  })
  queue.request(['proposal']); queue.request(['proposal'])
  active.resolve(); await flight
  assert.deepEqual(calls, ['proposal', 'proposal', 'background'])
})

test('priority saves already present in the discovery snapshot synchronize once in their new position', async () => {
  const queue = createPendingRecordQueue(); const calls = []
  queue.request(['proposal', '', null, 'proposal'])
  await queue.drain(['background', 'proposal', 'background'], async id => { calls.push(id) })
  assert.deepEqual(calls, ['proposal', 'background'])
  assert.equal(queue.hasPending(), false)
})

test('a fresh save moves ahead of an older hydration batch even when its ID was already queued', async () => {
  const queue = createPendingRecordQueue(); const calls = []
  queue.request(['older-first', 'customer', 'older-last'])
  queue.request(['customer', 'new-proposal', 'customer'])
  await queue.drain(['older-first', 'background', 'customer'], async id => { calls.push(id) })
  assert.deepEqual(calls, ['customer', 'new-proposal', 'older-first', 'older-last', 'background'])
})

test('a save at the scan completion boundary remains discoverable for the final drain', async () => {
  const queue = createPendingRecordQueue(); const calls = []
  const drained = queue.drain([], async id => { calls.push(id) })
  // The coordinator has yielded at await drain(), but its flight has not ended.
  queue.request(['just-saved'])
  await drained
  assert.equal(queue.hasPending(), true)
  while (queue.hasPending()) await queue.drain([], async id => { calls.push(id) })
  assert.deepEqual(calls, ['just-saved'])
})

test('workspace cancellation prevents queued old records from executing in the new workspace', async () => {
  const queue = createPendingRecordQueue(); const active = deferred(); const calls = []; const controller = new AbortController()
  const flight = queue.drain(['active', 'old-background'], async id => { calls.push(id); await active.promise }, controller.signal)
  queue.request(['old-customer']); controller.abort(); active.resolve()
  await assert.rejects(flight, error => error.name === 'AbortError')
  const next = createPendingRecordQueue()
  await next.drain(['new-customer'], async id => { calls.push(id) })
  assert.deepEqual(calls, ['active', 'new-customer'])
})
