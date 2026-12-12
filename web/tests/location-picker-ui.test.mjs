import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, h, markRaw, nextTick, reactive } from 'vue'

const url = new URL('../components/forms/LocationPicker.vue', import.meta.url)
const descriptor = parse(await readFile(url, 'utf8'), { filename: url.pathname }).descriptor
const compiled = compileScript(descriptor, { id: 'location-picker-ui', inlineTemplate: true, templateOptions: { compilerOptions: { hoistStatic: false } } }).content
  .replace(/^import ['"].*\.css['"];?$/gm, '')
  .replace(/^import L from .+$/m, 'const L = { map: (...args) => globalThis.locationFixture.createMap(...args), circleMarker: (...args) => globalThis.locationFixture.createMarker(...args), control: { attribution: () => ({ addAttribution() { return this }, addTo() { return this } }) } };')
  .replace(/^import \{ offlineGeography \} from .+$/m, 'const offlineGeography = () => () => { globalThis.locationFixture.backgroundRemoved = true };')
  .replace(/^import NcButton from .+$/m, 'const NcButton = { inheritAttrs: false, setup(props, { attrs, slots }) { return () => _h("button", attrs, slots.default?.()) } };')
  .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)
const { default: Picker } = await import(`data:text/javascript;base64,${Buffer.from(`import { h as _h } from ${JSON.stringify(import.meta.resolve('vue'))};\n${compiled}`).toString('base64')}`)

/** Run the real picker lifecycle against controllable Leaflet and resize boundaries. */
function mount(t, value) {
  const previous = { fixture: globalThis.locationFixture, observer: globalThis.ResizeObserver }
  const fixture = { maps: [], markers: [], updates: [] }
  fixture.createMap = () => {
    const map = { events: {}, center: { lat: 0, lng: 0 }, zoom: 2, invalidations: 0, removed: false,
      setView(latlng, zoom) { this.center = Array.isArray(latlng) ? { lat: latlng[0], lng: latlng[1] } : latlng; this.zoom = zoom; this.events.moveend?.(); return this },
      getCenter() { return this.center }, getZoom() { return this.zoom }, on(name, listener) { this.events[name] = listener },
      invalidateSize() { this.invalidations++ }, remove() { this.removed = true } }
    fixture.maps.push(map); return map
  }
  fixture.createMarker = latlng => {
    const marker = { latlng: { lat: latlng[0], lng: latlng[1] }, removed: false,
      addTo() { return this }, getLatLng() { return this.latlng }, remove() { this.removed = true } }
    fixture.markers.push(marker); return marker
  }
  globalThis.locationFixture = fixture
  globalThis.ResizeObserver = class { constructor(callback) { fixture.resize = (width, height) => callback([{ contentRect: { width, height } }]) } observe() {} disconnect() { fixture.disconnected = true } }
  const renderer = createRenderer({
    createElement: tag => markRaw({ tag, props: {}, children: [] }), createText: text => ({ text, children: [] }), createComment: text => ({ comment: text, children: [] }),
    insert(node, parent, anchor) { node.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; parent.children.splice(index < 0 ? parent.children.length : index, 0, node) },
    remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1) },
    setText(node, text) { node.text = text }, setElementText(node, text) { node.text = text; node.children = [] },
    parentNode: node => node.parent, nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    patchProp(node, key, _previous, next) { node.props[key] = next },
  })
  const props = reactive({ modelValue: value, disabled: false, 'onUpdate:modelValue': data => { fixture.updates.push(data); props.modelValue = data } })
  const root = { children: [] }; const app = renderer.createApp({ setup: () => () => h(Picker, props) }); app.mount(root)
  const nodes = () => { const result = []; const visit = node => { result.push(node); node.children.forEach(visit) }; visit(root); return result }
  const text = node => [node.text || '', ...node.children.map(text)].join(' ').trim()
  let unmounted = false
  const unmount = () => { if (!unmounted) { app.unmount(); unmounted = true } }
  t.after(() => { unmount(); globalThis.locationFixture = previous.fixture; globalThis.ResizeObserver = previous.observer })
  return { fixture, props, unmount, button: label => nodes().find(node => node.tag === 'button' && text(node) === label) }
}

test('closed picker has no zero-size map and first opening centres its saved location', async t => {
  const f = mount(t, { latitude: 55, longitude: 12, precision: 'city' })
  assert.equal(f.fixture.maps.length, 0)
  f.fixture.resize(0, 0); f.fixture.resize(0, 300)
  assert.equal(f.fixture.maps.length, 0)
  f.fixture.resize(400, 300)
  const map = f.fixture.maps[0]
  assert.deepEqual(map.center, { lat: 55, lng: 12 })
  assert.equal(map.zoom, 7)
  f.fixture.resize(0, 0)
  assert.equal(map.invalidations, 0, 'hiding the picker does not pan a zero-size map')
  f.fixture.resize(420, 300)
  assert.equal(map.invalidations, 1)
  f.unmount()
  assert.equal(f.fixture.disconnected, true)
  assert.equal(f.fixture.backgroundRemoved, true)
  assert.equal(map.removed, true)
})

test('keyboard-centre selection and click selection use visible-world coordinates while retaining metadata', async t => {
  const f = mount(t, { latitude: null, longitude: null, precision: 'unknown', country: 'Example', relatedIds: ['example-id'] })
  f.fixture.resize(400, 300)
  const map = f.fixture.maps[0]
  map.setView([10, 185], 4)
  f.button('Use map centre').props.onClick(); await nextTick()
  assert.deepEqual(f.props.modelValue, { latitude: 10, longitude: -175, precision: 'unknown', country: 'Example', relatedIds: ['example-id'] })
  assert.deepEqual(f.fixture.markers.at(-1).latlng, { lat: 10, lng: 185 }, 'stored canonical coordinate is shown in the current world')
  f.props.modelValue = { ...f.props.modelValue, latitude: 59, longitude: 18 }; await nextTick()
  f.button('Centre on selection').props.onClick()
  assert.deepEqual(map.center, { lat: 59, lng: 18 })
  map.events.click({ latlng: { lat: 55.12345678, lng: 12.98765432 } }); await nextTick()
  assert.equal(f.props.modelValue.latitude, 55.123457)
  assert.equal(f.props.modelValue.longitude, 12.987654)
  const updates = f.fixture.updates.length
  f.props.disabled = true; await nextTick()
  assert.equal(f.button('Use map centre').props.disabled, true)
  map.events.click({ latlng: { lat: 0, lng: 0 } })
  assert.equal(f.fixture.updates.length, updates)
})
