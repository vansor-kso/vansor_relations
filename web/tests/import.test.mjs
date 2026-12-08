import assert from 'node:assert/strict'
import test from 'node:test'
import { reactive } from 'vue'
import { readFileSync } from 'node:fs'
import { parseTable, detectDelimiter, writeCsv } from '../lib/import/csv.js'
import { csvSourceRows, jsonSourceRows, mappingProblems, mappingTargets, suggestMapping, parseCsvRecords, IMPORT_KINDS } from '../lib/import/records.js'
import { buildImportPlan, duplicateReasons, rejectionReport, serverRowErrors } from '../lib/import/plan.js'
import { importTemplate } from '../lib/import/templates.js'

const organization = (id, name, email = '') => ({ id, kind: 'organization', name, data: { email } })
const person = (id, name, organizationId) => ({ id, kind: 'person', name, data: { organizationId } })
const sources = records => jsonSourceRows(records)
const csvRows = (text, kind = 'organization') => { const table = parseTable(text); return csvSourceRows(table, suggestMapping(table.headers, kind, table.headers.includes('kind')), kind) }

test('delimiter detection respects quotes, decimal commas, UTF-8 BOM and physical multiline source lines', () => {
  const text = '\uFEFFCompany;Email address;Notes;Latitude;Longitude\r\n"Øresund; Labs";hello@example.invalid;"Line 1\r\nLine ""2""";"55,68";"12,57"\r\nÅland;;Another note;;\r\n'
  assert.equal(detectDelimiter(text), ';')
  const table = parseTable(text)
  assert.deepEqual(table.rows.map(row => row.line), [2, 4])
  const rows = csvSourceRows(table, suggestMapping(table.headers))
  assert.equal(rows[0].records[0].name, 'Øresund; Labs')
  assert.equal(rows[0].records[0].data.description, 'Line 1\r\nLine "2"')
  assert.equal(rows[0].records[1].data.latitude, 55.68)
  assert.equal(rows[0].records[1].data.longitude, 12.57)
})

test('tab-separated files and an explicit delimiter are supported', () => {
  const table = parseTable('Name\tE-mail\nSøren\tsoren@example.invalid\n', '\t')
  assert.equal(table.delimiter, '\t')
  assert.equal(suggestMapping(table.headers, 'person')[1].target, 'email')
  assert.equal(parseCsvRecords('NAME;MAIN EMAIL\nNordic;info@example.invalid')[0].data.email, 'info@example.invalid')
})

test('descriptive notes and unknown custom text preserve intentional whitespace', () => {
  const [row] = csvRows('name,notes,Extra detail\nExample,"  Indented note\nTrailing line  ","  custom text  "')
  assert.equal(row.records[0].data.description, '  Indented note\nTrailing line  ')
  assert.equal(row.records[0].data.customFields['Extra detail'], '  custom text  ')
})

test('malformed data rows are retained with actionable line errors for reporting', () => {
  const table = parseTable('name,email\nGood,good@example.invalid\nBad,extra,cell\n')
  assert.equal(table.rows.length, 2)
  assert.match(table.rows[1].errors[0], /row 3.*3 cells.*expected 2/)
  assert.throws(() => parseTable('name\n"broken'), /unclosed/)
  assert.throws(() => parseTable('Name,name\nA,B'), /unique/)
})

test('files and column/row counts are bounded before conversion', () => {
  assert.throws(() => parseTable('name\n' + 'x'.repeat(2 * 1024 * 1024)), /2 MiB/)
  assert.throws(() => parseTable('name\n' + 'Example\n'.repeat(1001)), /1,000/)
  assert.throws(() => parseTable(Array.from({ length: 129 }, (_, index) => `f${index}`).join(',')), /128/)
})

test('mapping detects collisions and does not infer grants from imported metadata', () => {
  const mapping = suggestMapping(['Name', 'Email', 'E-mail', 'ownerId', 'workspace_id', 'allowedUserIds', 'Research focus'])
  assert.match(mappingProblems(mapping, 'organization')[0], /More than one column/)
  assert.deepEqual(mapping.slice(3, 6).map(item => item.target), ['ignore', 'ignore', 'ignore'])
  assert.equal(mapping[6].target, 'custom')
  assert.ok(mappingProblems([{ target: 'name' }, { target: 'custom', customKey: '__proto__' }], 'organization').length)
})

test('canonical relationship sourceId outranks the general source-ID alias', () => {
  const mapping = suggestMapping(['name', 'sourceId', 'targetId'], 'relationship')
  assert.deepEqual(mapping.map(item => item.target), ['name', 'sourceId', 'targetId'])
})

test('mixed imports use a generic organisation label without changing references or single-kind labels', () => {
  assert.equal(mappingTargets('organization', true).find(field => field.key === 'organizationId').label, 'Linked organisation')
  assert.equal(mappingTargets('funding').find(field => field.key === 'organizationId').label, 'Funding organisation')
  assert.equal(mappingTargets('person').find(field => field.key === 'organizationId').label, 'Organisation')
  for (const header of ['Organisation', 'Funding organisation', 'Linked organisation']) {
    const table = parseTable(`kind,name,${header}\nperson,Example,existing-org\n`)
    const mappings = suggestMapping(table.headers, 'organization', true)
    assert.equal(mappings[2].target, 'organizationId')
    const [row] = csvSourceRows(table, mappings)
    assert.deepEqual(row.errors, [])
    assert.equal(row.records[0].data.organizationId, 'existing-org')
  }
})

test('CSV assignment columns are ignored and unavailable in single-kind or mixed import targets', () => {
  const table = parseTable('kind,name,assigneeId,assigneeIds,assigneeName\ntask,Review task,primary-user,second-user|third-user,Other owner\n')
  for (const [kind, mixed] of [['task', false], ['organization', true]]) {
    const mappings = suggestMapping(table.headers, kind, mixed)
    assert.deepEqual(mappings.slice(2).map(mapping => [mapping.target, mapping.protected]), [
      ['ignore', true], ['ignore', true], ['ignore', true],
    ])
    assert.ok(!mappingTargets(kind, mixed).some(field => ['member', 'members'].includes(field.type)))
    const [row] = csvSourceRows(table, mappings, kind)
    assert.deepEqual(row.errors, [])
    for (const key of ['assigneeId', 'assigneeIds', 'assigneeName']) assert.equal(row.records[0].data[key], undefined)
  }
})

test('people can derive names, preserve unknown columns and respect explicitly ignored columns', () => {
  const table = parseTable('First name,Last name,Private note,Ignore me\nÅsa,Lind,Researcher,no\n')
  const mapping = suggestMapping(table.headers, 'person'); mapping[3].target = 'ignore'
  assert.deepEqual(mappingProblems(mapping, 'person'), [])
  const [row] = csvSourceRows(table, mapping, 'person')
  assert.equal(row.records[0].name, 'Åsa Lind')
  assert.deepEqual(row.records[0].data.customFields, { 'Private note': 'Researcher' })
})

test('typed CSV fields report invalid numbers, booleans and ambiguous dates', () => {
  const [row] = csvRows('kind,name,amount,expectedCloseAt\nopportunity,Example,not-a-number,12/07/2026')
  assert.ok(row.errors.some(error => error.includes('number')))
  assert.ok(row.errors.some(error => error.includes('ISO date')))
  const [interaction] = csvRows('kind,name,completed,occurredAt\ninteraction,Call,maybe,2026-02-31')
  assert.ok(interaction.errors.some(error => error.includes('true/false')))
  assert.ok(interaction.errors.some(error => error.includes('valid ISO')))
})

test('custom definitions preserve number and boolean types instead of silently turning them into text', () => {
  const settings = { customFields: [{ key: 'priorityScore', label: 'Score', type: 'number' }, { key: 'verified', label: 'Checked', type: 'boolean' }] }
  const table = parseTable('Name,Score,Checked\nExample,0,false')
  const [row] = csvSourceRows(table, suggestMapping(table.headers, 'organization', false, settings), 'organization', settings)
  assert.deepEqual(row.records[0].data.customFields, { priorityScore: 0, verified: false })
})

test('exact unique existing names and emails resolve to IDs without mutating source rows', () => {
  const input = sources([person('new-person', 'Ada', 'nordic@example.invalid')])
  const plan = buildImportPlan(input, [organization('existing-org', 'Nordic Research', 'Nordic@example.invalid')])
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.records[0].data.organizationId, 'existing-org')
  assert.equal(input[0].records[0].data.organizationId, 'nordic@example.invalid')
})

test('ambiguous names, wrong reference kinds and excluded parents are rejected', () => {
  const input = sources([person('new-person', 'Ada', 'Same name')])
  assert.match(buildImportPlan(input, [organization('a', 'Same name'), organization('b', 'Same name')]).errors[0].message, /more than one/)
  assert.match(buildImportPlan(sources([person('p', 'Ada', 'wrong-kind')]), [{ id: 'wrong-kind', kind: 'person', name: 'Other' }]).errors[0].message, /must link to organization/)
  const graph = sources([organization('parent', 'Parent'), person('p', 'Ada', 'parent')])
  assert.match(buildImportPlan(graph, [], {}, { 'row-0': 'Excluded by reviewer' }).errors[0].message, /excluded/)
})

test('an explicit unloaded UUID is retained only for authoritative server reference validation', () => {
  const id = 'a53ef711-e917-4aa3-94df-87ba194bbf00'
  const plan = buildImportPlan(sources([person('p', 'Ada', id)]))
  assert.equal(plan.records[0].data.organizationId, id)
  assert.deepEqual(plan.errors, [])
})

test('duplicate detection is kind-aware and never relies on a shared website', () => {
  assert.deepEqual(duplicateReasons(organization('a', 'One'), { id: 'b', kind: 'person', name: 'One' }), [])
  assert.deepEqual(duplicateReasons({ ...organization('a', 'One'), data: { website: 'https://example.invalid' } }, { ...organization('b', 'Two'), data: { website: 'https://example.invalid' } }), [])
})

test('duplicate skip remaps linked source IDs to one existing record; create remains explicit', () => {
  const input = sources([organization('source-org', 'Existing', 'same@example.invalid'), person('source-person', 'Ada', 'source-org')])
  const existing = [organization('saved-org', 'Existing', 'same@example.invalid')]
  const skipped = buildImportPlan(input, existing)
  assert.equal(skipped.skipped.length, 1)
  assert.equal(skipped.records.length, 1)
  assert.equal(skipped.records[0].data.organizationId, 'saved-org')
  const created = buildImportPlan(input, existing, { 'row-0': 'create' })
  assert.equal(created.records.length, 2)
  assert.equal(created.records[1].data.organizationId, 'source-org')
})

test('JSON transfer whose source ID already exists can safely skip to that existing ID', () => {
  const input = sources([organization('saved-org', 'Existing'), person('new-person', 'Ada', 'saved-org')])
  const plan = buildImportPlan(input, [organization('saved-org', 'Existing')])
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.records[0].data.organizationId, 'saved-org')
})

test('duplicates inside one file link to the retained first row and block ambiguous existing matches', () => {
  const input = sources([organization('first', 'Same'), organization('second', 'Same'), person('p', 'Ada', 'second')])
  const plan = buildImportPlan(input)
  assert.equal(plan.records.length, 2)
  assert.equal(plan.records[1].data.organizationId, 'first')
  const ambiguous = buildImportPlan(sources([organization('source', 'Same'), person('p', 'Ada', 'source')]), [organization('one', 'Same'), organization('two', 'Same')])
  assert.ok(ambiguous.errors.some(error => error.message.includes('ambiguous duplicate')))
})

test('selected duplicate source IDs are rejected, but skipping an identical source row is safe', () => {
  const rows = sources([organization('same-id', 'Same'), organization('same-id', 'Same'), person('p', 'Ada', 'same-id')])
  assert.deepEqual(buildImportPlan(rows).errors, [])
  assert.ok(buildImportPlan(rows, [], { 'row-1': 'create' }).errors.some(error => error.message.includes('Source IDs must be unique')))
})

test('generated canonical sites retain source attribution and skip together with their duplicate parent', () => {
  const input = csvRows('name,city,country,latitude,longitude\nExample,Copenhagen,Denmark,0,0')
  const plan = buildImportPlan(input)
  assert.equal(plan.records[1].kind, 'site')
  assert.equal(plan.records[1].data.organizationId, plan.records[0].id)
  assert.equal(plan.records[1].data.latitude, 0)
  assert.equal(plan.origins[0].line, plan.origins[1].line)
  const skipped = buildImportPlan(input, [organization('existing', 'Example')])
  assert.equal(skipped.records.length, 0)
  assert.equal(skipped.skipped.length, 1)
  assert.equal(serverRowErrors({ rows: [{ index: 1, valid: false, errors: ['Coordinate error'] }] }, plan)[0].line, 2)
})

test('JSON transfers keep graph IDs and restricted visibility but remove authority and assignments', () => {
  const [source] = sources([{ ...person('source', 'Ada', 'org'), workspaceId: 'foreign', ownerId: 'other', ownerName: 'Other', allowedUserIds: ['attacker'], revision: 99, visibility: 'restricted', data: { assigneeId: 'other', assigneeName: 'Other', organizationId: 'org', fileId: 20 } }])
  const record = source.records[0]
  for (const key of ['workspaceId', 'ownerId', 'ownerName', 'revision']) assert.equal(record[key], undefined)
  assert.deepEqual(record.allowedUserIds, [])
  assert.equal(record.visibility, 'restricted')
  assert.equal(record.data.assigneeId, undefined)
  assert.equal(record.id, 'source')
  assert.equal(record.data.organizationId, 'org')
  assert.equal(record.data.fileId, 20)
})

test('JSON cannot silently turn infinite numbers or invalid source IDs into valid records', () => {
  const [large] = jsonSourceRows(JSON.parse('[{"kind":"opportunity","name":"Overflow","data":{"amount":1e309}}]'))
  assert.match(large.errors[0], /must be finite/)
  assert.equal(large.records.length, 0)
  assert.match(jsonSourceRows([{ id: false, kind: 'person', name: 'Example' }])[0].errors[0], /source ID/)
})

test('CSV and JSON transfers discard only server-local Deck and Calendar identities', () => {
  const custom = { deckSource: 'deck:12:34', calendarSource: 'calendar:events/old.ics', customerReference: 'ACME-42', deckSourceNotes: 'Keep this user note', budget: 0, verified: false }
  const input = { id: 'old-task', kind: 'task', name: 'Transferred task', data: { customFields: custom, assigneeId: 'old-user', assigneeIds: ['old-user'] } }
  const [json] = jsonSourceRows([input])
  const retained = { customerReference: 'ACME-42', deckSourceNotes: 'Keep this user note', budget: 0, verified: false }
  assert.deepEqual(json.records[0].data.customFields, retained)
  assert.equal(json.records[0].data.assigneeIds, undefined)
  assert.equal(input.data.customFields.deckSource, 'deck:12:34')
  assert.equal(input.data.customFields.calendarSource, 'calendar:events/old.ics')
  const [csv] = csvRows('name,deckSource,calendarSource,customerReference,deckSourceNotes\nTransferred task,deck:12:34,calendar:events/old.ics,ACME-42,Keep this user note', 'task')
  assert.deepEqual(csv.records[0].data.customFields, { customerReference: retained.customerReference, deckSourceNotes: retained.deckSourceNotes })
})

test('Vue reactive source records can be planned without Proxy clone failures', () => {
  const plan = buildImportPlan(reactive(sources([organization('new', 'New')])) )
  assert.equal(plan.records[0].name, 'New')
})

test('expanded location batches and serialized payload size respect server limits', () => {
  const rows = csvRows('name,city\n' + Array.from({ length: 501 }, (_, index) => `Organisation ${index},Copenhagen`).join('\n'))
  assert.match(buildImportPlan(rows).globalErrors[0], /1,000/)
  const oversized = sources([{ ...organization('new', 'Large'), data: { description: 'x'.repeat(2 * 1024 * 1024) } }])
  assert.match(buildImportPlan(oversized).globalErrors[0], /2 MiB/)
})

test('reports include every rejected source row and neutralize spreadsheet formulas', () => {
  const input = csvRows('name,notes\n=HYPERLINK(""evil""),Bad\nNormal,Good')
  const report = rejectionReport(['name', 'notes'], input, [{ key: 'row-0', line: 2, message: 'Rejected' }])
  const parsed = parseTable(report)
  assert.equal(parsed.rows.length, 1)
  assert.ok(parsed.rows[0].cells[3].startsWith("'="))
  assert.equal(parseTable(writeCsv([['value'], ['+123'], ['@SUM(1)']])).rows[1].cells[0], "'@SUM(1)")
})

test('each supported kind has a parseable template with named fields', () => {
  for (const kind of IMPORT_KINDS) {
    const table = parseTable(importTemplate(kind))
    assert.ok(table.headers.includes('name'), kind)
    assert.equal(table.rows[0].cells[0], kind)
  }
})

test('browser upload fixtures exercise aliases, Unicode and self-contained linked records', () => {
  const nordic = readFileSync(new URL('../../tests/fixtures/import/partners-semicolon.csv', import.meta.url), 'utf8')
  const rows = csvRows(nordic)
  assert.equal(rows.length, 3)
  assert.equal(rows.flatMap(row => row.records).length, 6)
  assert.deepEqual(rows.flatMap(row => row.errors), [])
  const linked = readFileSync(new URL('../../tests/fixtures/import/linked-records.csv', import.meta.url), 'utf8')
  const plan = buildImportPlan(csvRows(linked))
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.records.find(record => record.kind === 'person').data.organizationId, 'fixture-org')
})
