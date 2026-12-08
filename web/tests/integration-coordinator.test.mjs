import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { useWorkspace } from '../composables/useWorkspace.js'

// Keep the production coordinator and queue intact; replace only external app I/O.
const context = Symbol.for('vansor.integration-coordinator-test')
const modules = {
  './api.js': "export const runtime = () => ({mode:'nextcloud'}); export const api = (...args) => io.api(...args);",
  './integrations/calendar.js': 'export const syncCalendarConnection = (...args) => io.calendar(...args); export const executeCalendarOperation = () => { throw new Error("Unexpected Calendar write") };',
  './integrations/deck-sync.js': 'export const getDeckLinkedIds = (...args) => io.linked(...args); export const syncDeckLinked = (...args) => io.deck(...args); export const connectAutomaticDeckTask = (...args) => io.automaticDeck(...args);',
  './integrations/deck.js': 'export const executeDeckConnection = () => { throw new Error("Unexpected Deck creation") }; export const getDeckBoards = () => []; export const getDeckStacks = () => [];',
  './integrations/files.js': 'export const pickNextcloudFile = () => {}; export const uploadNextcloudFile = () => {};',
}
const coordinatorUrl = new URL('../lib/integrations.js', import.meta.url).href
const hooks = registerHooks({
  resolve(specifier, options, next) {
    return options.parentURL === coordinatorUrl && modules[specifier]
      ? { url: 'vansor-test:' + specifier, shortCircuit: true } : next(specifier, options)
  },
  load(url, options, next) {
    if (!url.startsWith('vansor-test:')) return next(url, options)
    return { format: 'module', shortCircuit: true, source: `const io = new Proxy({}, {get: (_, key) => globalThis[Symbol.for('vansor.integration-coordinator-test')][key]}); ${modules[url.slice(12)]}` }
  },
})
const { syncPending, stopIntegrationSync, subscribeIntegrationUpdates } = await import(coordinatorUrl)
hooks.deregister()

/** Hold synchronization after discovery so a new connection can arrive mid-scan. */
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

/** Simulate current server permission-filtered discovery, without any native writes. */
function harness() {
  stopIntegrationSync()
  const hold = deferred(); const active = deferred()
  const state = { linkedIds: [], pendingDeckIds: [], automaticDeckIds: [], enabled: true, discoveries: 0, deckCalls: [], automaticDeckCalls: [], calendarCalls: [] }
  globalThis[context] = {
    async api(path) {
      if (path === '/integrations/pending') return { recordIds: ['active', 'background'], deckRecordIds: state.enabled ? [...state.pendingDeckIds] : [], automaticDeckRecordIds: state.enabled ? [...state.automaticDeckIds] : [] }
      if (path === '/integrations/calendar/links') return { recordIds: [] }
      if (path.startsWith('/integrations/records/')) return { calendar: { status: 'synced' }, deck: { status: 'not-connected' } }
      throw new Error('Unexpected request: ' + path)
    },
    async linked() { state.discoveries++; return { recordIds: state.enabled ? [...state.linkedIds] : [] } },
    async deck(id) { state.deckCalls.push(id); return { status: 'synced', changed: false } },
    async automaticDeck(id) { state.automaticDeckCalls.push(id); return { status: 'synced', changed: true } },
    async calendar(id) {
      state.calendarCalls.push(id)
      if (id === 'active') { active.resolve(); await hold.promise }
      return { status: 'synced', changed: false }
    },
  }
  return { state, hold, active }
}

test('a newly linked task saved during a scan reaches Deck in the same flight', async () => {
  const h = harness(); const flight = syncPending(); await h.active.promise
  h.state.linkedIds = ['new-task']
  assert.equal(syncPending({ recordIds: ['new-task'] }), flight)
  h.hold.resolve(); const result = await flight
  assert.deepEqual(h.state.deckCalls, ['new-task'])
  assert.deepEqual(h.state.calendarCalls, ['active', 'new-task', 'background'])
  assert.equal(h.state.discoveries, 2)
  assert.equal(result.failed, 0)
})

test('new pending Deck connections are discovered in the same flight', async () => {
  const h = harness(); const flight = syncPending(); await h.active.promise
  h.state.pendingDeckIds = ['pending-task']; syncPending({ recordIds: ['pending-task'] })
  h.hold.resolve(); await flight
  assert.deepEqual(h.state.deckCalls, ['pending-task'])
})

test('a newly eligible automatic task uses full task creation and reports its changed record', async () => {
  const h = harness(); const flight = syncPending(); await h.active.promise
  h.state.automaticDeckIds = ['own-open-task']; syncPending({ recordIds: ['own-open-task'] })
  h.hold.resolve(); const result = await flight
  assert.deepEqual(h.state.automaticDeckCalls, ['own-open-task'])
  assert.deepEqual(h.state.deckCalls, [])
  assert.deepEqual(result.changedRecordIds, ['own-open-task'])
  assert.equal(result.failed, 0)
})

test('priority saves still honor disabled Deck synchronization and batch discovery', async () => {
  const h = harness(); const flight = syncPending(); await h.active.promise
  h.state.enabled = false; h.state.linkedIds = ['one', 'two']; h.state.pendingDeckIds = ['three']; h.state.automaticDeckIds = ['one']
  syncPending({ recordIds: ['one', 'two', 'three'] }); h.hold.resolve(); await flight
  assert.deepEqual(h.state.deckCalls, [])
  assert.deepEqual(h.state.automaticDeckCalls, [])
  assert.equal(h.state.discoveries, 2)
  assert.deepEqual(h.state.calendarCalls, ['active', 'one', 'two', 'three', 'background'])
})

test('workspace cancellation never rediscovers or writes old queued connections', async () => {
  const h = harness(); const flight = syncPending(); await h.active.promise
  h.state.linkedIds = ['old-task']; syncPending({ recordIds: ['old-task'] })
  stopIntegrationSync(); h.hold.resolve()
  await assert.rejects(flight, error => error.name === 'AbortError')
  assert.deepEqual(h.state.deckCalls, [])
  assert.equal(h.state.discoveries, 1)
})

test('a Deck reopening reaches canonical task state before unrelated background work finishes', async () => {
  stopIntegrationSync()
  const later = deferred(); const release = deferred()
  const closed = { id: 'target', workspaceId: 'w1', kind: 'task', name: 'Fictional proposal task', status: 'completed', revision: 3, data: { completedAt: '2026-12-07T08:00:00Z' } }
  const reopened = { ...closed, status: 'open', revision: 4, data: { completedAt: null, dueAt: '2027-01-20' } }
  const workspace = useWorkspace({ selectWorkspace() {}, request: async path => path === '/bootstrap'
    ? { workspace: { id: 'w1' }, capabilities: { canEdit: true } } : { items: [closed], total: 1 } })
  await workspace.load('w1')
  globalThis[context] = {
    async api(path) {
      if (path === '/integrations/pending') return { recordIds: ['target', 'later-background'] }
      if (path === '/integrations/calendar/links') return { recordIds: [] }
      return { calendar: { status: 'synced' }, deck: { status: 'linked' } }
    },
    async linked() { return { recordIds: ['target'] } },
    async deck() { return { status: 'synced', changed: true, record: reopened } },
    async calendar(id) {
      if (id === 'later-background') { later.resolve(); await release.promise }
      return { status: 'synced', changed: false }
    },
  }
  const unsubscribe = subscribeIntegrationUpdates((id, update) => {
    if (update?.changed && update.record) workspace.applyServerRecord(update.record)
  })
  let finished = false
  const flight = syncPending().then(result => { finished = true; return result })
  try {
    await later.promise
    assert.equal(finished, false, 'The regression must inspect the UI while the workspace scan remains pending')
    assert.equal(workspace.byId.value.get('target').status, 'open')
    assert.equal(workspace.records.value.filter(record => record.status === 'completed').length, 0)
    assert.equal(workspace.byId.value.get('target').data.dueAt, '2027-01-20')
  } finally { release.resolve(); await flight; unsubscribe() }
})
