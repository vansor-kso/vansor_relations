import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick, reactive } from 'vue'
import { defaultProductPriorityRubric } from '../../shared/product-priority-rubric.js'
import { productsAtStage, productStageGroups, productVisuals } from '../lib/products/visuals.js'
import { productRoadmap } from '../lib/products/roadmap.js'

const product = (id, data = {}) => ({ id, kind: 'initiative', name: id, status: 'active', data: { initiativeType: 'product', ...data } })

test('product diagrams retain unknowns and valid zero estimates without changing saved evidence', () => {
  const record = product('Example product', { trl: null, targetTrl: 7, valueAmount: 0, currency: 'EUR', revenueProbability: 0, valueScore: 0 })
  const before = structuredClone(record)
  const result = productVisuals(record, [], defaultProductPriorityRubric())
  assert.equal(result.currentTrl, null)
  assert.equal(result.targetTrl, 7)
  assert.equal(result.commercial.amount, 0)
  assert.equal(result.commercial.probability, 0)
  assert.equal(result.priority.score, null)
  assert.equal(result.priority.contributions[0].rating, 0)
  assert.equal(result.priority.contributions[1].rating, null)
  assert.deepEqual(record, before)
})

test('connection diagrams use explicit accessible links, not shared tags or another product’s partners', () => {
  const record = product('Example product', { relatedIds: ['fund', 'partner', 'not-readable'] })
  const records = [record, { id: 'fund', kind: 'funding', name: 'Example call', data: {} },
    { id: 'partner', kind: 'organization', name: 'Example partner', data: {} },
    { id: 'unrelated', kind: 'organization', name: 'Same tag', tags: ['maritime'], data: {} },
    product('Other product', { relatedIds: ['partner'] }),
    product('Related idea', { initiativeType: 'idea', relatedIds: [record.id] }),
    product('Funding assessment', { initiativeType: 'funding', relatedIds: [record.id] }),
    { id: 'task', kind: 'task', name: 'Example delivery', data: { relatedId: record.id } },
    { id: 'old', kind: 'document', name: 'Archived note', status: 'archived', data: { relatedIds: [record.id] } }]
  const groups = productVisuals(record, records).groups
  assert.deepEqual(groups.map(group => [group.id, group.records.map(item => item.id)]), [
    ['funding', ['fund']], ['stakeholders', ['partner']], ['delivery', ['task']], ['products', ['Related idea']],
  ])
})

test('stage selection keeps roadmap cards and dates in the same filtered portfolio', () => {
  const records = [product('Planned', { stage: 'planned', startAt: '2027-01-01', endAt: '2027-02-01' }),
    product('Building', { stage: 'in-progress', dueAt: '2027-03-01' }), product('Not rated'),
    product('Fund assessment', { initiativeType: 'funding', stage: 'planned' }),
    { ...product('Archived', { stage: 'planned' }), status: 'archived' }]
  assert.deepEqual(productStageGroups(records).find(stage => stage.id === 'planned').records.map(record => record.id), ['Planned'])
  assert.deepEqual(productsAtStage(records, 'evaluating').map(record => record.id), ['Not rated'])
  const selected = productsAtStage(records, 'planned')
  assert.deepEqual(productRoadmap(selected).items.map(item => item.recordId), ['Planned'])
  assert.equal(productsAtStage(records).length, 3)
})

/** Execute real editor setup and Vue reactivity, replacing only visual child components. */
async function loadEditor(relative) {
  const url = new URL(relative, import.meta.url)
  const { descriptor } = parse(await readFile(url, 'utf8'), { filename: url.pathname })
  const compiled = compileScript(descriptor, { id: relative })
  const source = compiled.content.replace(/^import (\w+) from .+$/gm, (_, name) => `const ${name} = { render: () => null };`)
    .replace(/from (['"])([^'"]+)\1/g, (_, quote, module) => `from ${JSON.stringify(module.startsWith('.') ? new URL(module, url).href : import.meta.resolve(module))}`)
  const { default: component } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
  component.render = () => null
  return component
}
const RecordForm = await loadEditor('../components/RecordForm.vue')
const FundingDeadlinesEditor = await loadEditor('../components/forms/FundingDeadlinesEditor.vue')

function mount(t, component, props) {
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null })
  const app = renderer.createApp(component, props)
  app.mount({})
  t.after(() => app.unmount())
  return app._instance.setupState
}

test('date actions open one consistent editor section while task dates remain available in Essentials', t => {
  const record = { id: 'call', kind: 'funding', name: 'Example call', data: { deadlines: [{ id: 'round', name: 'Round', dateStatus: 'confirmed', dueAt: '2027-03-01' }], startAt: '2027-01-01' } }
  const state = mount(t, RecordForm, { record, initialSection: 'dates', records: [], members: [], settings: {} })
  assert.equal(state.section, 'dates')
  assert.ok(state.dateFields.some(field => field.key === 'startAt'))
  assert.ok(!state.mainFields.some(field => field.key === 'startAt' || field.key === 'deadlineAt'))
  assert.equal(state.problemSection({ field: 'deadlines', section: 'essentials' }), 'dates')
  assert.equal(state.problemSection({ field: 'startAt', section: 'details' }), 'dates')
  assert.deepEqual(state.draft.data.deadlines, record.data.deadlines)
  const task = mount(t, RecordForm, { record: { id: 'task', kind: 'task', name: 'Task', data: {} }, initialSection: 'dates', records: [], members: [], settings: {} })
  assert.equal(task.section, 'essentials')
  assert.ok(task.mainFields.some(field => field.key === 'dueAt'))
})

test('phase editing preserves identity and unrelated data; removing certainty clears an invalid cutoff', async t => {
  const modelValue = [{ id: 'stable-phase', name: 'Submission', dateStatus: 'confirmed', dueAt: '2027-01-22', time: '17:00', timezone: 'Europe/Copenhagen', condition: 'After eligibility review', done: false }]
  const changes = []
  const props = reactive({ modelValue, disabled: false, 'onUpdate:modelValue': value => changes.push(value) })
  const state = mount(t, FundingDeadlinesEditor, props)
  state.update(0, 'dueAt', '2027-01-23')
  assert.equal(changes[0][0].id, 'stable-phase')
  assert.equal(changes[0][0].time, '17:00')
  assert.equal(changes[0][0].condition, 'After eligibility review')
  assert.equal(modelValue[0].dueAt, '2027-01-22')
  state.update(0, 'dateStatus', 'unknown')
  assert.equal(changes[1][0].dueAt, null)
  assert.equal(changes[1][0].time, '')
  assert.equal(changes[1][0].timezone, '')
  assert.equal(changes[1][0].done, false)
  state.toggleAll(); await nextTick()
  assert.equal(state.allExpanded, true)
  assert.equal(changes.length, 2, 'opening a phase never writes a date')
})
