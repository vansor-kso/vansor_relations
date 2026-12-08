import { getCurrentUser } from '@nextcloud/auth'
import { generateRemoteUrl } from '@nextcloud/router'
import { api } from '../api.js'
import { deckRequest, getDeckBoard, getDeckStacks } from './deck.js'
import { nativeFetch, positiveId, sameOriginUrl } from './transport.js'

/** Creation accepts a short display name, never executable markup or credentials. */
function displayName(value) {
  const name = String(value ?? '').trim()
  if (!name || name.length > 255 || /[\x00-\x1f\x7f]/.test(name)) throw new Error('Enter a name between 1 and 255 characters, on one line.')
  return name
}

/** Read the principal-scoped writable calendar list; an invalid response is not an empty list. */
export async function writableCalendars(signal) {
  const result = await api('/integrations/calendars', { signal })
  if (!Array.isArray(result.items)) throw new Error('Calendar returned an unreadable list. Refresh and try again.')
  return result.items.filter(item => item.writable === true)
}

/** Retain this identity after a lost response so checking creation cannot make a second calendar. */
export function newCalendarAttempt(name) {
  return { title: displayName(name), uri: `relations-${crypto.randomUUID()}` }
}

/** Create one personal CalDAV collection, then discover its actual writable key. No sharing or events are added. */
export async function createPersonalCalendar(attempt, signal) {
  if (!/^relations-[a-f0-9-]{36}$/.test(attempt?.uri || '')) throw new Error('The Calendar creation identity is invalid. Reload Settings.')
  const title = displayName(attempt.title)
  const user = getCurrentUser()
  if (!user?.uid || ['.', '..'].includes(user.uid)) throw new Error('Sign in to Nextcloud again before creating a calendar.')
  const find = rows => rows.find(item => item.uri === attempt.uri && !item.shared)
  const existing = find(await writableCalendars(signal))
  if (existing) return existing
  const base = sameOriginUrl(generateRemoteUrl('dav')).href.replace(/\/$/, '')
  const url = `${base}/calendars/${encodeURIComponent(user.uid)}/${encodeURIComponent(attempt.uri)}/`
  const escapeXml = value => value.replace(/[<>&"']/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[character])
  const response = await nativeFetch(url, { signal, method: 'MKCALENDAR', headers: { 'Content-Type': 'application/xml; charset=utf-8', 'If-None-Match': '*' },
    body: `<?xml version="1.0" encoding="UTF-8"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:set><d:prop><d:displayname>${escapeXml(title)}</d:displayname><a:calendar-color>#0082c9</a:calendar-color><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>`,
  })
  // An existing collection is never overwritten. Re-discovery also recovers a lost first response.
  if (!response.ok && ![405, 412].includes(response.status)) throw new Error(`Calendar creation could not be confirmed (${response.status}). Check Calendar access, then use “Check creation”.`)
  const created = find(await writableCalendars(signal))
  if (!created) throw new Error('The calendar could not yet be confirmed. Use “Check creation” to find this same calendar safely.')
  return created
}

/** Deck's public permission flags decide whether a board can receive cards. */
export function writableDeckBoard(board) {
  return Boolean(board && !board.deletedAt && !board.archived && board.permissions?.PERMISSION_EDIT === true)
}

/** List creation requires manage permission, which is separate from permission to edit cards. */
export function manageableDeckBoard(board) {
  return writableDeckBoard(board) && board.permissions?.PERMISSION_MANAGE === true
}

/** Create a board owned by the current user through Deck's public API; no ACLs are added. */
export async function createPersonalDeckBoard(title, signal) {
  const name = displayName(title)
  const created = await deckRequest('/boards', { signal, method: 'POST', body: { title: name, color: '0082c9' } })
  const board = await getDeckBoard(positiveId(created.id), signal)
  if (!manageableDeckBoard(board) || board.owner?.uid !== getCurrentUser()?.uid) throw new Error('The new board could not be verified as your own. Refresh boards and inspect it in Deck before creating another.')
  return board
}

/** Explicitly add one list to a selected board after verifying its independent manage permission. */
export async function createDeckList(boardId, title, signal) {
  const id = positiveId(boardId); const name = displayName(title)
  const board = await getDeckBoard(id, signal)
  if (!manageableDeckBoard(board)) throw new Error('You can add lists only to boards you can manage. Choose your own board or ask its owner to add a list.')
  const before = await getDeckStacks(id, signal)
  const order = Math.max(0, ...before.map(stack => Number.isSafeInteger(stack.order) ? stack.order + 1 : 0))
  const created = await deckRequest(`/boards/${id}/stacks`, { signal, method: 'POST', body: { title: name, order } })
  const stackId = positiveId(created.id)
  const verified = (await getDeckStacks(id, signal)).find(stack => Number(stack.id) === stackId && !stack.deletedAt)
  if (!verified) throw new Error('The new list could not be verified. Refresh lists and inspect the board before creating another.')
  return verified
}
