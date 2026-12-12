import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, h, markRaw, nextTick, reactive } from 'vue'

/** Compile real Vue templates; only the external chart engine and UI primitives are replaced. */
async function component(path, replacements = {}) {
  const url = new URL(path, import.meta.url)
  const descriptor = parse(await readFile(url, 'utf8'), { filename: url.pathname }).descriptor
  const content = compileScript(descriptor, { id: path, inlineTemplate: true, templateOptions: { compilerOptions: { hoistStatic: false } } }).content
    .replace(/^import ['"].*\.css['"];?$/gm, '')
    .replace(/^import (\w+) from .+$/gm, (_, name) => replacements[name] ? `import ${name} from ${JSON.stringify(replacements[name])};`
      : name === 'ReadonlyGantt' ? 'const ReadonlyGantt = class { constructor(container, tasks) { globalThis.portfolioUiFixture.chartTasks = tasks; this.gantt_start = new Date("2027-01-01"); } set_scroll_position() {} };'
        : `const ${name} = _fixtureComponent(${JSON.stringify(name)});`)
    .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : module.startsWith('data:') ? module : import.meta.resolve(module))}`)
  const primitives = `import { h as _h } from ${JSON.stringify(import.meta.resolve('vue'))};
    const _fixtureComponent = name => ({ name, inheritAttrs: false, setup(props, { attrs, slots }) {
      return () => _h(name === 'NcButton' ? 'button' : 'div', { 'data-component': name, ...attrs }, slots.default?.());
    } });`
  return `data:text/javascript;base64,${Buffer.from(primitives + content).toString('base64')}`
}
const stagesUrl = await component('../components/products/RoadmapStages.vue')
const roadmapUrl = await component('../components/products/ProductRoadmap.vue', { RoadmapStages: stagesUrl })
const { default: Products } = await import(await component('../components/products/ProductsView.vue', { ProductRoadmap: roadmapUrl }))
const { default: FullPage } = await import(await component('../components/records/FullRecordPage.vue'))
const { default: FullSection } = await import(await component('../components/records/FullRecordSection.vue'))
const { default: FundingGantt } = await import(await component('../components/funding/FundingGantt.vue'))
const flush = async () => { await nextTick(); await nextTick(); await nextTick() }

/** Exercise Vue bindings, branches and events without claiming browser layout acceptance. */
function mount(t, target, values, slots = {}) {
  const prior = { document: globalThis.document, fixture: globalThis.portfolioUiFixture,
    frame: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame }
  const fixture = { chartTasks: [], focused: null, scrolled: null }
  globalThis.portfolioUiFixture = fixture
  globalThis.document = { activeElement: null }
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {}
  const walk = root => { const result = []; const visit = node => { result.push(node); node.children.forEach(visit) }; visit(root); return result }
  const renderer = createRenderer({
    createElement(tag) {
      return markRaw({ tag, tagName: tag.toUpperCase(), props: {}, children: [], style: {}, listeners: {}, value: '',
        get parentElement() { return this.parent }, get options() { return this.children.filter(node => node.tag === 'option') },
        get selectedIndex() { return this.options.findIndex(option => option.selected) }, set selectedIndex(index) { this.options.forEach((option, position) => { option.selected = position === index }) },
        addEventListener(name, listener) { this.listeners[name] = listener }, removeEventListener(name) { delete this.listeners[name] },
        setAttribute(name, value) { this.props[name] = value }, removeAttribute(name) { delete this.props[name] },
        replaceChildren() { this.children = [] },
        querySelector(selector) { const id = /^\[data-record-section="([a-z]+)"\]$/.exec(selector)?.[1]; return id ? walk(this).find(node => node.props?.['data-record-section'] === id) || null : null },
        focus() { fixture.focused = this; globalThis.document.activeElement = this }, scrollIntoView() { fixture.scrolled = this },
      })
    },
    createText: text => ({ text, children: [] }), createComment: text => ({ comment: text, children: [] }),
    insert(node, parent, anchor) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; parent.children.splice(index < 0 ? parent.children.length : index, 0, node) },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text; node.children = [] },
    parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    patchProp(node, key, _previous, value) { node.props[key] = value; if (['value', 'multiple', 'type'].includes(key)) node[key] = value },
  })
  const props = reactive(values); const root = { children: [], scrollTop: 830 }
  if (target === FullPage) props['onUpdate:active'] = id => { props.active = id }
  const app = renderer.createApp({ setup: () => () => h(target, props, slots) }); app.mount(root)
  t.after(() => { app.unmount(); globalThis.document = prior.document; globalThis.portfolioUiFixture = prior.fixture; globalThis.requestAnimationFrame = prior.frame; globalThis.cancelAnimationFrame = prior.cancel })
  const text = node => [node.text || '', ...node.children.map(text)].join(' ').replace(/\s+/g, ' ').trim()
  const nodes = () => walk(root)
  const button = label => nodes().find(node => node.tag === 'button' && text(node) === label)
  const select = (label, value) => {
    const control = nodes().find(node => node.tag === 'select' && node.props['aria-label'] === label)
    assert.ok(control, `Control ${label} exists`)
    for (const option of control.options) option.selected = option.props.value === value
    control.listeners.change({ target: control })
  }
  return { props, root, nodes, text: () => text(root), textOf: text, button, select, fixture }
}
const product = (id, stage, type = 'product') => ({ id, kind: 'initiative', name: id, status: 'active', data: { initiativeType: type, stage, dueAt: '2027-02-01' } })

test('roadmap cards and main stage filter share one value and retain other stage counts', async t => {
  const records = [product('Planned product', 'planned'), product('Current product', 'in-progress'), product('Idea', 'idea', 'idea')]
  const f = mount(t, Products, { records, allRecords: records, canEdit: true })
  f.button('Roadmap').props.onClick(); await flush()
  f.button('Planned 1').props.onClick(); await flush()
  assert.match(f.text(), /1 of 3 items · Planned/)
  assert.ok(f.button('In Progress 1'), 'other stages remain available after selecting a stage')
  assert.deepEqual(f.fixture.chartTasks.map(task => task.source.recordId), ['Planned product'])
  f.button('More filters · active').props.onClick(); await flush()
  const filter = f.nodes().find(node => node.tag === 'select' && node.props['aria-label'] === 'Product stage')
  assert.equal(filter.options.find(option => option.selected)?.props.value, 'planned')
  f.select('Product stage', 'in-progress'); await flush()
  assert.equal(f.button('In Progress 1').props['aria-pressed'], true)
  assert.deepEqual(f.fixture.chartTasks.map(task => task.source.recordId), ['Current product'])
  f.select('Product stage', 'parked'); await flush()
  assert.ok(f.button('Planned 1'), 'an empty chosen stage keeps recovery controls and all stage counts')
  assert.match(f.text(), /No products or ideas in this stage/)
  f.button('Show all stages').props.onClick(); await flush()
  assert.match(f.text(), /3 of 3 items/)
  assert.equal(f.fixture.chartTasks.length, 3)
})

test('roadmap type filters and stage updates never widen the selected portfolio type', async t => {
  const records = [product('Planned product', 'planned'), product('Planned idea', 'planned', 'idea'), product('Current idea', 'in-progress', 'idea')]
  const f = mount(t, Products, { records, allRecords: records })
  f.select('Product type', 'idea'); await flush()
  f.button('Roadmap').props.onClick(); await flush()
  assert.ok(f.button('Planned 1'))
  f.button('Planned 1').props.onClick(); await flush()
  assert.deepEqual(f.fixture.chartTasks.map(task => task.source.recordId), ['Planned idea'])
  f.button('Show all stages').props.onClick(); await flush()
  assert.deepEqual(new Set(f.fixture.chartTasks.map(task => task.source.recordId)), new Set(['Planned idea', 'Current idea']))
})

test('full-page section links and an external Connections action scroll and focus the real section', async t => {
  const revealed = []
  const f = mount(t, FullPage, { name: 'Example call', active: 'overview', onRevealSection: id => revealed.push(id) }, { default: () => ['overview', 'schedule', 'documents', 'work', 'emails', 'links'].map(id => h(FullSection, { id, name: id }, () => 'Section content')) })
  assert.equal(f.root.scrollTop, 0, 'a newly opened full page starts with its heading')
  assert.deepEqual(revealed, [], 'opening a full page does not expand its lazy document panel')
  f.button('Documents').props.onClick(); await flush()
  assert.equal(f.fixture.scrolled.props['data-record-section'], 'documents')
  assert.deepEqual(revealed, ['documents'], 'the Documents action asks the existing panel to reveal before scrolling')
  f.button('Documents').props.onClick(); await flush()
  assert.deepEqual(revealed, ['documents', 'documents'], 'choosing the same section can reopen a disclosure the user collapsed')
  f.button('Schedule').props.onClick(); await flush()
  assert.equal(f.fixture.scrolled.props['data-record-section'], 'schedule')
  f.button('Emails').props.onClick(); await flush()
  assert.equal(f.fixture.scrolled.props['data-record-section'], 'emails')
  assert.equal(f.fixture.focused, f.fixture.scrolled)
  f.props.active = 'links'; await flush()
  assert.equal(f.fixture.scrolled.props['data-record-section'], 'links', 'Calendar connections action no longer selects an unused sidebar tab')
  assert.equal(f.fixture.focused.props.tabindex, '-1')
})

test('retained primary and full-page Gantt charts have independent planning disclosure identities', async t => {
  const pair = { setup: () => () => h('div', [h(FundingGantt, { records: [] }), h(FundingGantt, { records: [] })]) }
  const f = mount(t, pair, {})
  const controls = f.nodes().filter(node => node.tag === 'button' && node.props['aria-controls'])
  assert.equal(controls.length, 2)
  const ids = controls.map(node => node.props['aria-controls'])
  assert.equal(new Set(ids).size, 2)
  controls[0].props.onClick(); controls[1].props.onClick(); await flush()
  for (const id of ids) assert.equal(f.nodes().filter(node => node.props?.id === id).length, 1)
})
