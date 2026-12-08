import { generateRemoteUrl } from '@nextcloud/router'
import { nativeFetch, sameOriginUrl } from './transport.js'
import { sameManagedEvent } from './ical.js'
import { api } from '../api.js'

/** Validate a server-generated plan against the local CalDAV namespace. */
function calendarUrl(value) {
  const url = sameOriginUrl(value)
  const base = sameOriginUrl(generateRemoteUrl('dav')).pathname.replace(/\/$/, '') + '/calendars/'
  const resource = url.pathname.slice(base.length)
  if (!url.pathname.startsWith(base) || resource.split('/').length !== 3 || resource.split('/').some(part => !part || ['.', '..'].includes(decodeURIComponent(part))) || url.search || url.hash) throw new Error('The calendar synchronization target is invalid.')
  return url.href
}

/** Use Nextcloud's canonical validator when a proxy rewrites or removes ETag. */
function calendarEtag(response) {
  return response.headers.get('oc-etag') || response.headers.get('etag')
}

async function readEvent(url, signal) {
  const response = await nativeFetch(url, { signal, headers: { Accept: 'text/calendar' } })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Calendar access failed (${response.status}). Check the selected calendar and retry.`)
  const ics = await response.text()
  const etag = calendarEtag(response)
  if (!ics.includes('BEGIN:VCALENDAR') || !etag) throw new Error('Calendar did not return an event and ETag. Retry after signing in again.')
  return { ics, etag }
}

/** Browse event identities through Nextcloud's principal-scoped Calendar API. */
export function browseCalendarEvents(calendarKey, from, to, signal) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  return api(`/integrations/calendar/events?${new URLSearchParams({ calendarKey, from, to, timezone })}`, { signal })
}

/** Import an existing resource once; read its content and ETag through the current session. */
export async function importCalendarEvent(event, options = {}, signal) {
  const current = await readEvent(calendarUrl(event.url), signal)
  signal?.throwIfAborted()
  if (!current) throw new Error('The Calendar event was removed. Reload the list.')
  return api('/integrations/calendar/import', { signal, method: 'POST', body: {
    calendarKey: event.calendarKey, uri: event.uri, ...current,
    visibility: options.visibility || 'restricted', relatedId: options.relatedId || '',
  } })
}

/** Check external changes before any outbound write; simultaneous edits remain a visible conflict. */
export async function syncCalendarLinked(recordId, signal, direction = 'auto') {
  const base = `/integrations/records/${encodeURIComponent(recordId)}/calendar`
  const state = await api(`${base}/exchange`, { signal })
  if (state.suppressed) return { status: 'disconnected', changed: false }
  if (!state.events?.length) return { status: 'not-connected', changed: false }
  const events = []
  for (const event of state.events) {
    signal?.throwIfAborted()
    const current = await readEvent(calendarUrl(event.url), signal)
    events.push({ url: event.url, ...(current || { missing: true }) })
  }
  signal?.throwIfAborted()
  return api(`${base}/reconcile`, { signal, method: 'POST', body: { direction, events } })
}

/** Execute an explicit panel action, retaining exact operation IDs and conditional ETags. */
export async function syncCalendarConnection(recordId, signal, direction = 'auto') {
  const run = async () => {
    const result = await syncCalendarLinked(recordId, signal, direction)
    if (['conflict', 'paused', 'disconnected', 'error'].includes(result.status)) return result
    const base = `/integrations/records/${encodeURIComponent(recordId)}/calendar`
    try {
      const plan = await api(`${base}/plan`, { signal, method: 'POST', body: {} })
    for (const operation of plan.operations || []) {
      signal?.throwIfAborted()
      try {
        const completed = await executeCalendarOperation(operation, signal)
        signal?.throwIfAborted()
        await api(`${base}/result`, { signal, method: 'POST', body: { operationId: operation.id, status: 'synced', ...completed } })
      } catch (error) {
        signal?.throwIfAborted()
        await api(`${base}/result`, { signal, method: 'POST', body: { operationId: operation.id, status: 'error', error: error.message } })
        throw error
      }
    }
      return { ...result, status: plan.operations?.length ? 'synced' : plan.status }
    } catch (error) {
      signal?.throwIfAborted()
      if (result.changed) return { ...result, status: 'error', error: error.message }
      throw error
    }
  }
  return navigator.locks?.request ? navigator.locks.request(`vansor-calendar:${recordId}`, { signal }, run) : run()
}

function conflict() {
  return new Error('This Calendar event changed outside Relations. It was not overwritten. Review the event in Calendar before retrying.')
}

/** Stable resource names and conditional requests prevent duplicate events. */
export async function executeCalendarOperation(operation, signal) {
  const url = calendarUrl(operation.url)
  let etag = operation.etag
  if (operation.method === 'DELETE') {
    if (!etag) {
      const current = await readEvent(url, signal)
      if (!current) return { etag: null }
      if (!sameManagedEvent(current.ics, operation.previousIcs || operation.ics)) throw conflict()
      etag = current.etag
    }
    const response = await nativeFetch(url, { signal, method: 'DELETE', headers: { 'If-Match': etag } })
    if (response.status === 412) throw conflict()
    if (!response.ok && response.status !== 404) throw new Error(`Calendar removal failed (${response.status}). Retry when the calendar is available.`)
    return { etag: null }
  }
  if (operation.method !== 'PUT') throw new Error('Unsupported calendar operation.')
  if (!etag) {
    const current = await readEvent(url, signal)
    if (current) {
      if (!sameManagedEvent(current.ics, operation.ics)) throw conflict()
      return { etag: current.etag }
    }
  }
  const response = await nativeFetch(url, {
    signal, method: 'PUT', body: operation.ics,
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) },
  })
  if (response.status === 412) {
    const current = await readEvent(url, signal)
    if (current && sameManagedEvent(current.ics, operation.ics)) return { etag: current.etag }
    throw conflict()
  }
  if (!response.ok) throw new Error(`Calendar synchronization failed (${response.status}). The Relations record is saved; retry when the calendar is available.`)
  etag = calendarEtag(response)
  if (!etag) {
    const current = await readEvent(url, signal)
    if (!current || !sameManagedEvent(current.ics, operation.ics)) throw conflict()
    etag = current.etag
  }
  return { etag }
}
