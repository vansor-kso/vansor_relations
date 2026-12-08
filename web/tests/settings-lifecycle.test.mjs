import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, markRaw, nextTick, reactive } from 'vue'

/** Compile real Settings scripts/templates, replacing only child panels and the network boundary. */
async function component(relative, inlineTemplate = false) {
  const url = new URL(relative, import.meta.url)
  const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
  const compiled = compileScript(descriptor, { id: relative, inlineTemplate, templateOptions: { compilerOptions: { hoistStatic: false } } })
  let source = compiled.content
    .replace(/^import \{ appUpdateUrls, checkAppUpdate \} from .+$/m,
      "const appUpdateUrls = () => ({ manage: 'https://nextcloud.example.invalid/settings/apps/installed/vansor_relations' }); const checkAppUpdate = options => globalThis.settingsFixture.request(options);")
    .replace(/^import (\w+) from .+$/gm, (_, name) => name === 'WorkspaceSettings'
      ? "const WorkspaceSettings = { emits: ['access-updated'], setup(props, { emit }) { globalThis.settingsFixture.emitAccess = () => emit('access-updated'); return () => null } };"
      : `const ${name} = { render: () => null };`)
    .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)
  const { default: result } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
  if (!inlineTemplate) result.render = () => null
  return result
}
const AppUpdateSettings = await component('../components/settings/AppUpdateSettings.vue')
const SettingsView = await component('../components/SettingsView.vue', true)
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail }); return { promise, resolve, reject } }
const result = version => ({ installedVersion: version, availableVersion: null, checkedAt: '2027-01-01T10:00:00Z' })

/** Use Vue's real lifecycle and event propagation with lightweight host nodes instead of a browser. */
function mount(t, target, request = async () => result('0.1.4')) {
  const previous = { window: globalThis.window, fixture: globalThis.settingsFixture }
  globalThis.window = { VANSOR_CONFIG: { mode: 'nextcloud' } }
  globalThis.settingsFixture = { request }
  let focused = null; let accessUpdates = 0
  const renderer = createRenderer({
    createElement: tag => markRaw({ tag, children: [], props: {}, style: { display: '' }, focus() { focused = this } }),
    createText: text => ({ text, children: [] }), createComment: text => ({ text, children: [] }),
    insert(node, parent, anchor) {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const position = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(position < 0 ? parent.children.length : position, 0, node)
    },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text; node.children = [] },
    parentNode: node => node.parent,
    nextSibling(node) { return node.parent?.children[node.parent.children.indexOf(node) + 1] || null },
    patchProp(node, key, previous, next) { node.props[key] = next; if (key === 'style') Object.assign(node.style, next || {}) },
  })
  const boot = reactive({ mode: 'nextcloud', version: '0.1.4', user: { id: 'fictional-admin', isAdmin: true },
    workspace: { id: 'fictional-workspace', name: 'Fictional workspace' }, capabilities: { canManage: true, canEdit: true }, settings: { branding: {} } })
  const root = { children: [] }
  const app = renderer.createApp(target, { boot, records: [], onAccessUpdated: () => { accessUpdates++ } })
  app.mount(root)
  const state = app._instance.setupState
  let mounted = true
  const unmount = () => { if (mounted) { app.unmount(); mounted = false } }
  t.after(() => { unmount(); globalThis.window = previous.window; globalThis.settingsFixture = previous.fixture })
  const nodes = () => { const found = []; const visit = node => { found.push(node); node.children?.forEach(visit) }; visit(root); return found }
  return { state, boot, unmount, nodes, focused: () => focused, accessUpdates: () => accessUpdates }
}

test('a late aborted app update response cannot replace the latest check or clear its loading state', async t => {
  const first = deferred(); const second = deferred(); const calls = []
  const { state } = mount(t, AppUpdateSettings, options => { calls.push(options); return calls.length === 1 ? first.promise : second.promise })
  const older = state.check(); const newer = state.check()
  first.resolve(result('0.1.2')); await older
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(state.result, null)
  assert.equal(state.checking, true)
  second.resolve(result('0.1.4')); await newer
  assert.equal(state.result.installedVersion, '0.1.4')
  assert.equal(state.checking, false)
})

test('unmounting an update card discards a late successful response', async t => {
  const response = deferred(); let signal
  const { state, unmount } = mount(t, AppUpdateSettings, options => { signal = options.signal; return response.promise })
  const checking = state.check(); unmount()
  response.resolve(result('0.1.4')); await checking
  assert.equal(signal.aborted, true)
  assert.equal(state.result, null)
  assert.equal(state.error, '')
})

test('administrator privilege or identity changes abort and clear the previous app update check', async t => {
  const response = deferred(); const calls = []
  const { state, boot } = mount(t, AppUpdateSettings, options => { calls.push(options); return response.promise })
  const checking = state.check()
  boot.user.isAdmin = false; await nextTick()
  assert.equal(calls[0].signal.aborted, true)
  response.resolve(result('0.1.4')); await checking
  assert.equal(state.result, null)
  await state.check()
  assert.equal(calls.length, 1, 'a workspace role cannot trigger an administrator check')
  boot.user.isAdmin = true; await nextTick()
  await state.check()
  assert.ok(state.result)
  boot.user.id = 'another-fictional-user'; await nextTick()
  assert.equal(state.result, null)
})

test('Settings tabs support roving focus, arrows, Home and End with only the active panel visible', async t => {
  const fixture = mount(t, SettingsView)
  const tabs = () => fixture.nodes().filter(node => node.props?.role === 'tab')
  const panels = () => fixture.nodes().filter(node => node.props?.role === 'tabpanel')
  assert.equal(tabs().length, 4)
  assert.equal(panels().length, 4)
  assert.equal(panels().filter(node => node.style.display !== 'none').length, 1)
  assert.ok(panels().every(node => node.props.tabindex === '0'))
  let prevented = false
  tabs()[0].props.onKeydown({ key: 'End', preventDefault() { prevented = true } }); await nextTick()
  assert.equal(prevented, true)
  assert.equal(fixture.focused(), tabs()[3])
  assert.equal(tabs()[3].props['aria-selected'], true)
  assert.equal(panels()[3].style.display, '')
  assert.equal(tabs().filter(node => node.props.tabindex === 0).length, 1)
  tabs()[3].props.onKeydown({ key: 'ArrowRight', preventDefault() {} }); await nextTick()
  assert.equal(fixture.focused(), tabs()[0])
  tabs()[0].props.onKeydown({ key: 'ArrowLeft', preventDefault() {} }); await nextTick()
  assert.equal(fixture.focused(), tabs()[3])
  tabs()[3].props.onKeydown({ key: 'Home', preventDefault() {} }); await nextTick()
  assert.equal(fixture.focused(), tabs()[0])
})

test('workspace access updates reach the parent without remounting unrelated Settings panels', async t => {
  const fixture = mount(t, SettingsView)
  const before = fixture.nodes().filter(node => node.props?.role === 'tabpanel')
  globalThis.settingsFixture.emitAccess(); await nextTick()
  assert.equal(fixture.accessUpdates(), 1)
  assert.deepEqual(fixture.nodes().filter(node => node.props?.role === 'tabpanel'), before)
})
