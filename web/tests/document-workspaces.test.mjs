import test from 'node:test'
import assert from 'node:assert/strict'
import { KINDS } from '../../shared/constants.js'
import { DOCUMENT_SECTIONS, DOCUMENT_CATEGORIES, documentSection, normalizeDocumentChecklist, evaluateDocumentChecklist, forImportDocumentChecklist, reconcileDocumentChecklist } from '../../shared/document-workspaces.js'
import { extractDetailedFields } from '../../review/detailed-fields.js'
import { validateRecord } from '../../review/validation.js'
import { parseTable, writeCsv } from '../lib/import/csv.js'
import { csvSourceRows, jsonSourceRows, suggestMapping } from '../lib/import/records.js'
import { importContract, agentInstructions } from '../lib/import/contract.js'
import { importTemplate } from '../lib/import/templates.js'

const requirement = (overrides = {}) => ({ id: 'proposal', label: 'Final proposal', category: 'proposal', required: true, workflowState: 'untouched', expectedFileName: 'Proposal.pdf', notes: '', fileIds: [], reviewedFiles: [], ...overrides })
const file = (overrides = {}) => ({ id: 17, name: 'Proposal.pdf', category: 'proposal', etag: 'version-one', url: '/f/17', mimeType: 'application/pdf', size: 1024, ...overrides })
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }

test('every canonical kind uses one document section and stable category folders', () => {
  assert.deepEqual(Object.keys(DOCUMENT_SECTIONS), ['funding', 'stakeholders', 'products', 'work'])
  assert.deepEqual(Object.values(DOCUMENT_SECTIONS).flatMap(section => section.kinds).sort(), [...KINDS].sort())
  for (const kind of KINDS) assert.ok(DOCUMENT_SECTIONS[documentSection(kind)].kinds.includes(kind))
  assert.equal(documentSection('funding'), 'funding')
  assert.equal(documentSection('initiative'), 'products')
  assert.equal(documentSection('relationship'), 'stakeholders')
  assert.deepEqual(Object.values(DOCUMENT_CATEGORIES).map(category => category.folderName), ['SUPPORTING_DOCUMENTS', 'BACKGROUND_DOCUMENTS', 'PROPOSAL_AND_APPENDIX'])
})

test('requirements keep stable identities, optional flags and notes without mutating input', () => {
  const input = [{ id: 'a', label: '\uFEFF  Registration  \u00A0', required: false, category: 'supporting', notes: 'Two\nlines' }, requirement()]
  const before = structuredClone(input)
  const normalized = normalizeDocumentChecklist(input)
  assert.deepEqual(input, before)
  assert.equal(normalized[0].label, 'Registration')
  assert.equal(normalized[0].required, false)
  assert.equal(normalized[0].notes, 'Two\nlines')
  assert.equal(normalized[0].expectedFileName, '')
  assert.deepEqual(normalizeDocumentChecklist([...normalized].reverse()).map(item => item.id), ['proposal', 'a'])
  assert.deepEqual(normalizeDocumentChecklist(normalized), normalized)
  assert.deepEqual(normalizeDocumentChecklist(undefined), [])
  assert.deepEqual(normalizeDocumentChecklist(null), [])
})

test('strict checklist validation rejects arbitrary completion, paths, wildcards and invalid bindings', () => {
  const invalid = [
    { id: '' }, { id: 'bad/id' }, { id: 'id\n' }, { id: 'x'.repeat(81) }, { label: '' }, { label: 'x'.repeat(181) },
    { label: '\ud800' }, { notes: 'x'.repeat(4001) }, { category: 'SUPPORTING_DOCUMENTS' }, { category: {} }, { category: ['proposal'] }, { required: 'true' },
    { expectedFileName: '../Proposal.pdf' }, { expectedFileName: 'folder\\Proposal.pdf' }, { expectedFileName: '*.pdf' }, { expectedFileName: '?.pdf' },
    { expectedFileName: '.' }, { expectedFileName: '..' }, { expectedFileName: 'file\n.pdf' }, { expectedFileName: 'x'.repeat(241) },
    { fileIds: [0] }, { fileIds: [-1] }, { fileIds: [1.5] }, { fileIds: ['17'] }, { fileIds: [Number.MAX_SAFE_INTEGER + 1] }, { fileIds: [17, 17] },
    { fileIds: Array.from({ length: 21 }, (_, index) => index + 1) }, { reviewedFiles: [{ id: 17, etag: '' }] },
    { reviewedFiles: [{ id: 17, etag: 'v1' }, { id: 17, etag: 'v2' }] }, { reviewedFiles: [{ id: 17, etag: 'a\nb' }] },
    { reviewedFiles: [{ id: 17, etag: 'v1', approved: true }] }, { done: true }, { folderId: 99 },
  ]
  for (const patch of invalid) assert.throws(() => normalizeDocumentChecklist([requirement(patch)]), Error, JSON.stringify(patch))
  for (const value of [false, {}, [null], [[]], [requirement(), requirement()], Array.from({ length: 101 }, (_, index) => requirement({ id: `r-${index}` }))]) {
    assert.throws(() => normalizeDocumentChecklist(value))
  }
})

test('presence follows exact case-insensitive filenames within the category and requires a link', () => {
  const items = [requirement(), requirement({ id: 'unlinked', expectedFileName: '' }), requirement({ id: 'optional', required: false, expectedFileName: 'Optional.pdf' })]
  const result = evaluateDocumentChecklist(items, [file({ name: 'PROPOSAL.PDF' }), file({ id: 18, name: 'Optional.pdf', category: 'background' })])
  assert.equal(result.requiredTotal, 2)
  assert.equal(result.presentRequired, 1)
  assert.equal(result.percentPresent, 50)
  assert.equal(result.reviewedRequired, 0)
  assert.equal(result.rows[0].status, 'present')
  assert.equal(result.rows[1].status, 'unlinked')
  assert.equal(result.rows[2].status, 'missing')
  assert.deepEqual(result.missing.map(row => row.id), ['unlinked'])
  assert.deepEqual(result.unreviewed.map(row => row.id), ['proposal'])
  assert.equal(result.readyToSubmit, false)
  assert.equal(evaluateDocumentChecklist([requirement()], [file({ name: 'Proposal.pdf.backup' })]).presentRequired, 0)
})

test('all explicit file IDs must remain in the selected category; a name cannot replace them', () => {
  const item = requirement({ fileIds: [17, 18] })
  const partial = evaluateDocumentChecklist([item], [file(), file({ id: 18, category: 'supporting' }), file({ id: 19 })])
  assert.equal(partial.presentRequired, 0)
  assert.deepEqual(partial.rows[0].missingFileIds, [18])
  assert.equal(partial.rows[0].matchedFiles.length, 1)
  const complete = evaluateDocumentChecklist([item], [file({ name: 'Renamed.pdf' }), file({ id: 18, name: 'Budget.xlsx' })])
  assert.equal(complete.presentRequired, 1)
  assert.equal(complete.readyForReview, true)
  assert.equal(complete.readyToSubmit, false)
})

test('review matches every current file version and becomes pending after edits or deletion', () => {
  const item = requirement({ fileIds: [17, 18], reviewedFiles: [{ id: 17, etag: 'version-one' }, { id: 18, etag: 'budget-one' }] })
  const files = [file(), file({ id: 18, name: 'Budget.xlsx', etag: 'budget-one' })]
  assert.equal(evaluateDocumentChecklist([item], files).readyToSubmit, true)
  const changed = evaluateDocumentChecklist([item], [files[0], { ...files[1], etag: 'budget-two' }])
  assert.equal(changed.percentPresent, 100)
  assert.equal(changed.percentReviewed, 0)
  assert.equal(changed.readyForReview, true)
  assert.equal(changed.readyToSubmit, false)
  assert.equal(changed.rows[0].status, 'present')
  assert.equal(evaluateDocumentChecklist([item], [files[0]]).rows[0].status, 'missing')
  assert.equal(evaluateDocumentChecklist([requirement({ reviewedFiles: [{ id: 17, etag: 'version-one' }] })], [file({ etag: '' })]).readyToSubmit, false)
})

test('duplicate listings do not inflate presence and each same-name file requires review', () => {
  const item = requirement({ reviewedFiles: [{ id: 17, etag: 'version-one' }] })
  assert.equal(evaluateDocumentChecklist([item], [file(), file()]).rows[0].files.length, 1)
  const multiple = evaluateDocumentChecklist([item], [file(), file({ id: 18, name: 'PROPOSAL.PDF' })])
  assert.equal(multiple.readyForReview, true)
  assert.equal(multiple.readyToSubmit, false)
  assert.equal(multiple.rows[0].files.length, 2)
  assert.equal(evaluateDocumentChecklist([item], [file({ type: 'folder' })]).presentRequired, 0)
  assert.equal(evaluateDocumentChecklist([item], [file({ mimeType: 'httpd/unix-directory' })]).presentRequired, 0)
})

test('empty or optional-only checklists are unassessed; optional missing files do not block required readiness', () => {
  for (const items of [[], [requirement({ required: false })]]) {
    const result = evaluateDocumentChecklist(items, [file()])
    assert.equal(result.requiredTotal, 0)
    assert.equal(result.percentPresent, null)
    assert.equal(result.percentReviewed, null)
    assert.equal(result.readyForReview, false)
    assert.equal(result.readyToSubmit, false)
  }
  const complete = evaluateDocumentChecklist([
    requirement({ reviewedFiles: [{ id: 17, etag: 'version-one' }] }),
    requirement({ id: 'optional', required: false, expectedFileName: 'Later.pdf' }),
  ], [file()])
  assert.equal(complete.readyToSubmit, true)
  assert.deepEqual(complete.missing, [])
})

test('inaccessible and incomplete listings expose no false completion or file metadata', () => {
  for (const options of [{ accessible: false }, { complete: false }, { accessible: false, complete: false }]) {
    const result = evaluateDocumentChecklist([requirement({ reviewedFiles: [{ id: 17, etag: 'version-one' }] })], [file()], options)
    assert.equal(result.known, false)
    for (const field of ['presentRequired', 'reviewedRequired', 'percentPresent', 'percentReviewed']) assert.equal(result[field], null)
    assert.equal(result.readyForReview, false)
    assert.equal(result.readyToSubmit, false)
    assert.equal(result.rows[0].present, null)
    assert.equal(result.rows[0].reviewed, null)
    assert.equal(result.rows[0].status, 'unknown')
    assert.deepEqual(result.rows[0].files, [])
    assert.deepEqual(result.missing, [])
    assert.deepEqual(result.unreviewed, [])
  }
})

test('all kinds preserve requirements through canonical detail validation', () => {
  for (const kind of KINDS) {
    const data = { documentChecklist: [requirement()], unrelated: 'left for the normal validator' }
    const result = extractDetailedFields(kind, data)
    assert.deepEqual(result.documentChecklist, [requirement()], kind)
    assert.deepEqual(data, { unrelated: 'left for the normal validator' })
  }
  const input = { kind: 'funding', name: 'Fictional fund', data: { documentChecklist: [requirement()] } }
  assert.deepEqual(validateRecord(input, context).data.documentChecklist, [requirement()])
  const oversized = Array.from({ length: 40 }, (_, index) => requirement({ id: `r${index}`, notes: 'x'.repeat(4000) }))
  assert.throws(() => validateRecord({ ...input, data: { documentChecklist: oversized } }, context), /128 KiB/)
})

test('agent-style API edits clear prior reviews when the requirement scope changes', () => {
  const reviewed = requirement({ fileIds: [17, 18], notes: 'Check the signed final version', reviewedFiles: [{ id: 17, etag: 'version-one' }, { id: 18, etag: 'budget-one' }] })
  const previous = validateRecord({ kind: 'funding', name: 'Fictional fund', data: { documentChecklist: [reviewed] } }, context)
  assert.deepEqual(previous.data.documentChecklist[0].reviewedFiles, [], 'New records cannot arrive already reviewed.')
  previous.data.documentChecklist = [structuredClone(reviewed)]
  for (const patch of [
    { id: 'new-requirement' }, { label: 'Updated final proposal' }, { category: 'supporting' }, { required: false },
    { expectedFileName: 'Revised-proposal.pdf' }, { notes: 'Now also check a signature from every partner' }, { fileIds: [17] },
  ]) {
    const input = { ...previous, data: { ...previous.data, documentChecklist: [{ ...reviewed, ...patch }] } }
    const changed = validateRecord(input, context, previous)
    assert.deepEqual(changed.data.documentChecklist[0].reviewedFiles, [], JSON.stringify(patch))
  }
  assert.deepEqual(previous.data.documentChecklist[0].reviewedFiles, reviewed.reviewedFiles, 'Previous record must not be mutated.')
})

test('same-scope explicit review remains possible and harmless reordering keeps its evidence', () => {
  const item = requirement({ fileIds: [17, 18] })
  const reviews = [{ id: 17, etag: 'version-one' }, { id: 18, etag: 'budget-one' }]
  const reviewed = { ...item, reviewedFiles: reviews }
  assert.deepEqual(reconcileDocumentChecklist([reviewed], [item])[0].reviewedFiles, reviews)
  assert.deepEqual(reconcileDocumentChecklist([{ ...reviewed, label: '  Final proposal ', expectedFileName: 'PROPOSAL.PDF', fileIds: [18, 17] }], [reviewed])[0].reviewedFiles, reviews)
  assert.deepEqual(reconcileDocumentChecklist([item], [reviewed])[0].reviewedFiles, [])
  assert.deepEqual(reconcileDocumentChecklist([reviewed])[0].reviewedFiles, [])
  const previous = validateRecord({ kind: 'funding', name: 'Fictional fund', data: { documentChecklist: [item] } }, context)
  const saved = validateRecord({ ...previous, data: { ...previous.data, documentChecklist: [reviewed] } }, context, previous)
  assert.deepEqual(saved.data.documentChecklist[0].reviewedFiles, reviews, 'Explicit same-scope review was blocked.')
})

test('CSV, JSON and server imports preserve requirements but clear server-local file and review identities', () => {
  const original = [requirement({ fileIds: [17], reviewedFiles: [{ id: 17, etag: 'version-one' }], notes: 'Keep my instructions', required: false })]
  const expected = [{ ...original[0], fileIds: [], reviewedFiles: [] }]
  assert.deepEqual(forImportDocumentChecklist(original), expected)
  assert.deepEqual(original[0].fileIds, [17])
  const table = parseTable(writeCsv([['kind', 'name', 'documentChecklist'], ['funding', 'Imported funding', JSON.stringify(original)]]))
  const csv = csvSourceRows(table, suggestMapping(table.headers, 'funding', true))[0]
  assert.deepEqual(csv.errors, [])
  assert.deepEqual(csv.records[0].data.documentChecklist, expected)
  const json = jsonSourceRows([{ id: 'old-fund', kind: 'funding', name: 'Imported funding', data: { documentChecklist: original } }])[0]
  assert.deepEqual(json.errors, [])
  assert.deepEqual(json.records[0].data.documentChecklist, expected)
  const server = validateRecord({ kind: 'funding', name: 'Imported funding', data: { documentChecklist: original } }, context, null, true)
  assert.deepEqual(server.data.documentChecklist, expected)
  assert.equal(evaluateDocumentChecklist(expected, [file()]).readyToSubmit, false)
})

test('invalid checklist imports fail preview instead of silently accepting a completed checkbox', () => {
  for (const item of [requirement({ done: true }), requirement({ fileIds: ['17'] }), requirement({ expectedFileName: '../../document.pdf' })]) {
    const table = parseTable(writeCsv([['kind', 'name', 'documentChecklist'], ['funding', 'Invalid fixture', JSON.stringify([item])]]))
    const row = csvSourceRows(table, suggestMapping(table.headers, 'funding', true))[0]
    assert.ok(row.errors.length)
    assert.equal(row.records[0].data.documentChecklist, undefined)
    assert.ok(jsonSourceRows([{ kind: 'funding', name: 'Invalid fixture', data: { documentChecklist: [item] } }])[0].errors.length)
  }
})

test('agent contracts and every full template expose portable checklists without private roots', () => {
  const contract = importContract({ documentRoots: { funding: '/private-root' }, documentFolders: [{ id: 9817 }], customFields: [] })
  const serialized = JSON.stringify(contract)
  assert.equal(serialized.includes('/private-root'), false)
  assert.equal(serialized.includes('9817'), false)
  assert.equal(contract.structuredFields.documentChecklist.maxItems, 100)
  assert.deepEqual(contract.structuredFields.documentChecklist.item.required, ['id', 'label'])
  assert.match(contract.structuredFields.documentChecklist.item.properties.reviewedFiles.transfer, /cleared on import/)
  for (const kind of KINDS) {
    assert.ok(contract.kinds[kind].fields.some(field => field.key === 'documentChecklist'), kind)
    const table = parseTable(importTemplate(kind, 'full'))
    assert.ok(table.headers.includes('documentChecklist'), kind)
    assert.ok(table.headers.length <= 128)
    for (const key of ['folderId', 'rootId', 'documentRoots', 'documentFolders']) assert.equal(table.headers.includes(key), false)
  }
  assert.ok(parseTable(importTemplate('funding', 'starter')).headers.includes('documentChecklist'))
  assert.match(agentInstructions(), /documentChecklist/)
})
