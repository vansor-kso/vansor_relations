import test from 'node:test'
import assert from 'node:assert/strict'
import { MINDMAP_VIEW_TYPE, normalizeMindmapViewData } from '../../shared/mindmap-views.js'
import { namedMindmapGraph, savedMindmaps } from '../lib/mindmap/collections.js'
import { stakeholderGraph, filterStakeholderGraph } from '../lib/mindmap/model.js'
import { validateRecord } from '../../review/validation.js'
import { referenceIds } from '../../shared/constants.js'
import { parseTable, writeCsv } from '../lib/import/csv.js'
import { csvSourceRows, jsonSourceRows, suggestMapping } from '../lib/import/records.js'
import { buildImportPlan } from '../lib/import/plan.js'

const record = (id, kind, data = {}, extra = {}) => ({ id, kind, name: id, roles: [], status: 'active', data, ...extra })
const named = (ids, depth = 0, id = 'collection') => record(id, 'view', { viewType: MINDMAP_VIEW_TYPE, relatedIds: ids, filters: { mindmapDepth: depth } })
const fixtures = () => [record('org-b', 'organization'), record('org-a', 'organization'), record('alice', 'person', { organizationId: 'org-b' }),
  record('bob', 'person', { organizationId: 'org-a' }), record('unconnected', 'person'),
  record('cooperation', 'relationship', { sourceId: 'org-b', targetId: 'org-a', relationshipType: 'Partner of' })]
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }

test('named maps persist ordinary member references and bounded expansion without mutating input', () => {
  const input = { viewType: MINDMAP_VIEW_TYPE, description: 'Example research', relatedIds: [' org-b ', 'alice', 'org-b'] }
  const original = structuredClone(input)
  const data = normalizeMindmapViewData(input)
  assert.deepEqual(input, original)
  assert.deepEqual(data.relatedIds, ['org-b', 'alice'])
  assert.deepEqual(data.filters, { mindmapDepth: 0 })
  const saved = validateRecord({ ...named(data.relatedIds), name: 'Example research' }, context)
  assert.deepEqual(referenceIds(saved), ['org-b', 'alice'])
  assert.equal(saved.data.viewType, MINDMAP_VIEW_TYPE)
})

test('invalid saved maps cannot turn into unbounded or silently broadened selections', () => {
  for (const data of [
    { relatedIds: [] }, { relatedIds: [''] }, { relatedIds: [17] }, { relatedIds: ['x'.repeat(65)] },
    { relatedIds: Array(101).fill('a') }, { relatedIds: ['a'], filters: [] },
    { relatedIds: ['a'], filters: { mindmapDepth: 3 } }, { relatedIds: ['a'], filters: { mindmapDepth: '1' } },
    { relatedIds: ['a'], filters: { mindmapDepth: 1, hiddenMemberIds: ['private'] } },
  ]) {
    assert.throws(() => normalizeMindmapViewData(data))
    assert.throws(() => validateRecord(record('bad', 'view', { ...data, viewType: MINDMAP_VIEW_TYPE }), context), error => error.status === 422)
  }
  const graph = stakeholderGraph(fixtures())
  assert.equal(namedMindmapGraph(graph, named([])).nodes.length, 0)
})

test('full network retains disconnected people; a saved subset contains only selected nodes and internal links', () => {
  const graph = stakeholderGraph(fixtures())
  assert.equal(namedMindmapGraph(graph), graph)
  assert.equal(graph.nodes.length, 5)
  const subset = namedMindmapGraph(graph, named(['org-b', 'alice']))
  assert.deepEqual(subset.nodes.map(node => node.id), ['alice', 'org-b'])
  assert.equal(subset.edges.length, 1)
  assert.equal(subset.nodes.find(node => node.id === 'org-b').connectionCount, 1)
  assert.equal(graph.nodes.find(node => node.id === 'org-b').connectionCount, 2)
})

test('one/two-step maps follow actual new address-book connections and never invent a relationship', () => {
  const base = fixtures()
  const one = namedMindmapGraph(stakeholderGraph(base), named(['org-b'], 1))
  assert.deepEqual(one.nodes.map(node => node.id), ['alice', 'org-a', 'org-b'])
  const two = namedMindmapGraph(stakeholderGraph(base), named(['org-b'], 2))
  assert.deepEqual(two.nodes.map(node => node.id), ['alice', 'bob', 'org-a', 'org-b'])
  const expanded = namedMindmapGraph(stakeholderGraph([...base, record('new-person', 'person', { organizationId: 'org-b' })]), named(['org-b'], 1))
  assert.ok(expanded.nodes.some(node => node.id === 'new-person'))
  assert.equal(expanded.nodes.some(node => node.id === 'unconnected'), false)
})

test('submaps respect authorised input and search cannot escape the saved membership boundary', () => {
  const graph = stakeholderGraph(fixtures().filter(record => record.id !== 'org-a'))
  const subset = namedMindmapGraph(graph, named(['org-b', 'private'], 2))
  assert.deepEqual(subset.nodes.map(node => node.id), ['alice', 'org-b'])
  assert.equal(subset.edges.some(edge => edge.sourceId === 'private' || edge.targetId === 'private'), false)
  assert.equal(filterStakeholderGraph(subset, { search: 'bob', context: true }).nodes.length, 0)
  assert.equal(filterStakeholderGraph(subset, { search: 'alice', context: true }).nodes.length, 2)
})

test('named map chooser excludes other view types, archived records and deleted records', () => {
  const records = [named(['org-b'], 0, 'Zulu'), named(['org-a'], 1, 'Alpha'),
    { ...named(['org-b'], 0, 'old'), status: 'archived' },
    { ...named(['org-b'], 0, 'gone'), deletedAt: '2026-01-01' }, record('world', 'view', { viewType: 'map' })]
  assert.deepEqual(savedMindmaps(records).map(record => record.id), ['Alpha', 'Zulu'])
})

test('CSV and JSON imports preserve named-map membership as typed record references', () => {
  const csv = writeCsv([
    ['kind', 'id', 'name', 'organizationId', 'relatedIds', 'viewType', 'filters'],
    ['organization', 'org', 'Fictional research organisation', '', '', '', ''],
    ['person', 'person', 'Fictional researcher', 'org', '', '', ''],
    ['view', 'map', 'Fictional research mindmap', '', 'org;person', MINDMAP_VIEW_TYPE, '{"mindmapDepth":1}'],
  ])
  const table = parseTable(csv)
  const plans = [
    buildImportPlan(csvSourceRows(table, suggestMapping(table.headers, 'organization', true))),
    buildImportPlan(jsonSourceRows([record('org', 'organization'), record('person', 'person', { organizationId: 'org' }), named(['org', 'person'], 1, 'map')])),
  ]
  for (const plan of plans) {
    assert.deepEqual(plan.errors, [])
    assert.deepEqual(plan.globalErrors, [])
    const saved = validateRecord(plan.records.find(record => record.kind === 'view'), context, null, true)
    assert.deepEqual(saved.data.relatedIds, ['org', 'person'])
    assert.deepEqual(saved.data.filters, { mindmapDepth: 1 })
  }
})
