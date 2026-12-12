import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateDocumentChecklist, normalizeDocumentChecklist } from '../../shared/document-workspaces.js'
import { cleanDocumentSubpath, documentReadiness, documentReviewPayload, documentSize, documentUrl, fundingDocumentStarter, recordWithDocumentChecklist } from '../lib/documents/model.js'

const requirement = (overrides = {}) => ({ id: 'proposal', label: 'Signed proposal', category: 'proposal', required: true, workflowState: 'untouched', expectedFileName: 'proposal.pdf', notes: 'Check the signature.', fileIds: [17], reviewedFiles: [{ id: 17, etag: 'version-one' }], ...overrides })

test('checklist edits preserve the opening revision and unrelated work while invalidating a changed requirement review', () => {
  const record = { id: 'Example', revision: 12, name: 'Example', data: { documentChecklist: [requirement()], scheduledDates: [{ id: 'report', dueAt: '2027-06-01' }], applications: [{ id: 'first', status: 'submitted' }] } }
  const changed = recordWithDocumentChecklist(record, [requirement({ notes: 'Check both signatures.' })])
  assert.equal(changed.revision, 12)
  assert.deepEqual(changed.data.scheduledDates, record.data.scheduledDates)
  assert.deepEqual(changed.data.applications, record.data.applications)
  assert.deepEqual(changed.data.documentChecklist[0].reviewedFiles, [])
  assert.deepEqual(record.data.documentChecklist[0].reviewedFiles, [{ id: 17, etag: 'version-one' }])
  assert.equal(record.data.documentChecklist[0].notes, 'Check the signature.')
  changed.data.scheduledDates[0].dueAt = '2028-01-01'
  assert.equal(record.data.scheduledDates[0].dueAt, '2027-06-01', 'the editor never mutates the live record')
})

test('a checklist form cannot invent a review or approve a new file fingerprint', () => {
  const record = { id: 'Example', revision: 12, data: { documentChecklist: [requirement()] } }
  const updated = recordWithDocumentChecklist(record, [requirement({ reviewedFiles: [{ id: 17, etag: 'forged' }] }), requirement({ id: 'new', fileIds: [18], reviewedFiles: [{ id: 18, etag: 'forged' }] })])
  assert.deepEqual(updated.data.documentChecklist[0].reviewedFiles, [{ id: 17, etag: 'version-one' }])
  assert.deepEqual(updated.data.documentChecklist[1].reviewedFiles, [])
  const linkedDifferentFile = recordWithDocumentChecklist(record, [requirement({ fileIds: [19] })])
  assert.deepEqual(linkedDifferentFile.data.documentChecklist[0].reviewedFiles, [])
})

test('each explicit starter application has independent stable IDs and no saved approvals', () => {
  const first = normalizeDocumentChecklist(fundingDocumentStarter())
  const second = normalizeDocumentChecklist(fundingDocumentStarter())
  assert.equal(new Set([...first, ...second].map(item => item.id)).size, first.length + second.length)
  assert.ok(first.some(item => !item.required), 'reference documents need not be mandatory')
  assert.ok(first.every(item => !item.fileIds.length && !item.reviewedFiles.length))
})

test('review requests capture the displayed files and versions instead of approving later replacements', () => {
  const record = { revision: 12 }
  const row = { ...requirement(), files: [{ id: 17, name: 'proposal.pdf', etag: 'displayed-version' }, { id: 18, etag: 'displayed-appendix' }] }
  const request = documentReviewPayload(record, row, true)
  row.files[0].etag = 'changed-after-click'; record.revision = 13
  assert.deepEqual(request, { revision: 12, itemId: 'proposal', reviewed: true, expectedFiles: [{ id: 17, etag: 'displayed-version' }, { id: 18, etag: 'displayed-appendix' }] })
  assert.deepEqual(documentReviewPayload(record, row, false), { revision: 13, itemId: 'proposal', reviewed: false })
})

test('readiness labels keep missing files, unreviewed content and unknown access distinct', () => {
  const files = [{ id: 17, name: 'proposal.pdf', category: 'proposal', etag: 'version-one' }]
  assert.equal(documentReadiness(evaluateDocumentChecklist([requirement()], files)).state, 'ready')
  assert.equal(documentReadiness(evaluateDocumentChecklist([requirement()], [{ ...files[0], etag: 'changed' }])).state, 'review')
  assert.equal(documentReadiness(evaluateDocumentChecklist([requirement()], [])).state, 'missing')
  assert.equal(documentReadiness(evaluateDocumentChecklist([requirement()], files, { complete: false })).state, 'unknown')
  assert.equal(documentReadiness(evaluateDocumentChecklist([], files)).state, 'empty')
  assert.equal(documentReadiness(null, 'checking').title, 'Checking documents…')
})

test('native file links never point to a different host, executable scheme or embedded credentials', () => {
  const base = 'https://cloud.example.test/index.php/apps/vansor_relations/'
  assert.equal(documentUrl('/index.php/f/17', base), 'https://cloud.example.test/index.php/f/17')
  assert.equal(documentUrl('https://outside.example/files', base), '')
  assert.equal(documentUrl('//outside.example/files', base), '')
  assert.equal(documentUrl('javascript:alert(1)', base), '')
  assert.equal(documentUrl('https://token@cloud.example.test/f/17', base), '')
  assert.equal(documentSize(0), '0 B')
  assert.equal(documentSize(null), '')
})

test('configured paths remain relative and use the same bounds as the native Files service', () => {
  assert.equal(cleanDocumentSubpath('Document/Funding'), 'Document/Funding')
  assert.equal(cleanDocumentSubpath('Funding Notes/2027'), 'Funding Notes/2027')
  assert.equal(cleanDocumentSubpath(''), '')
  for (const invalid of ['/absolute', '../Funding', 'Funding/../Private', 'Funding//Example', 'Funding\\Example', 'Funding/ Example', 'Funding/\x7fExample', 'x'.repeat(181), Array(13).fill('folder').join('/'), Array(3).fill('x'.repeat(180)).join('/')]) {
    assert.throws(() => cleanDocumentSubpath(invalid), undefined, invalid)
  }
  assert.equal(cleanDocumentSubpath(Array(12).fill('folder').join('/')).split('/').length, 12)
})
