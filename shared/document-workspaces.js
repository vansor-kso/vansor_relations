/** Canonical sections share one Files root even when records appear in several views. */
export const DOCUMENT_SECTIONS = Object.freeze({
  funding: { label: 'Funding', kinds: ['funding'] },
  stakeholders: { label: 'Stakeholders', kinds: ['organization', 'person', 'site', 'relationship'] },
  products: { label: 'Products & ideas', kinds: ['initiative'] },
  work: { label: 'Work', kinds: ['task', 'interaction', 'opportunity', 'project', 'agreement', 'document', 'view', 'feedback'] },
})

/** Folder names are stable; translated labels must never rename existing folders. */
export const DOCUMENT_CATEGORIES = Object.freeze({
  supporting: { label: 'Supporting documents', folderName: 'SUPPORTING_DOCUMENTS' },
  background: { label: 'Background documents', folderName: 'BACKGROUND_DOCUMENTS' },
  proposal: { label: 'Proposal & appendix', folderName: 'PROPOSAL_AND_APPENDIX' },
})

export const DOCUMENT_CHECKLIST_LIMIT = 100
export const DOCUMENT_FILE_LIMIT = 20
/** Preparation is entered explicitly and never inferred from Files or review evidence. */
export const DOCUMENT_WORKFLOW_STATES = Object.freeze({
  untouched: { label: 'Not started', color: 'white' },
  underway: { label: 'Underway', color: 'yellow' },
  done: { label: 'Done', color: 'green' },
  blocked: { label: 'Cannot be done', color: 'red' },
})
const fields = ['id', 'label', 'category', 'required', 'workflowState', 'expectedFileName', 'notes', 'fileIds', 'reviewedFiles']
const controlCharacters = /[\u0000-\u001f\u007f]/u

/** Resolve a record kind, not a navigation view, to its document section. */
export function documentSection(kind) {
  return Object.entries(DOCUMENT_SECTIONS).find(([, section]) => section.kinds.includes(kind))?.[0] || 'work'
}

/** Include a machine-readable field path without depending on an HTTP transport. */
function fail(field, message) {
  const error = new Error(message)
  error.field = field
  throw error
}

function object(value, allowed, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    fail(path, 'Use only the supported fields for this entry.')
  }
}

function list(value, limit, path) {
  if (!Array.isArray(value) || value.length > limit) fail(path, `Use a list of at most ${limit} entries.`)
  return value
}

function text(value, path, maximum, required = false) {
  if (typeof value !== 'string' || /\p{Surrogate}/u.test(value) || [...value].length > maximum || value.includes('\0')) {
    fail(path, `Enter text of at most ${maximum} characters.`)
  }
  const result = value.trim()
  if (required && !result) fail(path, 'Give this entry a name.')
  return result
}

function fileId(value, path) {
  if (!Number.isSafeInteger(value) || value <= 0) fail(path, 'Use a positive Nextcloud file ID, not a path or URL.')
  return value
}

/** Keep requirements separate from file presence and version-specific human review. */
export function normalizeDocumentChecklist(value) {
  if (value == null) return []
  const seen = new Set()
  return list(value, DOCUMENT_CHECKLIST_LIMIT, 'documentChecklist').map((input, index) => {
    const path = `documentChecklist.${index}`
    object(input, fields, path)
    const id = input.id
    if (typeof id !== 'string' || !id || id.length > 80 || /[^A-Za-z0-9_-]/u.test(id) || seen.has(id)) {
      fail(`${path}.id`, 'Use a unique identifier of at most 80 letters, digits, hyphens or underscores.')
    }
    seen.add(id)
    const category = input.category ?? 'proposal'
    if (typeof category !== 'string' || !Object.hasOwn(DOCUMENT_CATEGORIES, category)) fail(`${path}.category`, 'Choose supporting, background or proposal.')
    const required = input.required ?? true
    if (typeof required !== 'boolean') fail(`${path}.required`, 'Required must be true or false.')
    const workflowState = input.workflowState === undefined ? 'untouched' : input.workflowState
    if (typeof workflowState !== 'string' || !Object.hasOwn(DOCUMENT_WORKFLOW_STATES, workflowState)) {
      fail(`${path}.workflowState`, 'Choose untouched, underway, done or blocked for preparation progress.')
    }
    const expectedFileName = text(input.expectedFileName ?? '', `${path}.expectedFileName`, 240)
    if (expectedFileName && (/[\\/*?]/u.test(expectedFileName) || controlCharacters.test(expectedFileName) || ['.', '..'].includes(expectedFileName))) {
      fail(`${path}.expectedFileName`, 'Use one exact filename without paths, wildcards or control characters.')
    }
    const fileIds = list(input.fileIds ?? [], DOCUMENT_FILE_LIMIT, `${path}.fileIds`).map((id, fileIndex) => fileId(id, `${path}.fileIds.${fileIndex}`))
    if (new Set(fileIds).size !== fileIds.length) fail(`${path}.fileIds`, 'Each file ID must appear only once in this requirement.')
    const reviewedIds = new Set()
    const reviewedFiles = list(input.reviewedFiles ?? [], DOCUMENT_FILE_LIMIT, `${path}.reviewedFiles`).map((review, reviewIndex) => {
      const reviewPath = `${path}.reviewedFiles.${reviewIndex}`
      object(review, ['id', 'etag'], reviewPath)
      const id = fileId(review.id, `${reviewPath}.id`)
      if (reviewedIds.has(id)) fail(`${reviewPath}.id`, 'Review each file ID only once in this requirement.')
      reviewedIds.add(id)
      const etag = text(review.etag, `${reviewPath}.etag`, 200, true)
      if (controlCharacters.test(etag)) fail(`${reviewPath}.etag`, 'Use the current file version without control characters.')
      return { id, etag }
    })
    return { id, label: text(input.label, `${path}.label`, 180, true), category, required, workflowState, expectedFileName,
      notes: text(input.notes ?? '', `${path}.notes`, 4000), fileIds, reviewedFiles }
  })
}

/** File identities and review evidence are valid only on their original server. */
export function forImportDocumentChecklist(value) {
  return normalizeDocumentChecklist(value).map(item => ({ ...item, fileIds: [], reviewedFiles: [] }))
}

/** Review covers the instructions and selected files; presentation-only ordering is irrelevant. */
export function documentChecklistReviewScope(item) {
  return JSON.stringify([item.label.trim(), item.category, item.required, item.expectedFileName.trim().toLowerCase(),
    item.notes.trim(), [...item.fileIds].sort((a, b) => a - b)])
}

/**
 * Enforce fresh review after a requirement changes, including direct API edits.
 * Same-scope updates may set or clear proofs through the explicit review operation.
 * New records and newly added requirements have no inherited human review.
 */
export function reconcileDocumentChecklist(value, previousValue = []) {
  const previous = new Map(normalizeDocumentChecklist(previousValue).map(item => [item.id, item]))
  return normalizeDocumentChecklist(value).map(item => {
    const saved = previous.get(item.id)
    return { ...item, reviewedFiles: saved && documentChecklistReviewScope(saved) === documentChecklistReviewScope(item) ? item.reviewedFiles : [] }
  })
}

/**
 * Evaluate a current, complete Files listing without inferring approval from an upload.
 * Explicit IDs take precedence over a name; all IDs must exist in the chosen category.
 * Unknown access or a truncated listing cannot prove absence, presence or readiness.
 */
export function evaluateDocumentChecklist(checklist, files = [], { accessible = true, complete = true } = {}) {
  const items = normalizeDocumentChecklist(checklist)
  const known = accessible === true && complete === true
  const categories = new Map(Object.keys(DOCUMENT_CATEGORIES).map(category => [category, new Map()]))
  if (known) for (const file of files) {
    if (!file || !Number.isSafeInteger(file.id) || file.id <= 0 || typeof file.name !== 'string'
      || file.type === 'folder' || file.mimeType === 'httpd/unix-directory' || !categories.has(file.category)) continue
    // Never count the same Files node twice if a listing repeats it.
    if (!categories.get(file.category).has(file.id)) categories.get(file.category).set(file.id, { ...file })
  }
  const rows = items.map(item => {
    const categoryFiles = categories.get(item.category)
    const linked = Boolean(item.fileIds.length || item.expectedFileName)
    const matchedFiles = !known ? [] : item.fileIds.length
      ? item.fileIds.map(id => categoryFiles.get(id)).filter(Boolean)
      : item.expectedFileName ? [...categoryFiles.values()].filter(file => file.name.toLowerCase() === item.expectedFileName.toLowerCase()) : []
    const missingFileIds = known ? item.fileIds.filter(id => !categoryFiles.has(id)) : []
    const present = known ? linked && matchedFiles.length > 0 && missingFileIds.length === 0 : null
    const reviewed = known ? present && matchedFiles.every(file => typeof file.etag === 'string' && file.etag !== ''
      && item.reviewedFiles.some(review => review.id === file.id && review.etag === file.etag)) : null
    const status = !known ? 'unknown' : !linked ? 'unlinked' : !present ? 'missing' : reviewed ? 'reviewed' : 'present'
    return { ...item, files: matchedFiles, matchedFiles, missingFileIds, present, reviewed, status }
  })
  const requiredRows = rows.filter(row => row.required)
  const requiredTotal = requiredRows.length
  const presentRequired = known ? requiredRows.filter(row => row.present).length : null
  const reviewedRequired = known ? requiredRows.filter(row => row.reviewed).length : null
  return {
    total: rows.length, known, accessible: accessible === true, complete: complete === true,
    requiredTotal, presentRequired, reviewedRequired,
    percentPresent: known && requiredTotal ? Math.round(presentRequired / requiredTotal * 100) : null,
    percentReviewed: known && requiredTotal ? Math.round(reviewedRequired / requiredTotal * 100) : null,
    readyForReview: known && requiredTotal > 0 && presentRequired === requiredTotal,
    readyToSubmit: known && requiredTotal > 0 && reviewedRequired === requiredTotal,
    missing: known ? requiredRows.filter(row => !row.present) : [],
    unreviewed: known ? requiredRows.filter(row => row.present && !row.reviewed) : [],
    rows,
  }
}
