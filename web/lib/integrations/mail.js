import { api } from '../api.js'
import { nativeFetch, sameOriginUrl } from './transport.js'
import { readMailAccounts, readMailPage } from './mail-reader.js'

/** Read only documented Mail OCS routes, using the current browser session and no proxy credentials. */
async function mailRequest(value, signal) {
  const url = sameOriginUrl(value)
  if (!/\/ocs\/v2\.php\/apps\/mail\/(?:account\/list|ocs\/mailboxes(?:\/[1-9][0-9]*\/messages)?)$/.test(url.pathname)) {
    throw new Error('The Mail integration requested an unsupported public endpoint.')
  }
  url.searchParams.set('format', 'json')
  const response = await nativeFetch(url.href, { method: 'GET', signal, headers: { Accept: 'application/json', 'OCS-APIRequest': 'true' } })
  if (!response.ok) throw new Error(`Mail could not be read (${response.status}). Open Mail to synchronize your account, then retry.`)
  const body = await response.json()
  if (!body.ocs || ![100, 200].includes(Number(body.ocs.meta?.statuscode))) throw new Error('Mail could not complete the request. Open Mail and retry.')
  return body.ocs.data
}

/** Discover own accounts via the public API without copying private mailbox content into Relations. */
export async function mailStatus(signal, onCapabilities) {
  const plan = await api('/integrations/mail/status', { signal })
  signal?.throwIfAborted()
  // Keep the native repair/setup links usable if the subsequent own-account read fails.
  onCapabilities?.(plan)
  return readMailAccounts(plan, mailRequest, signal)
}

/** Check record permission every round, then use Mail's independent authenticated public API. */
export async function recordMail(recordId, { cursor, accountId, direction = 'both', signal } = {}) {
  const query = new URLSearchParams({ limit: '25', direction })
  if (accountId) query.set('accountId', accountId)
  const plan = await api(`/integrations/records/${encodeURIComponent(recordId)}/mail?${query}`, { signal })
  return readMailPage(plan, mailRequest, { cursor, signal })
}

/** Only open links that the Mail adapter resolves on this Nextcloud server. */
export function mailUrl(value) {
  try { return value ? sameOriginUrl(value).href : '' } catch { return '' }
}

/** Plain labels keep envelope content safe; message HTML stays inside Nextcloud Mail. */
export function mailAddressLabel(values = []) {
  return values.map(value => value.name ? `${value.name} <${value.email}>` : value.email).filter(Boolean).join(', ')
}

export const MAIL_STATE_LABELS = {
  'not-installed': 'Nextcloud Mail is not available for your account. Ask a Nextcloud administrator to enable Mail.',
  'no-accounts': 'Connect an email account in Nextcloud Mail to see related messages here.',
  'unsupported-version': 'Related emails require Mail 5.13.5 or later 5.x with its public OCS API. Open Mail to read your messages.',
  'nextcloud-required': 'Matching emails are available when this app runs inside Nextcloud with Mail enabled.',
  unavailable: 'Mail could not be checked. Try again, or open Nextcloud Mail.',
  disabled: 'Email tracking is paused for this record. Your matching rules are kept.',
  'no-rules': 'Add a contact email, extra email address or domain to show related messages.',
}
