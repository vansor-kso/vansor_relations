/** Prepare current distributable CSV examples and explicit named-map imports for native tests. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTable, writeCsv } from '../../web/lib/import/csv.js'
import { IMPORT_KINDS, csvSourceRows, jsonSourceRows, suggestMapping } from '../../web/lib/import/records.js'
import { buildImportPlan } from '../../web/lib/import/plan.js'

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
const prefix = process.argv[2]
if (!prefix || !path.isAbsolute(prefix)) throw new Error('Provide an absolute temporary output prefix.')
const source = text => { const table = parseTable(text); return csvSourceRows(table, suggestMapping(table.headers, 'organization', table.headers.includes('kind'))) }
function batch(name, rows) {
  const plan = buildImportPlan(rows)
  assert.deepEqual(plan.errors, [], name)
  assert.deepEqual(plan.globalErrors, [], name)
  return { name, records: plan.records }
}
const templates = []
for (const kind of IMPORT_KINDS) for (const mode of ['starter', 'full']) {
  const name = `${kind}-${mode}`
  templates.push(batch(name, source(readFileSync(path.join(root, `docs/import-templates/${name}.csv`), 'utf8'))))
}
templates.push(batch('linked-example', source(readFileSync(path.join(root, 'docs/import-templates/linked-example.csv'), 'utf8'))))
const csv = writeCsv([
  ['kind', 'id', 'name', 'organizationId', 'relatedIds', 'viewType', 'filters', 'sourceId', 'targetId', 'relationshipType'],
  ['organization', 'source-org', 'Fictional CSV research organisation', '', '', '', '', '', '', ''],
  ['person', 'source-person', 'Fictional CSV researcher', 'source-org', '', '', '', '', '', ''],
  ['relationship', 'source-relationship', 'Fictional CSV works at', '', '', '', '', 'source-person', 'source-org', 'Works at'],
  ['view', 'source-view', 'Fictional CSV research mindmap', '', 'source-org;source-person', 'stakeholder-mindmap', JSON.stringify({ mindmapDepth: 1 }), '', '', ''],
])
const json = [
  { id: 'source-org', kind: 'organization', name: 'Fictional JSON research organisation', data: {} },
  { id: 'source-person', kind: 'person', name: 'Fictional JSON researcher', data: { organizationId: 'source-org' } },
  { id: 'source-relationship', kind: 'relationship', name: 'Fictional JSON works at', data: { sourceId: 'source-person', targetId: 'source-org', relationshipType: 'Works at' } },
  { id: 'source-view', kind: 'view', name: 'Fictional JSON research mindmap', data: { viewType: 'stakeholder-mindmap', relatedIds: ['source-org', 'source-person'], filters: { mindmapDepth: 2 } } },
]
const mindmaps = [batch('named-mindmap-csv', source(csv)), batch('named-mindmap-json', jsonSourceRows(json))]
for (const item of mindmaps) {
  const view = item.records.find(record => record.kind === 'view')
  assert.deepEqual(view.data.relatedIds, ['source-org', 'source-person'])
  assert.equal(view.data.viewType, 'stakeholder-mindmap')
}
const contract = JSON.parse(readFileSync(path.join(root, 'docs/import-templates/import-contract.json'), 'utf8'))
const viewFields = contract.kinds.view.fields
assert.ok(viewFields.find(field => field.key === 'viewType').options.includes('stakeholder-mindmap'))
assert.ok(viewFields.some(field => field.key === 'relatedIds'), 'Regenerate the import kit after changing view fields.')
writeFileSync(`${prefix}-templates.json`, JSON.stringify(templates))
writeFileSync(`${prefix}-mindmaps.json`, JSON.stringify(mindmaps))
console.log(JSON.stringify({ templates: templates.length, templateRecords: templates.reduce((sum, item) => sum + item.records.length, 0), namedMindmapBatches: mindmaps.length, namedMindmapRecords: mindmaps.reduce((sum, item) => sum + item.records.length, 0) }))
