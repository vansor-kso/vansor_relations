import { DOCUMENT_CATEGORIES, normalizeDocumentChecklist } from '../../../shared/document-workspaces.js'

export const documentCategories = Object.entries(DOCUMENT_CATEGORIES).map(([key, value]) => ({ key, ...value }))
export const DOCUMENT_STATUS_LABELS = { unlinked: 'Choose a file', missing: 'Missing', present: 'Needs review', reviewed: 'Reviewed', unknown: 'Not checked' }

/** Give each requirement a durable identity, independent of its position or label. */
export function newDocumentRequirement(values = {}) {
  return { id: globalThis.crypto?.randomUUID?.() || `document-${Date.now()}-${Math.random().toString(36).slice(2)}`, label: '', category: 'proposal', required: true, workflowState: 'untouched', expectedFileName: '', notes: '', fileIds: [], reviewedFiles: [], ...values }
}

/** Starter filenames are editable suggestions; applying this template is always explicit. */
export function fundingDocumentStarter() {
  return [
    newDocumentRequirement({ label: 'Programme guidelines', category: 'background', expectedFileName: 'programme-guidelines.pdf', required: false }),
    newDocumentRequirement({ label: 'Eligibility evidence', category: 'supporting', expectedFileName: 'eligibility-evidence.pdf' }),
    newDocumentRequirement({ label: 'Proposal', expectedFileName: 'proposal.pdf' }),
    newDocumentRequirement({ label: 'Budget', expectedFileName: 'budget.xlsx' }),
  ]
}

/** A changed requirement needs a fresh review; labels and instructions are part of it. */
function reviewScope(item) {
  return JSON.stringify([item.label.trim(), item.category, item.required, item.expectedFileName.trim().toLowerCase(), item.notes.trim(), [...item.fileIds].sort((a, b) => a - b)])
}

/** Preserve the editor's opening revision and never manufacture a human review in a form. */
export function recordWithDocumentChecklist(record, items) {
  const updated = JSON.parse(JSON.stringify(record))
  const previous = new Map(normalizeDocumentChecklist(record.data?.documentChecklist || []).map(item => [item.id, item]))
  const checklist = normalizeDocumentChecklist(items).map(item => {
    const saved = previous.get(item.id)
    return { ...item, reviewedFiles: saved && reviewScope(saved) === reviewScope(item) ? saved.reviewedFiles : [] }
  })
  updated.data = { ...updated.data, documentChecklist: checklist }
  return updated
}

/** Change one requirement's preparation state, retaining the current record revision and proofs. */
export function recordWithDocumentWorkflow(record, itemId, workflowState) {
  const checklist = normalizeDocumentChecklist(record.data?.documentChecklist || [])
  if (!checklist.some(item => item.id === itemId)) throw new Error('This requirement has changed. Refresh the record before updating its progress.')
  return recordWithDocumentChecklist(record, checklist.map(item => item.id === itemId ? { ...item, workflowState } : item))
}

/** Review exactly the versions shown to the user; the server rejects changed live files. */
export function documentReviewPayload(record, item, reviewed) {
  return { revision: record.revision, itemId: item.id, reviewed,
    ...(reviewed ? { expectedFiles: (item.files || []).map(({ id, etag }) => ({ id, etag })) } : {}) }
}

/** Nextcloud file links must remain on the host that supplied the authenticated API. */
export function documentUrl(value, base = globalThis.window?.location?.href) {
  if (!value || !base) return ''
  try {
    const url = new URL(value, base); const origin = new URL(base).origin
    return ['https:', 'http:'].includes(url.protocol) && url.origin === origin && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

/** Unknown file sizes remain unknown; zero-byte files are valid and visible. */
export function documentSize(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}

/** Distinguish presence, human review and unknown state instead of claiming upload means done. */
export function documentReadiness(progress, status = '') {
  if (status === 'checking') return { state: 'unknown', title: 'Checking documents…', detail: 'Reading the current folder contents.' }
  if (status === 'not-configured') return { state: 'setup', title: 'Choose a folder', detail: 'Connect this section to Nextcloud Files in Settings.' }
  if (!progress?.known) return { state: 'unknown', title: 'Not checked', detail: 'Refresh to check the files you can access.' }
  if (!progress.requiredTotal) return { state: 'empty', title: 'No required checklist', detail: 'Add required documents to track preparation.' }
  if (progress.readyToSubmit) return { state: 'ready', title: 'Required documents reviewed', detail: 'The current versions of all required files have been reviewed.' }
  if (progress.readyForReview) return { state: 'review', title: 'Ready for document review', detail: 'All required files are present. Open them and mark each as reviewed.' }
  const missing = progress.requiredTotal - progress.presentRequired
  return { state: 'missing', title: `${missing} required ${missing === 1 ? 'document missing' : 'documents missing'}`, detail: 'Add the missing files, then review their contents.' }
}

/** Keep optional subfolders relative to a chosen, existing Nextcloud folder. */
export function cleanDocumentSubpath(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (text.startsWith('/') || text.includes('\\') || /[\u0000-\u001f\u007f]/.test(text)) throw new Error('Use a relative folder path, such as Document/Funding.')
  const parts = text.split('/')
  if (parts.some(part => !part || part !== part.trim() || part === '.' || part === '..' || [...part].length > 180)) throw new Error('Use folder names of up to 180 characters, separated by /, without empty names, surrounding spaces or ..')
  if ([...text].length > 500) throw new Error('Use a subfolder path of at most 500 characters.')
  if (parts.length > 12) throw new Error('Use at most 12 folder levels.')
  return text
}

/** Preview only; the server decides collision-safe names when the first write happens. */
export function documentPathPreview(root, subpath = '', item = '[record name]') {
  return `${String(root?.path || root?.name || '').replace(/\/$/, '')}/${subpath ? `${subpath}/` : ''}${item}`
}
