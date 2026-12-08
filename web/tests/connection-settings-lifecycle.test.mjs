import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, h } from 'vue'
import { build } from 'esbuild'

const bundle = await build({
  entryPoints: ['web/lib/integrations/use-connection-settings.js'], bundle: true, write: false, format: 'esm', platform: 'node', external: ['vue'], logLevel: 'silent',
  plugins: [{ name: 'fixture-integration-api', setup(builder) {
    builder.onResolve({ filter: /\/integrations\.js$/ }, () => ({ path: 'integration-fixture', namespace: 'fictional' }))
    builder.onLoad({ filter: /.*/, namespace: 'fictional' }, () => ({ contents: 'export const getIntegrationStatus = signal => globalThis.connectionFixture.read(signal); export const saveIntegrationSettings = changes => globalThis.connectionFixture.save(changes);' }))
  } }],
})
const source = bundle.outputFiles[0].text.replace(/from "vue"/g, `from ${JSON.stringify(import.meta.resolve('vue'))}`)
const { useConnectionSettings } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
const flush = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail }); return { promise, resolve, reject } }
const server = (settings = {}) => ({ calendar: { available: true }, deck: { available: true }, settings: { calendarEnabled: true, calendarKey: 'saved-calendar', deckEnabled: false, ...settings } })

/** Mount the actual composable with Vue lifecycle hooks and a tiny in-memory renderer. */
function mount(t, fixture, check = async () => {}) {
  const previous = globalThis.connectionFixture
  globalThis.connectionFixture = fixture
  const renderer = createRenderer({
    createElement: tag => ({ tag, children: [] }), createText: text => ({ text }), createComment: text => ({ text }),
    insert: (node, parent) => parent.children.push(node), remove: () => {}, setText: () => {}, setElementText: () => {},
    parentNode: () => null, nextSibling: () => null, patchProp: () => {},
  })
  let state
  const notifications = []
  const app = renderer.createApp({ setup() { state = useConnectionSettings('calendar', check, text => notifications.push(text)); return () => h('div') } })
  app.mount({ children: [] })
  t.after(() => { app.unmount(); globalThis.connectionFixture = previous })
  return { state, app, notifications }
}

test('a late aborted refresh cannot replace a newer draft, loading state or verified result', async t => {
  const first = deferred(); const second = deferred(); const signals = []
  const { state } = mount(t, { read(signal) { signals.push(signal); return signals.length === 1 ? first.promise : second.promise } })
  const current = state.refresh()
  assert.equal(signals[0].aborted, true)
  first.resolve(server({ calendarKey: 'stale-calendar' }))
  await flush()
  assert.equal(state.loading.value, true)
  assert.equal(state.draft.calendarKey, '')
  second.resolve(server({ calendarKey: 'current-calendar' }))
  await current
  assert.equal(state.draft.calendarKey, 'current-calendar')
  assert.equal(state.loading.value, false)
  assert.ok(state.checkedAt.value)
})

test('saving one card preserves another connector and makes no implicit sync or resource creation', async t => {
  let remote = server(); const writes = []; let checks = 0
  const { state, notifications } = mount(t, {
    read: async () => remote,
    save: async changes => { writes.push(changes); remote = server({ ...remote.settings, ...changes, deckEnabled: true, deckBoardId: 7 }); return remote },
  }, async () => { checks++ })
  await flush()
  state.draft.calendarKey = 'chosen-calendar'
  assert.equal(await state.save(), true)
  assert.deepEqual(writes, [{ calendarKey: 'chosen-calendar' }])
  assert.equal(remote.settings.deckEnabled, true)
  assert.equal(remote.settings.deckBoardId, 7)
  assert.equal(state.dirty.value, false)
  assert.equal(checks, 2, 'saving performs a follow-up read-only access check')
  assert.deepEqual(notifications, ['Calendar settings saved.'])
})

test('failed discovery retains draft settings and cannot retain a successful access-check claim', async t => {
  let fail = false
  const { state } = mount(t, { read: async () => { if (fail) throw new Error('Fictional unavailable app'); return server() } })
  await flush()
  assert.ok(state.checkedAt.value)
  state.draft.calendarKey = 'unsaved-calendar'
  fail = true
  await state.refresh()
  assert.equal(state.draft.calendarKey, 'unsaved-calendar')
  assert.equal(state.saved.value.calendarKey, 'saved-calendar')
  assert.equal(state.checkedAt.value, '')
  assert.match(state.error.value, /unavailable/)
})

test('refresh adopts server changes without replacing deliberate unsaved choices, and reset is local', async t => {
  let remote = server(); let writes = 0
  const { state } = mount(t, { read: async () => remote, save: async () => { writes++; return remote } })
  await flush()
  state.draft.calendarKey = 'my-unsaved-choice'
  remote = server({ calendarEnabled: false, calendarKey: 'another-tab-choice' })
  await state.refresh()
  assert.equal(state.draft.calendarKey, 'my-unsaved-choice')
  assert.equal(state.draft.calendarEnabled, false)
  await state.reset()
  assert.equal(state.draft.calendarKey, 'another-tab-choice')
  assert.equal(state.dirty.value, false)
  assert.equal(writes, 0)
})

test('unmounting aborts discovery and a late settings save cannot report success in another workspace', async t => {
  const outgoing = deferred(); const signals = []
  const { state, app, notifications } = mount(t, { read: async signal => { signals.push(signal); return server() }, save: () => outgoing.promise })
  await flush()
  state.draft.calendarKey = 'new-calendar'
  const saving = state.save()
  app.unmount()
  outgoing.resolve(server({ calendarKey: 'new-calendar' }))
  assert.equal(await saving, false)
  assert.equal(signals[0].aborted, true)
  assert.deepEqual(notifications, [])
})
