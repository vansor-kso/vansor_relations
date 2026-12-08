import assert from 'node:assert/strict'
import test from 'node:test'
import { isWorkspaceAbort, useWorkspace } from '../composables/useWorkspace.js'

/** Deliver late responses even after abort to verify state guards independently of fetch. */
function harness() {
  const calls = []; let selected = ''
  const store = useWorkspace({
    selectWorkspace(id) { selected = id },
    request(path, options = {}) {
      let resolve; let reject
      const result = new Promise((yes, no) => { resolve = yes; reject = no })
      calls.push({ path, workspace: selected, ...options, resolve, reject })
      return result
    },
  })
  return { store, calls, selected: () => selected }
}
const access = id => ({ workspace: { id }, capabilities: { canEdit: true }, user: { id: 'sam' } })
const record = id => ({ id, kind: 'organization', name: id, revision: 1, data: {} })
const settle = () => new Promise(resolve => setImmediate(resolve))

/** Complete a workspace load through the same bootstrap and paginated API contract. */
async function load(h, id, items = [record(id)]) {
  const result = h.store.load(id)
  h.calls.at(-1).resolve(access(id))
  await settle()
  h.calls.at(-1).resolve({ items, total: items.length })
  await result
}

test('a late bootstrap cannot reactivate a previously selected workspace', async () => {
  const h = harness()
  const oldLoad = h.store.load('old')
  const oldBootstrap = h.calls.at(-1)
  await load(h, 'current')
  oldBootstrap.resolve(access('old'))
  await oldLoad
  assert.equal(oldBootstrap.signal.aborted, true)
  assert.equal(h.selected(), 'current')
  assert.equal(h.store.boot.value.workspace.id, 'current')
  assert.deepEqual(h.store.records.value.map(item => item.id), ['current'])
  assert.equal(h.store.loading.value, false)
})

test('a delayed records page cannot continue paging or mix data into the next workspace', async () => {
  const h = harness()
  await load(h, 'old')
  const cancelled = assert.rejects(h.store.loadRecords(), isWorkspaceAbort)
  const oldPage = h.calls.at(-1)
  const cancelledFailure = assert.rejects(h.store.loadRecords(), isWorkspaceAbort)
  const failedOldPage = h.calls.at(-1)
  await load(h, 'current')
  const requestsBeforeLateResponse = h.calls.length
  oldPage.resolve({ items: Array.from({ length: 200 }, (_, index) => record(`old-${index}`)), total: 201 })
  await cancelled
  failedOldPage.reject(Object.assign(new Error('Old access denied'), { status: 403 }))
  await cancelledFailure
  assert.equal(h.calls.length, requestsBeforeLateResponse)
  assert.deepEqual(h.store.records.value.map(item => item.id), ['current'])
  assert.equal(h.store.capped.value, false)
})

test('an old access refresh cannot replace current permissions or start another records read', async () => {
  const h = harness()
  await load(h, 'old')
  const cancelled = assert.rejects(h.store.refreshAccess(), isWorkspaceAbort)
  const oldRefresh = h.calls.at(-1)
  await load(h, 'current')
  const requestsBeforeLateResponse = h.calls.length
  oldRefresh.resolve({ ...access('old'), capabilities: { canEdit: false } })
  await cancelled
  assert.equal(h.calls.length, requestsBeforeLateResponse)
  assert.equal(h.store.boot.value.workspace.id, 'current')
  assert.equal(h.store.canEdit.value, true)
})

test('late save and delete responses leave the next workspace records and busy state intact', async () => {
  for (const action of ['save', 'remove']) {
    const h = harness()
    await load(h, 'old')
    const cancelled = assert.rejects(h.store[action](record('old')), isWorkspaceAbort)
    const oldMutation = h.calls.at(-1)
    await load(h, 'current')
    const currentCancelled = assert.rejects(h.store.save(record('current')), isWorkspaceAbort)
    const currentMutation = h.calls.at(-1)
    oldMutation.resolve(action === 'save' ? { record: record('old') } : {})
    await cancelled
    assert.deepEqual(h.store.records.value.map(item => item.id), ['current'])
    assert.equal(h.store.busy.value, true)
    assert.deepEqual(h.store.notices.value, [])
    h.store.stopRequests()
    currentMutation.resolve({ record: record('current') })
    await currentCancelled
    assert.equal(h.store.busy.value, false)
  }
})

test('a late read in the same workspace cannot overwrite a successful save', async () => {
  const h = harness(); await load(h, 'current')
  const reading = h.store.loadRecords(); const oldPage = h.calls.at(-1)
  const saved = h.store.save({ ...record('current'), name: 'Updated customer' })
  h.calls.at(-1).resolve({ record: { ...record('current'), name: 'Updated customer', revision: 2 } })
  await saved
  oldPage.resolve({ items: [record('current')], total: 1 }); await reading
  assert.equal(h.store.records.value[0].name, 'Updated customer')
  assert.equal(h.store.records.value[0].revision, 2)
})

test('a late read in the same workspace cannot restore a deleted record or continue stale pagination', async () => {
  const h = harness(); await load(h, 'current')
  const reading = h.store.loadRecords(); const oldPage = h.calls.at(-1)
  const removed = h.store.remove(record('current'))
  h.calls.at(-1).resolve({}); await removed
  const requestCount = h.calls.length
  oldPage.resolve({ items: [record('current')], total: 300 }); await reading
  assert.equal(h.calls.length, requestCount)
  assert.deepEqual(h.store.records.value, [])
})

test('a slower refresh cannot overwrite the result of a newer refresh in the same workspace', async () => {
  const h = harness(); await load(h, 'current')
  const older = h.store.loadRecords(); const oldPage = h.calls.at(-1)
  const newer = h.store.loadRecords(); const newPage = h.calls.at(-1)
  newPage.resolve({ items: [{ ...record('current'), revision: 3 }], total: 1 }); await newer
  oldPage.resolve({ items: [{ ...record('current'), revision: 2 }], total: 1 }); await older
  assert.equal(h.store.records.value[0].revision, 3)
})

test('a read started during an outstanding write cannot replace its later successful result', async () => {
  const h = harness(); await load(h, 'current')
  const saved = h.store.save(record('current')); const mutation = h.calls.at(-1)
  const reading = h.store.loadRecords(); const oldPage = h.calls.at(-1)
  mutation.resolve({ record: { ...record('current'), revision: 2 } }); await saved
  oldPage.resolve({ items: [record('current')], total: 1 }); await reading
  assert.equal(h.store.records.value[0].revision, 2)
})

test('a failed write does not invalidate a valid refresh, while restricted saves still reload access', async () => {
  const h = harness(); await load(h, 'current')
  const reading = h.store.loadRecords(); const freshPage = h.calls.at(-1)
  const failed = assert.rejects(h.store.save(record('current')), /Unavailable/)
  h.calls.at(-1).reject(Object.assign(new Error('Unavailable'), { status: 503 })); await failed
  freshPage.resolve({ items: [{ ...record('current'), revision: 2 }], total: 1 }); await reading
  assert.equal(h.store.records.value[0].revision, 2)
  const saved = h.store.save({ ...record('current'), revision: 2, visibility: 'restricted' })
  h.calls.at(-1).resolve({ record: { ...record('current'), revision: 3, visibility: 'restricted' } })
  await settle()
  assert.equal(h.calls.at(-1).path, '/records?limit=200&offset=0')
  h.calls.at(-1).resolve({ items: [], total: 0 }); await saved
  assert.deepEqual(h.store.records.value, [])
})

test('permission failures still discard inaccessible records when the safety refresh fails', async () => {
  const h = harness(); await load(h, 'current')
  const failed = assert.rejects(h.store.save(record('current')), /No access/)
  h.calls.at(-1).reject(Object.assign(new Error('No access'), { status: 403 }))
  await settle()
  h.calls.at(-1).reject(Object.assign(new Error('No access'), { status: 403 }))
  await failed
  assert.deepEqual(h.store.records.value, [])
})

test('a late workspace read cannot overwrite an acknowledged Deck or Calendar record update', async () => {
  const h = harness(); const original = { ...record('task'), workspaceId: 'current', kind: 'task', status: 'completed' }
  await load(h, 'current', [original])
  const reading = h.store.loadRecords(); const oldPage = h.calls.at(-1)
  assert.equal(h.store.applyServerRecord({ ...original, status: 'open', revision: 2, data: { completedAt: null, dueAt: '2027-01-20' } }), true)
  oldPage.resolve({ items: [original], total: 1 }); await reading
  assert.equal(h.store.byId.value.get('task').status, 'open')
  assert.equal(h.store.byId.value.get('task').revision, 2)
  assert.equal(h.store.byId.value.get('task').data.dueAt, '2027-01-20')
})

test('connector publications cannot revive missing records, mix workspaces or replace newer revisions', async () => {
  const h = harness(); const current = { ...record('task'), workspaceId: 'current', revision: 4 }
  await load(h, 'current', [current])
  for (const update of [
    { ...current, workspaceId: 'old', revision: 5 },
    { ...current, id: 'hidden-or-removed', revision: 5 },
    { ...current, revision: 3 }, { ...current, revision: 4 },
    { ...current, revision: 5, deletedAt: '2026-12-07T08:00:00Z' },
  ]) assert.equal(h.store.applyServerRecord(update), false)
  assert.deepEqual(h.store.records.value, [current])
})
