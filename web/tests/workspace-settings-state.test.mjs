import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, nextTick, reactive } from 'vue'
import { useWorkspaceSettings } from '../composables/useWorkspaceSettings.js'
import { DEFAULT_SETTINGS } from '../../shared/constants.js'

const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const settings = patch => ({ ...structuredClone(DEFAULT_SETTINGS), ...patch })
const row = id => ({ id, kind: 'organization', name: id, revision: 1, deletedAt: '2026-12-01T10:00:00Z' })

/** Use the actual composable and Vue lifecycle; deliberately deliver responses after abort. */
function mount(t, request = () => {}) {
  const boot = reactive({ user: { id: 'manager' }, workspace: { id: 'a' },
    workspaces: [{ id: 'a', role: 'manager' }], capabilities: { canManage: true }, settings: settings() })
  const events = []; let state
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  const app = renderer.createApp({ setup() {
    state = useWorkspaceSettings({ boot: () => boot, request, emit: (...args) => events.push(args) })
    return () => null
  } })
  app.mount({})
  let mounted = true
  const unmount = () => { if (mounted) { app.unmount(); mounted = false } }
  t.after(unmount)
  return { state, boot, events, unmount }
}

test('Settings refresh untouched fields while preserving drafts and identifying conflicting fields', async t => {
  const f = mount(t)
  f.state.settings.staleDays = 90
  f.boot.settings = settings({ defaultCurrency: 'DKK' }); await nextTick()
  assert.equal(f.state.settings.defaultCurrency, 'DKK')
  assert.equal(f.state.settings.staleDays, 90)
  assert.deepEqual(f.state.conflicts.value, [])
  f.boot.settings = settings({ staleDays: 120, defaultCurrency: 'DKK' }); await nextTick()
  assert.equal(f.state.settings.staleDays, 90)
  assert.deepEqual(f.state.conflicts.value, ['Reconnect after'])
  f.state.discardSettings()
  assert.equal(f.state.settings.staleDays, 120)
  assert.equal(f.state.dirty.value, false)
})

test('saving advanced settings refreshes and patches only changed keys, preserving newer unrelated settings', async t => {
  const calls = []
  const current = settings({ defaultCurrency: 'DKK', branding: { companyName: 'Another manager edit', logo: null } })
  const f = mount(t, async (path, options) => {
    calls.push({ path, ...options })
    return { settings: options.method === 'PUT' ? { ...current, ...options.body } : current }
  })
  f.state.settings.staleDays = 90
  await f.state.saveSettings()
  assert.equal(calls.length, 2)
  assert.equal(calls[0].path, '/settings')
  assert.deepEqual(calls[1].body, { staleDays: 90 })
  assert.equal(f.state.settings.defaultCurrency, 'DKK')
  assert.equal(f.state.dirty.value, false)
  assert.equal(f.events[0][1].branding.companyName, 'Another manager edit')
})

test('a same-field change discovered before save preserves the draft without sending a write', async t => {
  const calls = []
  const f = mount(t, async (path, options) => { calls.push({ path, ...options }); return { settings: settings({ staleDays: 120 }) } })
  f.state.settings.staleDays = 90
  await f.state.saveSettings()
  assert.equal(calls.length, 1)
  assert.equal(f.state.settings.staleDays, 90)
  assert.match(f.state.error.value, /changed in another session/)
  assert.equal(f.events.length, 0)
})

test('an incomplete settings response cannot reset the draft or trigger a write', async t => {
  const calls = []
  const f = mount(t, async (path, options) => { calls.push({ path, ...options }); return {} })
  f.state.settings.staleDays = 90
  await f.state.saveSettings()
  assert.equal(calls.length, 1)
  assert.equal(f.state.settings.staleDays, 90)
  assert.match(f.state.error.value, /could not be read/)
  assert.equal(f.events.length, 0)
})

test('a draft already saved elsewhere refreshes parent settings without issuing another write', async t => {
  const calls = []
  const latest = settings({ staleDays: 90, defaultCurrency: 'DKK' })
  const f = mount(t, async (path, options) => { calls.push({ path, ...options }); return { settings: latest } })
  f.state.settings.staleDays = 90
  await f.state.saveSettings()
  assert.equal(calls.length, 1)
  assert.equal(f.state.dirty.value, false)
  assert.deepEqual(f.events, [['settings', latest]])
})

test('deleted-record paging stops immediately at a workspace change and discards late private results', async t => {
  const pending = deferred(); const calls = []
  const f = mount(t, (path, options) => { calls.push({ path, ...options }); return pending.promise })
  const reading = f.state.loadDeleted()
  f.boot.workspace = { id: 'b' }
  assert.equal(calls[0].signal.aborted, true)
  pending.resolve({ items: Array.from({ length: 200 }, (_, id) => row(`old-${id}`)), total: 201 })
  await reading
  assert.equal(calls.length, 1, 'no second page is requested using the new workspace')
  assert.deepEqual(f.state.deleted.value, [])
  assert.equal(f.state.deletedLoaded.value, false)
})

test('an accepted settings response from an old workspace cannot emit settings or clear a newer save', async t => {
  const old = deferred(); const current = deferred(); const calls = []
  const f = mount(t, (path, options) => {
    calls.push({ path, ...options })
    if (!options.method) return Promise.resolve({ settings: settings() })
    return calls.filter(call => call.method === 'PUT').length === 1 ? old.promise : current.promise
  })
  f.state.settings.staleDays = 90
  const first = f.state.saveSettings(); await nextTick()
  f.boot.workspace = { id: 'b' }
  f.state.settings.staleDays = 100
  const second = f.state.saveSettings(); await nextTick()
  old.resolve({ settings: settings({ staleDays: 90 }) }); await first
  assert.equal(f.state.saving.value, true)
  assert.equal(f.events.length, 0)
  current.resolve({ settings: settings({ staleDays: 100 }) }); await second
  assert.equal(f.state.settings.staleDays, 100)
  assert.equal(f.events.filter(([event]) => event === 'settings').length, 1)
})

test('revoking management aborts deleted reads and handlers no longer write management actions', async t => {
  const response = deferred(); const calls = []
  const f = mount(t, (path, options) => { calls.push({ path, ...options }); return response.promise })
  const reading = f.state.loadDeleted()
  f.boot.capabilities.canManage = false
  assert.equal(calls[0].signal.aborted, true)
  response.resolve({ items: [row('restricted')], total: 1 }); await reading
  f.state.settings.staleDays = 70
  await Promise.all([f.state.saveSettings(), f.state.sample(), f.state.restore(row('restricted')), f.state.loadDeleted()])
  assert.equal(calls.length, 1)
  assert.deepEqual(f.state.deleted.value, [])
  assert.equal(f.events.length, 0)
})

test('restoring serializes duplicate clicks and prevents an older deleted-list read from restoring stale UI', async t => {
  const read = deferred(); const restore = deferred(); const calls = []
  const f = mount(t, (path, options) => { calls.push({ path, ...options }); return options.method === 'POST' ? restore.promise : read.promise })
  f.state.deleted.value = [row('one')]
  const reading = f.state.loadDeleted()
  const restoring = f.state.restore(row('one'))
  await f.state.restore(row('one'))
  assert.equal(calls.filter(call => call.method === 'POST').length, 1)
  assert.equal(calls[0].signal.aborted, true)
  restore.resolve({}); await restoring
  read.resolve({ items: [row('one')], total: 1 }); await reading
  assert.deepEqual(f.state.deleted.value, [])
  assert.equal(f.events.filter(([name]) => name === 'refresh').length, 1)
})

test('late workspace creation and sample responses after unmount never navigate or refresh another view', async t => {
  for (const action of ['createWorkspace', 'sample']) {
    const response = deferred(); let signal
    const f = mount(t, (_path, options) => { signal = options.signal; return response.promise })
    f.state.workspaceName.value = 'Fictional test workspace'
    const running = f.state[action](); f.unmount()
    response.resolve({ workspace: { id: 'created' }, created: 3 }); await running
    assert.equal(signal.aborted, true)
    assert.equal(f.events.length, 0)
  }
})
