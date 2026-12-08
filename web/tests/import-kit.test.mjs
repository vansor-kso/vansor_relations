import assert from 'node:assert/strict'
import test from 'node:test'
import { parseTable, writeCsv } from '../lib/import/csv.js'
import { IMPORT_KINDS, csvSourceRows, suggestMapping, parseCsvRecords } from '../lib/import/records.js'
import { buildImportPlan } from '../lib/import/plan.js'
import { importTemplate, connectedExample } from '../lib/import/templates.js'
import { importContract, fieldDictionaryCsv, agentInstructions } from '../lib/import/contract.js'
import { validateRecord } from '../../review/validation.js'

const context = { user: { id: 'import-test' }, members: [{ userId: 'import-test', displayName: 'Import tester' }], settings: { customFields: [] } }
const source = text => { const table = parseTable(text); return csvSourceRows(table, suggestMapping(table.headers, 'organization', table.headers.includes('kind'))) }
const csv = (headers, row) => writeCsv([headers, row])

// Exercise the real record rules after parsing and resolving template references.
test('all starter and full templates form valid self-contained record batches', () => {
  for (const kind of IMPORT_KINDS) for (const mode of ['starter', 'full']) {
    const text = importTemplate(kind, mode)
    const table = parseTable(text)
    assert.ok(table.headers.length <= 128, `${kind}/${mode} column bound`)
    const plan = buildImportPlan(source(text))
    assert.deepEqual(plan.errors, [], `${kind}/${mode}`)
    assert.deepEqual(plan.globalErrors, [], `${kind}/${mode}`)
    assert.ok(plan.records.some(record => record.kind === kind), `${kind}/${mode}`)
    for (const record of plan.records) assert.doesNotThrow(() => validateRecord(record, context, null, true), `${kind}/${mode}: ${record.name}`)
  }
})

test('the linked example preserves products, partners, money and multiple date kinds', () => {
  const plan = buildImportPlan(source(connectedExample()))
  assert.deepEqual(plan.errors, [])
  assert.deepEqual(plan.globalErrors, [])
  const product = plan.records.find(record => record.id === 'guide-product')
  assert.equal(product.data.trl, 3)
  assert.equal(product.data.valueAmount, 250000)
  assert.equal(product.data.revenueProbability, 40)
  assert.equal(product.data.tamAmount, 5000000)
  assert.deepEqual(product.data.relatedIds, ['guide-org', 'guide-person'])
  assert.equal(product.data.scheduledDates.length, 2)
  assert.equal(plan.records.find(record => record.id === 'guide-funding').data.deadlines.length, 2)
  assert.equal(plan.records.find(record => record.id === 'guide-task').data.relatedId, product.id)
  assert.equal(plan.records.filter(record => record.kind === 'site').length, 1)
  for (const record of plan.records) assert.doesNotThrow(() => validateRecord(record, context, null, true), record.name)
})

test('friendly dates combine with JSON dates without replacing supplied identities', () => {
  const text = csv(['kind', 'name', 'scheduledDates', 'date1Label', 'date1At', 'date1Category', 'date2Label', 'date2At'], [
    'organization', 'Dates example', JSON.stringify([{ id: 'date-1', label: 'Existing review', dueAt: '2027-01-10', completed: false }]),
    'Workshop', '2027-02-01T10:00:00+01:00', 'meeting', 'Proposal', '2027-03-01',
  ])
  const [row] = source(text)
  assert.deepEqual(row.errors, [])
  assert.deepEqual(row.records[0].data.scheduledDates.map(item => item.label), ['Existing review', 'Workshop', 'Proposal'])
  assert.equal(row.records[0].data.scheduledDates[0].id, 'date-1')
  assert.notEqual(row.records[0].data.scheduledDates[1].id, 'date-1')
  assert.equal(row.records[0].data.date1At, undefined)
})

test('named dates reject ambiguous times, partial columns, bad categories and repeated IDs', () => {
  for (const row of [
    ['organization', 'Missing title', '', '2027-01-15', 'other'],
    ['organization', 'Missing date', 'Review', '', 'other'],
    ['organization', 'Unzoned', 'Review', '2027-01-15T10:00', 'other'],
    ['organization', 'Bad day', 'Review', '2027-02-30', 'other'],
    ['organization', 'Bad category', 'Review', '2027-01-15', 'urgent'],
  ]) assert.ok(source(csv(['kind', 'name', 'date1Label', 'date1At', 'date1Category'], row))[0].errors.length, row[1])
  const dates = [{ id: 'same', label: 'A', dueAt: '2027-01-01' }, { id: 'same', label: 'B', dueAt: '2027-01-02' }]
  assert.ok(source(csv(['kind', 'name', 'scheduledDates'], ['organization', 'Duplicate dates', JSON.stringify(dates)]))[0].errors.some(error => /repeated/.test(error)))
})

test('named dates enforce 100 entries and cannot be attached to unsupported task records', () => {
  const dates = Array.from({ length: 101 }, (_, index) => ({ label: `Date ${index}`, dueAt: '2027-01-01' }))
  const [oversized] = source(csv(['kind', 'name', 'scheduledDates'], ['organization', 'Too many dates', JSON.stringify(dates)]))
  assert.ok(oversized.errors.some(error => /at most 100/.test(error)))
  const [task] = source(csv(['kind', 'name', 'date1Label', 'date1At'], ['task', 'Wrong kind', 'Meeting', '2027-01-15']))
  assert.ok(task.errors.some(error => /does not apply/.test(error)))
})

test('CSV preserves generic connections for organisations and people, not only work records', () => {
  const rows = source(csv(['kind', 'id', 'name', 'relatedIds'], ['organization', 'source', 'Connected organisation', 'other']))
  const plan = buildImportPlan(rows, [{ id: 'other', kind: 'person', name: 'Other person', data: {} }])
  assert.deepEqual(plan.errors, [])
  assert.deepEqual(plan.records[0].data.relatedIds, ['other'])
})

test('typed product estimates keep zero, unknowns, text technologies and integer TRL separate', () => {
  const row = source(csv(['kind', 'name', 'trl', 'valueAmount', 'currency', 'revenueProbability', 'easeScore', 'technologies'], ['product', 'Test product', 4, 0, 'EUR', 0, '', 'RF sensing; analytics']))[0]
  assert.deepEqual(row.errors, [])
  assert.equal(row.records[0].kind, 'initiative')
  assert.equal(row.records[0].data.initiativeType, 'product')
  assert.equal(row.records[0].data.technologies, 'RF sensing; analytics')
  assert.equal(row.records[0].data.valueAmount, 0)
  assert.equal(row.records[0].data.revenueProbability, 0)
  assert.equal(row.records[0].data.easeScore, undefined)
  for (const trl of [0, 10, 4.5]) assert.ok(source(csv(['kind', 'name', 'trl'], ['initiative', 'Invalid TRL', trl]))[0].errors.length)
})

test('map icons and colours use real enums and preserve negative numeric coordinates', () => {
  const text = csv(['kind', 'name', 'mapIcon', 'mapColor', 'latitude', 'longitude'], ['organization', 'Western location', 'satellite', 'white', 64.18, -51.72])
  const rows = parseCsvRecords(text)
  assert.equal(rows[0].data.mapIcon, 'satellite')
  assert.equal(rows[0].data.mapColor, 'white')
  assert.equal(rows[1].data.longitude, -51.72)
  assert.ok(source(csv(['kind', 'name', 'mapIcon'], ['organization', 'Invalid icon', '<svg onload=alert(1)>']))[0].errors.length)
  const tiny = parseCsvRecords(csv(['name', 'latitude', 'longitude'], ['Near the equator', 1e-7, -1e-7]))
  assert.equal(tiny[1].data.longitude, -1e-7)
})

test('empty financial cells remain unknown and the downloadable contract includes only custom definitions', () => {
  const [row] = source(csv(['kind', 'name', 'organizationId', 'amount', 'probability'], ['opportunity', 'Unknown value', 'existing-org', '', '']))
  assert.equal(row.records[0].data.amount, undefined)
  assert.equal(row.records[0].data.probability, undefined)
  const settings = { customFields: [{ key: 'market', label: 'Market', type: 'select', required: true, kinds: ['initiative'], options: ['Maritime', 'Space'] }], calendarKey: 'private-calendar', secret: 'never-export' }
  const contract = importContract(settings)
  assert.deepEqual(contract.customFieldDefinitions, settings.customFields)
  assert.equal(JSON.stringify(contract).includes('private-calendar'), false)
  assert.equal(JSON.stringify(contract).includes('never-export'), false)
  assert.ok(parseTable(fieldDictionaryCsv(settings)).rows.some(row => row.cells[1] === 'customFields.market' && row.cells[4] === 'yes'))
})

test('JSON cells reject unsupported nesting and do not activate transferred integration identities', () => {
  const custom = JSON.stringify({ count: 0, confirmed: false, note: 'Keep', deckSource: 'old-board', calendarSource: 'old-event' })
  const [row] = source(csv(['kind', 'name', 'customFields'], ['organization', 'Custom fields', custom]))
  assert.deepEqual(row.errors, [])
  assert.deepEqual(row.records[0].data.customFields, { count: 0, confirmed: false, note: 'Keep' })
  for (const value of ['{"__proto__":{"polluted":true}}', '{"number":1e309}', '{"nested":{"not":"scalar"}}', '{broken']) {
    assert.ok(source(csv(['kind', 'name', 'customFields'], ['organization', 'Invalid custom', value]))[0].errors.length)
  }
  const duplicate = source(csv(['kind', 'name', 'customFields', 'extra'], ['organization', 'Duplicate custom', '{"extra":"first"}', 'second']))[0]
  assert.ok(duplicate.errors.some(error => /both/.test(error)))
})

test('project milestones validate dates, identities and completion without dropping details', () => {
  const valid = [{ id: 'prototype', name: 'Prototype', dueAt: '2027-04-01', done: false }]
  const [row] = source(csv(['kind', 'name', 'milestones'], ['project', 'Project', JSON.stringify(valid)]))
  assert.deepEqual(row.errors, [])
  assert.deepEqual(row.records[0].data.milestones, valid)
  for (const entry of [{ name: 'Bad date', dueAt: '2027-02-30' }, { name: 'Bad flag', done: 'false' }, { name: 'Unsupported', eventUid: 'old-calendar' }]) {
    assert.ok(source(csv(['kind', 'name', 'milestones'], ['project', 'Invalid', JSON.stringify([entry])]))[0].errors.length)
  }
})

test('malformed structured entries with a named date report errors without crashing the wizard', () => {
  for (const value of ['[null]', '[false]', '["phase"]', '[[]]']) {
    const [row] = source(csv(['kind', 'name', 'deadlines', 'date1Label', 'date1At'], ['funding', 'Malformed phase', value, 'Internal review', '2027-01-15']))
    assert.ok(row.errors.some(error => /JSON object/.test(error)), value)
  }
  const [row] = source(csv(['kind', 'name', 'deadlines', 'date1Label', 'date1At'], ['funding', 'Invalid phase fields', '[{"name":false}]', 'Internal review', '2027-01-15']))
  assert.equal(row.records[0].data.scheduledDates[0].label, 'Internal review')
  assert.throws(() => validateRecord(row.records[0], context, null, true), /deadline name/)
})

test('field contract names every supported kind and distinguishes computed views from record data', () => {
  const contract = importContract()
  assert.deepEqual(Object.keys(contract.kinds).sort(), [...IMPORT_KINDS].sort())
  for (const [kind, definition] of Object.entries(contract.kinds)) {
    const keys = definition.fields.map(field => field.key)
    assert.equal(new Set(keys).size, keys.length, kind)
    assert.ok(!keys.includes('assigneeIds'), kind)
    assert.ok(!keys.includes('ownerId'), kind)
  }
  assert.ok(contract.kinds.initiative.fields.some(field => field.key === 'tamAmount'))
  assert.ok(contract.kinds.funding.fields.some(field => field.key === 'deadlines'))
  assert.match(contract.destinations.overview, /Computed/)
  assert.match(agentInstructions(), /never overwritten/)
  const dictionary = parseTable(fieldDictionaryCsv())
  assert.ok(dictionary.rows.some(row => row.cells[0] === 'initiative' && row.cells[1] === 'trl'))
})
