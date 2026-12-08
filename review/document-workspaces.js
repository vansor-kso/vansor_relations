import { ApiError, requireThat } from './errors.js'
import { documentSection } from '../shared/document-workspaces.js'

/** A standalone review has no Nextcloud Files tree; report that without mock writes. */
export async function documentWorkspaceResponse(path, method, repo, searchParams) {
  if (!path.startsWith('/document-workspaces/')) return null
  if (method !== 'GET') throw new ApiError(503, 'nextcloud_required', 'Open Relations inside Nextcloud to connect folders or manage documents.')
  const unavailable = { status: 'nextcloud-required', configured: false, initialized: false, accessible: false, complete: false,
    progress: null, reason: 'Connect document folders inside the native Nextcloud app.', checkedAt: new Date().toISOString() }
  if (path === '/document-workspaces/settings') return { ...unavailable, revision: 0, sections: {} }
  if (path === '/document-workspaces/summary') {
    const ids = [...new Set((searchParams.get('ids') || '').split(',').filter(Boolean))]
    requireThat(ids.length <= 50, 422, 'validation', 'Check at most 50 records at a time.')
    const records = await Promise.all(ids.map(id => repo.get(id)))
    return { items: records.map(record => ({ ...unavailable, recordId: record.id, recordRevision: record.revision, section: documentSection(record.kind) })), checkedAt: unavailable.checkedAt }
  }
  const recordPath = path.match(/^\/document-workspaces\/records\/([a-zA-Z0-9_-]+)(\/manifest)?$/)
  if (!recordPath) return null
  const record = await repo.get(recordPath[1])
  return { ...unavailable, recordId: record.id, recordRevision: record.revision, section: documentSection(record.kind), folder: null, categories: [], files: [] }
}
