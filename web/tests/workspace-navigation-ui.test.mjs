import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { computed, createRenderer, markRaw, nextTick, ref } from 'vue'

const url = new URL('../App.vue', import.meta.url)
const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
const compiled = compileScript(descriptor, { id: 'workspace-navigation-ui', inlineTemplate: true,
  templateOptions: { compilerOptions: { hoistStatic: false } } })
const source = compiled.content
  .replace(/^import \{ emit as emitNextcloud \} from .+$/m, 'const emitNextcloud = () => {};')
  .replace(/^import \{ useIsMobile \} from .+$/m, 'const useIsMobile = () => ({ value: false });')
  .replace(/^import \{ isWorkspaceAbort, useWorkspace \} from .+$/m, 'const isWorkspaceAbort = () => false; const useWorkspace = () => globalThis.navigationFixture.workspace;')
  .replace(/^import \{ downloadExport, runtime \} from .+$/m, 'const downloadExport = async () => {}; const runtime = () => ({ mode: "review" });')
  .replace(/^import \{ syncPending, stopIntegrationSync, subscribeIntegrationUpdates \} from .+$/m, 'const syncPending = async () => ({}); const stopIntegrationSync = () => {}; const subscribeIntegrationUpdates = () => () => {};')
  .replace(/^import (\w+) from .+$/gm, (_, name) => `const ${name} = _fixtureComponent(${JSON.stringify(name)});`)
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)

// Keep App's real render tree, events and lifecycle; replace only external visual children.
const stubs = `
import { h as _h, reactive as _reactive, onBeforeUnmount as _beforeUnmount } from ${JSON.stringify(import.meta.resolve('vue'))};
const _fixtureComponent = name => ({ name, inheritAttrs: false, setup(props, { attrs, slots, emit }) {
  const fixture = globalThis.navigationFixture;
  const state = { attrs, emit, local: _reactive({ tab: 'overview', year: '', category: '' }), unmounted: false };
  fixture.views.set(name, state);
  _beforeUnmount(() => { state.unmounted = true; });
  const container = ['NcContent', 'NcAppContent', 'NcAppNavigation', 'NcActions'].includes(name);
  return () => _h(name === 'NcButton' ? 'button' : 'section', { 'data-component': name, ...attrs },
    container ? Object.values(slots).flatMap(slot => slot()) : slots.default?.());
} });
`
const { default: App } = await import(`data:text/javascript;base64,${Buffer.from(stubs + source).toString('base64')}`)
const record = (id, kind, data = {}, extra = {}) => ({ id, kind, name: id, status: 'active', priority: 'normal', roles: [], tags: [], data, ...extra })

/** Mount the application shell with permission-filtered fixtures and a minimal DOM renderer. */
function mount(t, hash, rows = []) {
  const previous = { window: globalThis.window, document: globalThis.document, fixture: globalThis.navigationFixture }
  globalThis.window = { location: { hash, pathname: '/apps/vansor_relations/', search: '' },
    history: { replaceState(_state, _title, url) { globalThis.window.location.hash = url.slice(url.indexOf('#')) } }, addEventListener() {}, removeEventListener() {} }
  globalThis.document = { visibilityState: 'hidden', body: { style: {} }, addEventListener() {}, removeEventListener() {} }
  const records = ref(rows)
  const boot = ref({ workspace: { id: 'workspace-a', name: 'Example workspace' }, user: { id: 'owner' }, members: [], settings: {}, capabilities: { canExport: true } })
  const noop = () => {}
  const workspace = { boot, records, loading: ref(false), error: ref(''), busy: ref(false), notices: ref([]), capped: ref(false), canEdit: ref(true), canManage: ref(true),
    byId: computed(() => new Map(records.value.map(record => [record.id, record]))), load: noop, loadRecords: noop, applyServerRecord: noop,
    refreshAccess: async () => boot.value, stopRequests: noop, save: async record => record, archive: noop, remove: noop, toggleTask: noop, notify: noop,
    newRecord: kind => record('new', kind) }
  const fixture = { workspace, views: new Map() }
  globalThis.navigationFixture = fixture
  const renderer = createRenderer({
    createElement: tag => markRaw({ tag, props: {}, children: [], style: {}, scrollTop: 0 }),
    createText: text => ({ text, children: [] }), createComment: comment => ({ comment, children: [] }),
    insert(node, parent, anchor) {
      if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1)
      node.parent = parent
      const position = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(position < 0 ? parent.children.length : position, 0, node)
    },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text; node.children = [] },
    parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    patchProp(node, key, _previous, value) { node.props[key] = value },
  })
  const root = { children: [] }
  const app = renderer.createApp(App); app.mount(root)
  t.after(() => { app.unmount(); globalThis.window = previous.window; globalThis.document = previous.document; globalThis.navigationFixture = previous.fixture })
  const nodes = () => { const all = []; const visit = node => { all.push(node); node.children.forEach(visit) }; visit(root); return all }
  return { ...fixture, nodes }
}

test('opening a full record retains primary view state and scroll; switching workspace recreates it', async t => {
  const f = mount(t, '#products', [record('product', 'initiative', { initiativeType: 'product' })])
  const products = f.views.get('ProductsView')
  Object.assign(products.local, { tab: 'roadmap', year: '2031', category: 'idea' })
  const primary = f.nodes().find(node => node.props?.class === 'primary-view')
  primary.scrollTop = 470
  products.emit('open-page', 'product'); await nextTick()
  assert.equal(primary.style.display, 'none')
  assert.equal(products.unmounted, false)
  f.views.get('DetailDrawer').emit('close'); await nextTick()
  assert.equal(f.views.get('ProductsView'), products)
  assert.deepEqual({ ...products.local }, { tab: 'roadmap', year: '2031', category: 'idea' })
  assert.equal(primary.scrollTop, 470)
  assert.notEqual(primary.style.display, 'none')
  f.workspace.boot.value = { ...f.workspace.boot.value, workspace: { id: 'workspace-b', name: 'Another workspace' } }; await nextTick()
  assert.equal(products.unmounted, true)
  assert.notEqual(f.views.get('ProductsView'), products)
})

test('funding selections open full pages while funding and product map markers retain drawers', async t => {
  const f = mount(t, '#funding-opportunities', [record('call', 'funding'), record('product', 'initiative', { initiativeType: 'product' })])
  const funding = f.views.get('FundingWorkspace')
  funding.emit('select', 'call'); await nextTick()
  assert.equal(funding.unmounted, false)
  assert.match(globalThis.window.location.hash, /\/call\/page$/)
  f.views.get('DetailDrawer').emit('close'); await nextTick()
  funding.emit('navigate', 'map'); await nextTick()
  f.views.get('MapView').emit('select', 'call'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#map/call')
  assert.notEqual(f.nodes().find(node => node.props?.class === 'primary-view').style.display, 'none')
  f.views.get('MapView').emit('select', 'product'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#map/product')
  assert.deepEqual(f.views.get('MapView').attrs['product-records'].map(record => record.id), ['product'])
})

test('overview record links use full pages for funding and products and retain drawers for tasks', async t => {
  const f = mount(t, '#overview', [record('call', 'funding'), record('product', 'initiative', { initiativeType: 'product' }), record('task', 'task')])
  const overview = f.views.get('OverviewView')
  overview.emit('select', 'call'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#overview/call/page')
  f.views.get('DetailDrawer').emit('close'); await nextTick()
  overview.emit('select', 'product'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#overview/product/page')
  f.views.get('DetailDrawer').emit('close'); await nextTick()
  overview.emit('select', 'task'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#overview/task')
  assert.equal(overview.unmounted, false)
})

test('saving new funding opens its full page and returning to the same section clears the selection', async t => {
  const f = mount(t, '#funding-opportunities')
  const funding = f.views.get('FundingWorkspace')
  funding.emit('create', 'funding'); await nextTick()
  const saved = record('new-call', 'funding')
  f.workspace.records.value.push(saved)
  f.views.get('RecordForm').emit('saved', saved); await nextTick()
  assert.equal(globalThis.window.location.hash, '#funding-opportunities/new-call/page')
  assert.equal(funding.unmounted, false)
  funding.emit('navigate', 'funding-opportunities'); await nextTick()
  assert.equal(globalThis.window.location.hash, '#funding-opportunities')
  assert.ok(!f.nodes().some(node => node.props?.['data-component'] === 'DetailDrawer'))
})

test('saving an edited Map full page preserves its expansion and the map filters', async t => {
  const call = record('call', 'funding')
  const f = mount(t, '#map/call/page', [call])
  const map = f.views.get('MapView')
  map.emit('filter', { ...map.attrs.filters, deadlineMode: 'year', deadlineYear: '2031' }); await nextTick()
  f.views.get('DetailDrawer').emit('edit', call, 'dates'); await nextTick()
  f.views.get('RecordForm').emit('saved', { ...call, name: 'Updated call' }); await nextTick()
  assert.equal(globalThis.window.location.hash, '#map/call/page')
  assert.equal(map.unmounted, false)
  assert.equal(map.attrs.filters.deadlineYear, '2031')
})

test('saving a product assessment keeps the originating Map sidebar and map state', async t => {
  const product = record('product', 'initiative', { initiativeType: 'product' })
  const f = mount(t, '#map/product', [product])
  const map = f.views.get('MapView')
  map.emit('filter', { ...map.attrs.filters, mapLayers: ['products'], productStage: 'planned' }); await nextTick()
  f.views.get('DetailDrawer').emit('assess', product); await nextTick()
  f.views.get('PriorityWizard').emit('saved', product); await nextTick()
  assert.equal(globalThis.window.location.hash, '#map/product')
  assert.equal(f.views.get('MapView'), map)
  assert.equal(map.unmounted, false)
  assert.equal(map.attrs.filters.productStage, 'planned')
  assert.deepEqual(map.attrs.filters.mapLayers, ['products'])
})

test('saving a funding assessment returns to the funding page without replacing it with its internal assessment', async t => {
  const call = record('call', 'funding')
  const f = mount(t, '#funding-opportunities/call/page', [call])
  f.views.get('DetailDrawer').emit('assess', call); await nextTick()
  const assessment = record('assessment', 'initiative', { initiativeType: 'funding', relatedIds: ['call'] })
  f.workspace.records.value.push(assessment)
  f.views.get('PriorityWizard').emit('saved', assessment); await nextTick()
  assert.equal(globalThis.window.location.hash, '#funding-opportunities/call/page')
  assert.equal(f.views.get('DetailDrawer').attrs.record.id, 'call')
})

test('chart drilldowns preserve search, owner, role and an existing quality constraint', async t => {
  const rows = [record('Acme', 'organization', {}, { ownerId: 'owner', roles: ['Customer', 'Partner'] }),
    record('Acme other owner', 'organization', {}, { ownerId: 'other', roles: ['Customer', 'Partner'] }),
    record('Acme partner', 'organization', {}, { ownerId: 'owner', roles: ['Partner'] }),
    record('Different name', 'organization', {}, { ownerId: 'owner', roles: ['Customer', 'Partner'] }),
    record('Acme unlocated', 'organization', {}, { ownerId: 'owner', roles: ['Customer', 'Partner'] }),
    record('location', 'site', { organizationId: 'Acme', latitude: 0, longitude: 0 })]
  const f = mount(t, '#address-book', rows)
  const directory = f.views.get('DirectoryView')
  directory.emit('filter', { ...directory.attrs.filters, ownerId: 'owner', role: 'Customer', quality: 'no-followup' })
  f.views.get('NcTextField').emit('update:modelValue', 'Acme'); await nextTick()
  // Overview is reached using the same click event bound to its button, identified by its slot text.
  const text = node => [node.text || '', ...node.children.map(text)].join(' ')
  const button = f.nodes().find(node => node.tag === 'button' && text(node).trim() === 'Overview')
  assert.ok(button)
  button.props.onClick(); await nextTick()
  const chart = f.views.get('StakeholderOverview')
  assert.deepEqual(chart.attrs.entities.map(record => record.id), ['Acme', 'Acme unlocated'])
  chart.emit('directory', { quality: 'located' }, 'With coordinates'); await nextTick()
  const narrowed = f.views.get('DirectoryView')
  assert.equal(narrowed.attrs.filters.ownerId, 'owner')
  assert.equal(narrowed.attrs.filters.role, 'Customer')
  assert.equal(narrowed.attrs.filters.quality, 'no-followup')
  assert.equal(f.views.get('NcTextField').attrs.modelValue, 'Acme')
  assert.deepEqual(narrowed.attrs.entities.map(record => record.id), ['Acme'])
  assert.deepEqual(narrowed.attrs.filters.chartSelection, { criteria: { quality: 'located' }, label: 'With coordinates' })
  const saveView = f.nodes().find(node => node.props?.['data-component'] === 'NcActionButton' && text(node).trim() === 'Save current view')
  saveView.props.onClick(); await nextTick()
  const savedFilters = f.views.get('RecordForm').attrs.record.data.filters
  assert.equal(savedFilters.search, 'Acme')
  assert.equal(savedFilters.quality, 'no-followup')
  assert.deepEqual(savedFilters.chartSelection, narrowed.attrs.filters.chartSelection)
  f.views.get('RecordForm').emit('close'); await nextTick()
  const clear = f.nodes().find(node => node.tag === 'button' && text(node).trim() === 'Clear chart selection')
  clear.props.onClick(); await nextTick()
  assert.deepEqual(narrowed.attrs.entities.map(record => record.id), ['Acme', 'Acme unlocated'])
})
