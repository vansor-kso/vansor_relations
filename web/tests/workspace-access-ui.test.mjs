import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, markRaw, nextTick, reactive } from 'vue'

const url = new URL('../components/settings/TeamAccessSettings.vue', import.meta.url)
const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
const compiled = compileScript(descriptor, { id: 'team-access-ui', inlineTemplate: true,
  templateOptions: { compilerOptions: { hoistStatic: false } } })
const source = compiled.content
  .replace(/^import \{ api, runtime \} from .+$/m, 'const api = (...args) => globalThis.accessUiFixture.request(...args); const runtime = () => globalThis.accessUiFixture.config;')
  .replace(/^import NcButton from .+$/m, 'const NcButton = { inheritAttrs: false, setup(props, { attrs, slots }) { return () => _fixtureH("button", { type: "button", ...attrs }, slots.default?.()) } };')
  .replace(/^import Icon from .+$/m, 'const Icon = { render: () => null };')
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)
const componentUrl = `data:text/javascript;base64,${Buffer.from(`import { h as _fixtureH } from ${JSON.stringify(import.meta.resolve('vue'))};\n${source}`).toString('base64')}`
const { default: Component } = await import(componentUrl)
const workspaceUrl = new URL('../components/settings/WorkspaceSettings.vue', import.meta.url)
const workspaceDescriptor = parse(await readFile(workspaceUrl, 'utf8'), { filename: workspaceUrl.pathname }).descriptor
const workspaceScript = compileScript(workspaceDescriptor, { id: 'workspace-access-parent-ui', inlineTemplate: true,
  templateOptions: { compilerOptions: { hoistStatic: false } } }).content
  .replace(/^import \{ api \} from .+$/m, 'const api = (...args) => globalThis.accessUiFixture.request(...args);')
  .replace(/^import TeamAccessSettings from .+$/m, `import TeamAccessSettings from ${JSON.stringify(componentUrl)};`)
  .replace(/^import NcButton from .+$/m, 'const NcButton = { inheritAttrs: false, setup(props, { attrs, slots }) { return () => _fixtureH("button", { type: "button", ...attrs }, slots.default?.()) } };')
  .replace(/^import (Icon|NcSelect) from .+$/gm, (_, name) => `const ${name} = { render: () => null };`)
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, workspaceUrl).href : import.meta.resolve(module))}`)
const { default: WorkspaceComponent } = await import(`data:text/javascript;base64,${Buffer.from(`import { h as _fixtureH } from ${JSON.stringify(import.meta.resolve('vue'))};\n${workspaceScript}`).toString('base64')}`)
const flush = async () => { await new Promise(resolve => setImmediate(resolve)); await nextTick() }
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }
const snapshot = () => ({ revision: 3, role: 'admin', canManageGrants: true, canGrantManager: true,
  providers: { groups: { available: true, message: '' }, teams: { available: true, message: '' } }, grants: [],
  members: [{ userId: 'example-admin', displayName: 'Example administrator', role: 'admin', directRole: 'admin', enabled: true,
    sources: [{ kind: 'user', id: 'example-admin', displayName: 'Example administrator', role: 'admin' }] }], membersComplete: true })

/** Render the real template with native keyboard controls and a narrowly mocked API. */
function mount(t, request, mode = 'nextcloud', target = Component) {
  const prior = { fixture: globalThis.accessUiFixture, document: globalThis.document, Document: globalThis.Document, ShadowRoot: globalThis.ShadowRoot }
  globalThis.accessUiFixture = { request, config: { mode } }
  // Vue's real v-model update checks the focused input's DOM root.
  globalThis.Document = class FixtureDocument { activeElement = null }
  globalThis.ShadowRoot = class FixtureShadowRoot {}
  globalThis.document = new globalThis.Document()
  let focused; let accessUpdates = 0
  const renderer = createRenderer({
    createElement(tag) {
      return markRaw({ tag, tagName: tag.toUpperCase(), children: [], props: {}, listeners: {}, style: {}, value: '',
        get options() { return this.children.filter(node => node.tag === 'option') },
        getRootNode() { return globalThis.document },
        focus() { focused = this; globalThis.document.activeElement = this },
        addEventListener(name, handler) { this.listeners[name] = handler }, removeEventListener(name) { delete this.listeners[name] },
        setAttribute(name, value) { this.props[name] = value }, removeAttribute(name) { delete this.props[name] } })
    },
    createText: text => ({ text, children: [] }), createComment: text => ({ comment: text, children: [] }),
    insert(node, parent, anchor) {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const index = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(index < 0 ? parent.children.length : index, 0, node)
    },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text; node.children = [] },
    parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    patchProp(node, key, previous, value) { node.props[key] = value; if (['value', 'type', 'multiple'].includes(key)) node[key] = value },
  })
  const boot = reactive({ user: { id: 'example-admin' }, capabilities: { canManage: true, canManageMembers: true, canEdit: true },
    workspace: { id: 'example-workspace', name: 'Example workspace' }, workspaces: [{ id: 'example-workspace', name: 'Example workspace', role: 'admin' }],
    settings: { roles: [], staleDays: 60, defaultCurrency: 'EUR', customFields: [] } })
  const root = { children: [] }
  const app = renderer.createApp(target, { boot, records: [], onAccessUpdated: () => { accessUpdates++ } })
  app.mount(root)
  t.after(() => { app.unmount(); globalThis.accessUiFixture = prior.fixture; globalThis.document = prior.document; globalThis.Document = prior.Document; globalThis.ShadowRoot = prior.ShadowRoot })
  const nodes = () => { const all = []; const visit = node => { all.push(node); node.children.forEach(visit) }; visit(root); return all }
  const text = node => [node.text || '', ...node.children.map(text)].join(' ')
  return { nodes, text: () => text(root), textOf: text, boot, focused: () => focused, accessUpdates: () => accessUpdates }
}

test('Enter searches without granting access, empty results are announced and a selected native result receives focus', async t => {
  const requests = []; let found = false
  const f = mount(t, async (path, options = {}) => {
    requests.push({ path, ...options })
    return path === '/access' ? snapshot() : { items: found ? [{ kind: 'user', id: 'example-editor', displayName: 'Example editor' }] : [], hasMore: false }
  })
  await flush()
  const input = f.nodes().find(node => node.tag === 'input' && node.props.placeholder === 'Search by name')
  input.value = 'Example'; input.listeners.input({ target: input }); await nextTick()
  let prevented = false
  input.props.onKeydown({ key: 'Enter', preventDefault() { prevented = true } }); await flush()
  assert.equal(prevented, true)
  assert.match(f.text(), /No matching entries are visible/)
  assert.equal(requests.some(request => request.method), false)
  found = true
  input.props.onKeydown({ key: 'Enter', preventDefault() {} }); await flush()
  const result = f.nodes().find(node => node.tag === 'button' && f.textOf(node).includes('Example editor'))
  assert.equal(result.props.type, 'button')
  result.props.onClick(); await nextTick()
  assert.match(f.textOf(f.focused()), /Example editor/)
  const save = f.nodes().find(node => node.tag === 'button' && f.textOf(node).trim() === 'Save access')
  assert.equal(save.props.disabled, false)
  f.boot.capabilities.canManage = false; await nextTick()
  assert.equal(f.nodes().some(node => node.tag === 'button' && f.textOf(node).trim() === 'Save access'), false)
})

test('native access failures have an alert and retain the explicit refresh recovery action', async t => {
  const f = mount(t, async () => { throw Object.assign(new Error('Workspace permissions changed.'), { status: 403 }) })
  await flush()
  assert.match(f.text(), /Workspace permissions changed/)
  assert.ok(f.nodes().some(node => node.props?.role === 'alert'))
  assert.ok(f.nodes().some(node => node.tag === 'button' && f.textOf(node).includes('Refresh access')))
  assert.equal(f.accessUpdates(), 1)
  assert.equal(f.nodes().some(node => node.tag === 'button' && f.textOf(node).trim() === 'Save access'), false)
})

test('standalone review does not simulate native grants or issue native directory requests', async t => {
  let requests = 0
  const f = mount(t, async () => { requests++; return snapshot() }, 'review')
  await flush()
  assert.match(f.text(), /Open Workspace inside Nextcloud/)
  assert.equal(requests, 0)
  assert.equal(f.nodes().some(node => node.tag === 'button'), false)
})

test('bootstrap role and identity changes remount only access, clear former sources and reject late old responses', async t => {
  const reads = []
  const old = snapshot()
  old.members.push({ userId: 'example-colleague', displayName: 'Example colleague', role: 'editor', directRole: null, enabled: true,
    sources: [{ kind: 'group', id: 'former-source', displayName: 'Former privileged source', role: 'editor' }] })
  const f = mount(t, (path, options) => {
    const pending = deferred(); reads.push({ pending, signal: options.signal }); return pending.promise
  }, 'nextcloud', WorkspaceComponent)
  reads[0].pending.resolve(old); await flush()
  assert.match(f.text(), /Former privileged source/)
  const workspaceInput = f.nodes().find(node => node.props?.id === 'new-workspace')
  workspaceInput.value = 'Unsaved workspace name'; workspaceInput.listeners.input({ target: workspaceInput }); await nextTick()
  const refresh = f.nodes().find(node => node.tag === 'button' && f.textOf(node).includes('Refresh access'))
  refresh.props.onClick(); await nextTick()
  assert.equal(reads.length, 2)
  f.boot.workspaces[0].role = 'manager'; await nextTick()
  assert.equal(reads.length, 3)
  assert.equal(reads[1].signal.aborted, true)
  reads[1].pending.resolve(old); await flush()
  assert.doesNotMatch(f.text(), /Former privileged source/)
  assert.match(f.text(), /Reading current workspace permissions/)
  const manager = snapshot(); manager.role = 'manager'; manager.canGrantManager = false
  manager.members[0].role = manager.members[0].directRole = manager.members[0].sources[0].role = 'manager'
  reads[2].pending.resolve(manager); await flush()
  assert.match(f.text(), /Your role: Manager/)
  assert.equal(f.nodes().find(node => node.props?.id === 'new-workspace'), workspaceInput)
  assert.equal(workspaceInput.value, 'Unsaved workspace name')
  f.boot.workspaces[0].role = 'viewer'; f.boot.capabilities.canManage = false; f.boot.capabilities.canManageMembers = false; await nextTick()
  assert.equal(reads.length, 4)
  const viewer = snapshot(); viewer.role = 'viewer'; viewer.canManageGrants = viewer.canGrantManager = false
  viewer.members[0].role = viewer.members[0].directRole = viewer.members[0].sources[0].role = 'viewer'
  reads[3].pending.resolve(viewer); await flush()
  assert.match(f.text(), /Your role: Viewer/)
  assert.doesNotMatch(f.text(), /Add or change access/)
  f.boot.user.id = 'another-example-user'; await nextTick()
  assert.equal(reads.length, 5)
  assert.equal(workspaceInput.value, '', 'an account change clears the previous identity\'s unsaved creation name')
  assert.doesNotMatch(f.text(), /Your role: Viewer/)
  assert.match(f.text(), /Reading current workspace permissions/)
})

test('sharing a workspace shows the correct role before granting or modifying a person', async t => {
  const access = snapshot()
  access.members.push({ userId: 'existing', displayName: 'Current manager', enabled: true,
    role: 'manager', directRole: 'manager', sources: [] })
  access.members.push({ userId: 'inherited', displayName: 'Group colleague', enabled: true,
    role: 'editor', directRole: null, sources: [{ kind: 'group', id: 'group', displayName: 'Example group', role: 'editor' }] })
  const writes = []
  const f = mount(t, async (path, options = {}) => {
    if (options.method) writes.push(path)
    return path === '/access' ? access : { items: [
      { kind: 'user', id: 'existing', displayName: 'Current manager' },
      { kind: 'user', id: 'inherited', displayName: 'Group colleague' },
      { kind: 'user', id: 'new', displayName: 'New colleague' },
    ], hasMore: false }
  })
  await flush()
  const input = f.nodes().find(node => node.tag === 'input' && node.props.placeholder === 'Search by name')
  for (const [name, description] of [['Current manager', /Current individual role · Manager/], ['Group colleague', /already inherits Editor/], ['New colleague', /Read records that are visible to them/]]) {
    input.value = name
    input.listeners.input({ target: input })
    await nextTick()
    input.props.onKeydown({ key: 'Enter', preventDefault() {} })
    await flush()
    const results = f.nodes().find(node => node.props?.class === 'team-access__results')
    assert.match(f.textOf(results), /Individual role · Manager/)
    assert.match(f.textOf(results), /Inherited role · Editor/)
    const result = f.nodes().find(node => node.tag === 'button' && f.textOf(node).includes(name))
    result.props.onClick()
    await nextTick()
    const selection = f.nodes().find(node => node.tag === 'form')
    assert.match(f.textOf(selection), description)
    assert.deepEqual(writes, [])
  }
})
