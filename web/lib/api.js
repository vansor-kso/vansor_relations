/** Same API contract for a Nextcloud session and the private review service. */
export const runtime = () => window.VANSOR_CONFIG || { apiBase: '/api/v1', mode: 'review' }
let workspaceId = ''
export function setWorkspace(id) { workspaceId = id || '' }

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

/** Fetch JSON with session credentials, CSRF token and workspace context. */
export async function api(path, options = {}) {
  const config = runtime()
  const headers = { Accept: 'application/json', ...options.headers }
  const multipart = typeof FormData !== 'undefined' && options.body instanceof FormData
  const token = config.requestToken || document.head?.dataset.requesttoken || window.OC?.requestToken
  if (token) headers.requesttoken = token
  if (workspaceId) headers['X-Vansor-Workspace'] = workspaceId
  if (options.body !== undefined && !multipart) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${config.apiBase || '/api/v1'}${path}`, {
    ...options, headers, credentials: 'same-origin', cache: 'no-store',
    body: options.body === undefined ? undefined : multipart ? options.body : JSON.stringify(options.body),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new ApiError(body.error?.message || `Request failed (${response.status}).`, response.status, body.error?.details)
  }
  return response.status === 204 ? {} : response.json()
}

/** Download an authorized export; never bypass the API's permission checks. */
export async function downloadExport(format) {
  const config = runtime()
  const headers = workspaceId ? { 'X-Vansor-Workspace': workspaceId } : {}
  const token = config.requestToken || document.head?.dataset.requesttoken || window.OC?.requestToken
  if (token) headers.requesttoken = token
  const response = await fetch(`${config.apiBase || '/api/v1'}/export?format=${format}`, { credentials: 'same-origin', headers })
  if (!response.ok) throw new ApiError('The export could not be downloaded.', response.status)
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = `vansor-relations-${new Date().toISOString().slice(0, 10)}.${format}`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
