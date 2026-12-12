import { FilePickerClosed, getFilePickerBuilder } from '@nextcloud/dialogs'
import { api, runtime } from '../api.js'
import { positiveId } from '../integrations/transport.js'

const base = '/document-workspaces'
const recordPath = id => `${base}/records/${encodeURIComponent(id)}`

/** Notify other visible views only after the server has confirmed a Files mutation. */
async function mutate(path, options, recordId = '') {
  const result = await api(path, options)
  window.dispatchEvent(new CustomEvent('vansor-documents-changed', { detail: { recordId } }))
  return result
}

/** Standalone review cannot impersonate the user's Nextcloud Files storage. */
export const hasDocumentWorkspaces = () => runtime().mode === 'nextcloud'
export const documentWorkspaceSettings = signal => api(`${base}/settings`, { signal })
export const saveDocumentWorkspaceSettings = body => mutate(`${base}/settings`, { method: 'PUT', body })
export const previewDocumentFolders = (body, signal) => api(`${base}/settings/preview`, { method: 'POST', body, signal })
export const prepareDocumentFolders = body => mutate(`${base}/settings/prepare`, { method: 'POST', body })
export const documentMigrationStatus = () => api(`${base}/migration`)
export const previewDocumentMigration = body => api(`${base}/migration/preview`, { method: 'POST', body })
export const runDocumentMigration = body => mutate(`${base}/migration/run`, { method: 'POST', body })
export const stopDocumentMigration = body => mutate(`${base}/migration/stop`, { method: 'POST', body })
export const recordDocumentWorkspace = (id, signal) => api(recordPath(id), { signal })
export const reviewDocumentRequirement = (id, body) => mutate(`${recordPath(id)}/review`, { method: 'POST', body }, id)
export const saveDocumentBrief = (id, revision) => mutate(`${recordPath(id)}/brief`, { method: 'POST', body: { revision } }, id)
export const documentManifest = id => api(`${recordPath(id)}/manifest`)

/** Summary requests are deliberately bounded; callers should supply the displayed records. */
export function documentWorkspaceSummary(ids, signal) {
  const chosen = [...new Set(ids.filter(Boolean).map(String))]
  if (chosen.length > 50) throw new Error('Check document progress for up to 50 records at a time.')
  return api(`${base}/summary?${new URLSearchParams({ ids: chosen.join(',') })}`, { signal })
}

/** Upload one file without replacing an existing file; the caller owns the visible queue. */
export function uploadDocumentFile(id, category, file, target = {}) {
  if (!(file instanceof File)) throw new Error('Choose a file to upload.')
  if (file.size > 25 * 1024 * 1024) throw new Error('For files above 25 MiB, upload in Nextcloud Files and use “Copy from Files”.')
  const body = new FormData()
  body.append('category', category); body.append('file', file, file.name)
  if (target.checklistItemId) { body.append('checklistItemId', target.checklistItemId); body.append('revision', String(target.revision)) }
  return mutate(`${recordPath(id)}/upload`, { method: 'POST', body }, id)
}

/** Existing file selection copies into the workspace; the original is never moved. */
export const copyDocumentFile = (id, category, fileId, target = {}) => mutate(`${recordPath(id)}/copy`, { method: 'POST', body: { category, fileId: positiveId(fileId), ...target } }, id)

/** Native pickers show the current user's Files access, with folder creation disabled. */
async function pickNode(title, directory) {
  const builder = getFilePickerBuilder(title).setMultiSelect(false).allowDirectories(directory).setNoMenu(true)
    .addButton({ label: directory ? 'Use this folder' : 'Copy this file', variant: 'primary', callback() {} })
  if (directory) builder.setMimeTypeFilter(['httpd/unix-directory'])
  try {
    const nodes = await builder.build().pickNodes()
    const node = nodes[0]
    return node ? { id: positiveId(node.fileid), name: node.displayname || node.basename, path: node.path } : null
  } catch (error) { if (error instanceof FilePickerClosed) return null; throw error }
}
export const pickDocumentFolder = () => pickNode('Choose a Nextcloud folder', true)
export const pickDocumentFile = () => pickNode('Copy a file into this record', false)

/** Download an authenticated manifest without exposing a token in a link. */
export async function downloadDocumentManifest(id) {
  const manifest = await documentManifest(id)
  const url = URL.createObjectURL(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = `document-workspace-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`
  anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
