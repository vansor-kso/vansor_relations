import { runtime } from './api.js'
import { nativeFetch } from './integrations/transport.js'

const APP_ID = 'vansor_relations'
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/

/** Preserve Nextcloud's installation prefix and optional index.php front controller. */
export function appUpdateUrls(config = runtime(), location = window.location) {
  if (config.mode !== 'nextcloud') return null
  const base = new URL(config.apiBase, location.href)
  if (base.origin !== location.origin || !['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('App updates must use your current Nextcloud server.')
  }
  const match = base.pathname.match(/^(.*)\/apps\/vansor_relations\/api\/v1\/?$/)
  if (!match) throw new Error('Open Relations inside Nextcloud to check app updates.')
  const prefix = match[1]
  const webroot = prefix.replace(/\/index\.php$/, '')
  return {
    manage: `${base.origin}${prefix}/settings/apps/installed/${APP_ID}`,
    catalogue: `${base.origin}${webroot}/ocs/v2.php/apps/appstore/api/v1/apps?format=json`,
  }
}

/** Retain only this app's update result, never the rest of the server's app catalogue. */
export function parseAppUpdate(body) {
  if (!body?.ocs || ![100, 200].includes(Number(body.ocs.meta?.statuscode)) || !Array.isArray(body.ocs.data)) {
    throw new Error('Nextcloud could not return its app catalogue. Open the Apps screen and try again.')
  }
  const app = body.ocs.data.find(item => item?.id === APP_ID)
  if (!app || app.installed !== true || typeof app.version !== 'string' || !VERSION_PATTERN.test(app.version)) {
    throw new Error('The installed Relations version could not be verified. Open its Apps screen.')
  }
  const update = typeof app.update === 'string' ? app.update.trim() : ''
  if (update && !VERSION_PATTERN.test(update)) throw new Error('Nextcloud returned an unrecognized update version. Open its Apps screen.')
  return {
    installedVersion: app.version,
    availableVersion: update || null,
    checkedAt: new Date().toISOString(),
  }
}

/** Read the official Nextcloud 35 administration API; installing stays in Nextcloud's secure UI. */
export async function checkAppUpdate({ isAdmin, signal, config = runtime() } = {}) {
  if (isAdmin !== true) throw new Error('A Nextcloud administrator can check and install app updates.')
  const urls = appUpdateUrls(config)
  if (!urls) throw new Error('Open Relations inside Nextcloud to check app updates.')
  const response = await nativeFetch(urls.catalogue, {
    method: 'GET', signal,
    headers: { Accept: 'application/json', 'OCS-APIRequest': 'true' },
  })
  if (!response.ok) {
    if ([401, 403].includes(response.status)) throw new Error('Nextcloud administrator access is required. Open the Apps screen to sign in or confirm access.')
    throw new Error(`Nextcloud could not check for app updates (${response.status}). Open the Apps screen and try again.`)
  }
  const body = await response.json()
  signal?.throwIfAborted()
  return parseAppUpdate(body)
}
