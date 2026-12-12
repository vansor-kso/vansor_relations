import { api } from '../api.js'
import { nativeFetch, sameOriginUrl } from './transport.js'
import { readMailAccounts, readMailMessage, readMailPage, verifyMailAccess } from './mail-reader.js'

/** Read only documented Mail OCS routes, using the current browser session and no proxy credentials. */
async function mailRequest(value, signal) {
  const url = sameOriginUrl(value)
  if (!/\/ocs\/v2\.php\/apps\/mail\/(?:account\/list|message\/[1-9][0-9]*|ocs\/mailboxes(?:\/[1-9][0-9]*\/messages)?)$/.test(url.pathname)) {
    throw new Error('The Mail integration requested an unsupported public endpoint.')
  }
  url.searchParams.set('format', 'json')
  const response = await nativeFetch(url.href, { method: 'GET', signal, headers: { Accept: 'application/json', 'OCS-APIRequest': 'true' } })
  if (!response.ok) throw new Error(`Mail could not be read (${response.status}). Open Mail to synchronize your account, then retry.`)
  const body = await response.json()
  const statuses = response.status === 206 ? [100, 200, 206] : [100, 200]
  if (!body.ocs || !statuses.includes(Number(body.ocs.meta?.statuscode))) throw new Error('Mail could not complete the request. Open Mail and retry.')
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

/** Re-fetch record authorization on every read. Never send a message ID or body to the workspace. */
export async function checkRecordMail(previous, messages, signal, readBody = false) {
  const query = new URLSearchParams({ limit: '25', direction: previous.direction })
  if (previous.accountId) query.set('accountId', previous.accountId)
  const plan = await api(`/integrations/records/${encodeURIComponent(previous.recordId)}/mail?${query}`, { signal })
  if (!readBody) return verifyMailAccess(plan, previous, messages, mailRequest, signal)
  const result = await readMailMessage(plan, previous, messages[0], mailRequest, signal)
  if (result.notice) return result
  // A template's contents are inert. Never attach the fragment, render HTML or load remote media.
  const template = document.createElement('template')
  template.innerHTML = result.body
  const fragment = template.content
  fragment.querySelectorAll('script,style,title,head,iframe,object,embed,svg,template,noscript,[hidden]').forEach(node => node.remove())
  fragment.querySelectorAll('br,p,div,li,tr,blockquote,h1,h2,h3,h4,h5,h6').forEach(node => node.after('\n'))
  fragment.querySelectorAll('td,th').forEach(node => node.after(' '))
  const text = fragment.textContent.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\n{3,}/g, '\n\n').trim()
  return text ? { text } : { notice: 'This email has no readable text. Open the original in Mail.' }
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
