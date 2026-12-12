import assert from 'node:assert/strict'
import test from 'node:test'
import { DOCUMENT_WORKFLOW_STATES, evaluateDocumentChecklist, normalizeDocumentChecklist, reconcileDocumentChecklist } from '../../shared/document-workspaces.js'
import { validateRecord } from '../../review/validation.js'
import { recordWithDocumentWorkflow } from '../lib/documents/model.js'
import { csvSourceRows, jsonSourceRows, suggestMapping } from '../lib/import/records.js'
import { parseTable, writeCsv } from '../lib/import/csv.js'
import { importContract } from '../lib/import/contract.js'

const requirement = values => ({ id: 'proposal', label: 'Final proposal', expectedFileName: 'proposal.pdf', ...values })
const file = { id: 17, name: 'proposal.pdf', category: 'proposal', etag: 'version-one' }
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }

test('legacy requirements default to untouched and explicit states have four accessible labels and colors', () => {
  assert.equal(normalizeDocumentChecklist([requirement()])[0].workflowState, 'untouched')
  assert.deepEqual(Object.keys(DOCUMENT_WORKFLOW_STATES), ['untouched', 'underway', 'done', 'blocked'])
  assert.deepEqual(Object.values(DOCUMENT_WORKFLOW_STATES).map(state => state.color), ['white', 'yellow', 'green', 'red'])
  assert.deepEqual(Object.values(DOCUMENT_WORKFLOW_STATES).map(state => state.label), ['Not started', 'Underway', 'Done', 'Cannot be done'])
  for (const [workflowState, presentation] of Object.entries(DOCUMENT_WORKFLOW_STATES)) {
    assert.ok(presentation.label)
    const input = [requirement({ workflowState })]
    assert.equal(normalizeDocumentChecklist(input)[0].workflowState, workflowState)
    assert.equal(input[0].workflowState, workflowState)
  }
})

test('invalid states fail both shared and canonical API validation with a useful field path', () => {
  for (const workflowState of [null, true, 1, [], {}, '', 'reviewed', 'green', 'Done', '__proto__']) {
    assert.throws(() => normalizeDocumentChecklist([requirement({ workflowState })]), error => error.field === 'documentChecklist.0.workflowState')
    assert.throws(() => validateRecord({ kind: 'funding', name: 'Example fund', data: { documentChecklist: [requirement({ workflowState })] } }, context))
  }
})

test('preparation state cannot manufacture file presence or current-version review', () => {
  for (const workflowState of Object.keys(DOCUMENT_WORKFLOW_STATES)) {
    const item = requirement({ workflowState })
    const missing = evaluateDocumentChecklist([item], [])
    assert.equal(missing.rows[0].workflowState, workflowState)
    assert.equal(missing.rows[0].status, 'missing')
    assert.equal(missing.readyToSubmit, false)
    const present = evaluateDocumentChecklist([item], [file])
    assert.equal(present.rows[0].workflowState, workflowState)
    assert.equal(present.rows[0].status, 'present')
    assert.equal(present.reviewedRequired, 0)
    assert.equal(present.readyToSubmit, false)
    const unavailable = evaluateDocumentChecklist([item], [file], { accessible: false })
    assert.equal(unavailable.rows[0].workflowState, workflowState)
    assert.equal(unavailable.rows[0].status, 'unknown')
    assert.deepEqual(unavailable.rows[0].files, [])
  }
})

test('workflow-only changes preserve stable IDs, review proofs, record revision and unrelated details', () => {
  const proofs = [{ id: 17, etag: 'version-one' }]
  const checklist = [requirement({ workflowState: 'underway', reviewedFiles: proofs }), requirement({ id: 'budget', workflowState: 'blocked' })]
  const record = { id: 'fund', revision: 12, kind: 'funding', name: 'Example fund', data: { documentChecklist: checklist, description: 'Retain this note', scheduledDates: [{ id: 'internal-review', label: 'Internal review', dueAt: '2027-01-15' }] } }
  const before = structuredClone(record)
  const changed = recordWithDocumentWorkflow(record, 'proposal', 'done')
  assert.equal(changed.revision, 12)
  assert.equal(changed.data.documentChecklist[0].workflowState, 'done')
  assert.deepEqual(changed.data.documentChecklist[0].reviewedFiles, proofs)
  assert.equal(changed.data.documentChecklist[1].workflowState, 'blocked')
  assert.deepEqual(changed.data.scheduledDates, before.data.scheduledDates)
  assert.equal(changed.data.description, 'Retain this note')
  assert.deepEqual(record, before)
  const saved = reconcileDocumentChecklist(changed.data.documentChecklist, checklist)
  assert.deepEqual(saved[0].reviewedFiles, proofs)
  assert.equal(evaluateDocumentChecklist([saved[0]], [file]).readyToSubmit, true)
  assert.equal(evaluateDocumentChecklist([saved[0]], [{ ...file, etag: 'changed' }]).readyToSubmit, false)
  assert.throws(() => recordWithDocumentWorkflow(record, 'deleted', 'done'), /Refresh the record/)
})

test('CSV, JSON and API imports preserve preparation progress while clearing server-local evidence', () => {
  for (const workflowState of Object.keys(DOCUMENT_WORKFLOW_STATES)) {
    const original = [requirement({ workflowState, fileIds: [17], reviewedFiles: [{ id: 17, etag: 'version-one' }] })]
    const table = parseTable(writeCsv([['kind', 'name', 'documentChecklist'], ['funding', 'Example imported fund', JSON.stringify(original)]]))
    const csv = csvSourceRows(table, suggestMapping(table.headers, 'funding', true))[0]
    const json = jsonSourceRows([{ kind: 'funding', name: 'Example imported fund', data: { documentChecklist: original } }])[0]
    assert.deepEqual(csv.errors, [])
    assert.deepEqual(json.errors, [])
    const api = validateRecord({ kind: 'funding', name: 'Example imported fund', data: { documentChecklist: original } }, context, null, true)
    for (const record of [csv.records[0], json.records[0], api]) {
      assert.equal(record.data.documentChecklist[0].workflowState, workflowState)
      assert.deepEqual(record.data.documentChecklist[0].fileIds, [])
      assert.deepEqual(record.data.documentChecklist[0].reviewedFiles, [])
      assert.equal(evaluateDocumentChecklist(record.data.documentChecklist, [file]).readyToSubmit, false)
    }
  }
})

test('the installed import contract exposes the same preparation states and independent evidence meaning', () => {
  const field = importContract().structuredFields.documentChecklist.item.properties.workflowState
  assert.deepEqual(field.enum, Object.keys(DOCUMENT_WORKFLOW_STATES))
  assert.equal(field.default, 'untouched')
  assert.match(field.help, /Does not establish Files presence, review, approval or submission/)
})
