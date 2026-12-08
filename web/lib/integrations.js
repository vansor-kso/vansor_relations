import { api, runtime } from './api.js'
import { executeCalendarOperation, syncCalendarConnection } from './integrations/calendar.js'
import { executeDeckConnection } from './integrations/deck.js'
import { connectAutomaticDeckTask, getDeckLinkedIds, syncDeckLinked } from './integrations/deck-sync.js'
import { createPendingRecordQueue } from './integrations/pending-work.js'
export { getDeckBoards, getDeckStacks } from './integrations/deck.js'
export { pickNextcloudFile, uploadNextcloudFile } from './integrations/files.js'

let controller = new AbortController()
let queue = Promise.resolve()
let pendingFlight = null
let pendingRecords = createPendingRecordQueue()
let pendingRevision = 0
const integrationListeners = new Set()

/** Let mounted panels refresh read-only state after the coordinator finishes a record. */
export function subscribeIntegrationUpdates(listener) {
  integrationListeners.add(listener)
  return () => integrationListeners.delete(listener)
}

/** Abort old-workspace requests before another workspace becomes active. */
export function stopIntegrationSync() {
  controller.abort()
  controller = new AbortController()
  queue = Promise.resolve()
  pendingFlight = null
  pendingRecords = createPendingRecordQueue()
  pendingRevision = 0
}

/** Serialize manual retry and automatic batches inside this app instance. */
function enqueue(operation) {
  const signal = controller.signal
  const task = queue.catch(() => {}).then(() => { signal.throwIfAborted(); return operation(signal) })
  queue = task.catch(() => {})
  return task
}

export async function getIntegrationStatus(signal) {
  if (runtime().mode !== 'nextcloud') return { files: { available: false }, calendar: { available: false }, deck: { available: false }, settings: {}, mode: 'unavailable' }
  return api('/integrations/status', { signal })
}

export async function getCalendars() {
  return (await api('/integrations/calendars')).items
}

export async function saveIntegrationSettings(settings) {
  return enqueue(async signal => {
    const result = await api('/integrations/settings', { signal, method: 'PUT', body: settings })
    signal.throwIfAborted()
    return result
  })
}

export async function getRecordIntegration(recordId, signal) {
  return api(`/integrations/records/${encodeURIComponent(recordId)}`, { signal })
}

/** A partial failure never rolls back the saved Relations record. */
async function syncCalendarCleanup(recordId, signal) {
  const base = `/integrations/records/${encodeURIComponent(recordId)}/calendar`
  const plan = await api(`${base}/plan`, { signal, method: 'POST', body: {} })
  let result = { status: plan.status }
  for (const operation of plan.operations) {
    signal.throwIfAborted()
    try {
      const completed = await executeCalendarOperation(operation, signal)
      signal.throwIfAborted()
      result = (await api(`${base}/result`, { signal, method: 'POST', body: { operationId: operation.id, status: 'synced', ...completed } })).calendar
    } catch (error) {
      signal.throwIfAborted()
      await api(`${base}/result`, { signal, method: 'POST', body: { operationId: operation.id, status: 'error', error: error.message } })
      result = { status: 'error', error: error.message }
      break
    }
  }
  return result
}

/** Pull external edits before planning writes; inaccessible records only clean up owned reminders. */
async function syncCalendar(recordId, signal) {
  try { return await syncCalendarConnection(recordId, signal) }
  catch (error) {
    signal.throwIfAborted()
    if (error.status === 404) return syncCalendarCleanup(recordId, signal)
    throw error
  }
}

async function connectDeck(recordId, boardId, stackId, cardId, signal) {
  const base = `/integrations/records/${encodeURIComponent(recordId)}/deck`
  const plan = await api(`${base}/plan`, { signal, method: 'POST', body: { boardId: Number(boardId), stackId: Number(stackId), cardId: cardId == null ? null : Number(cardId) } })
  try {
    const card = await executeDeckConnection(plan, signal)
    signal.throwIfAborted()
    return await api(`${base}/result`, { signal, method: 'POST', body: { status: 'linked', cardId: card.id } })
  } catch (error) {
    signal.throwIfAborted()
    await api(`${base}/result`, { signal, method: 'POST', body: { status: 'error', error: error.message } })
    throw error
  }
}

export function connectDeckRecord(recordId, boardId, stackId, cardId = null) {
  return enqueue(signal => connectDeck(recordId, boardId, stackId, cardId, signal))
}

async function synchronizeRecord(recordId, signal, retryDeck = false, automaticDeck = false) {
  let changed = false; let deckResult = null; let updatedRecord = null
  const remember = update => {
    const record = update?.record
    if (record?.id === recordId && Number.isInteger(record.revision) && (!updatedRecord || record.revision > updatedRecord.revision)) updatedRecord = record
  }
  if (retryDeck) {
    try { deckResult = await (automaticDeck ? connectAutomaticDeckTask(recordId, signal) : syncDeckLinked(recordId, signal)); changed ||= Boolean(deckResult.changed); remember(deckResult) }
    catch (error) { signal.throwIfAborted(); deckResult = { status: 'error', error: error.message } }
  }
  let calendar
  try { calendar = await syncCalendar(recordId, signal) }
  catch (error) { signal.throwIfAborted(); calendar = { status: 'error', error: error.message } }
  changed ||= Boolean(calendar.changed)
  remember(calendar)
  let result
  try { result = await getRecordIntegration(recordId, signal) } catch (error) {
    signal.throwIfAborted()
    if (error.status === 404) return { calendar, deck: { status: 'not-connected' }, changed }
    if (changed) return { calendar, deck: { status: 'error', error: error.message }, changed }
    throw error
  }
  if (retryDeck && deckResult?.status !== 'error' && ['pending', 'error'].includes(result.deck.status) && result.deck.boardId && result.deck.stackId && !result.deck.cardId) {
    if (result.deck.automatic) {
      const connected = await connectAutomaticDeckTask(recordId, signal)
      changed ||= Boolean(connected.changed)
      remember(connected)
      result = await getRecordIntegration(recordId, signal)
    } else result = await connectDeck(recordId, result.deck.boardId, result.deck.stackId, result.deck.cardId, signal)
  }
  return { ...result, changed, ...(updatedRecord ? { record: updatedRecord } : {}),
    ...(['error', 'conflict'].includes(calendar.status) ? { calendar: { ...result.calendar, ...calendar } } : {}),
    ...(['error', 'conflict', 'review'].includes(deckResult?.status) ? { deck: { ...result.deck, status: deckResult.status, error: deckResult.error } } : {}),
  }
}

/** Notify only after writes and acknowledgements settle in the current workspace. */
async function synchronize(recordId, signal, retryDeck = false, automaticDeck = false) {
  let update = null
  try { update = await synchronizeRecord(recordId, signal, retryDeck, automaticDeck); return update }
  finally {
    if (!signal.aborted) for (const listener of integrationListeners) {
      try { listener(recordId, update) } catch { /* A read-only panel must not fail the synchronization. */ }
    }
  }
}

export function syncRecord(recordId) {
  return enqueue(signal => synchronize(recordId, signal, true))
}

/** Run on open, record changes and visible refresh; never schedule a server job. */
export function syncPending({ canEdit = true, recordIds = [] } = {}) {
  if (runtime().mode !== 'nextcloud') return Promise.resolve({ synced: 0, failed: 0 })
  if (!canEdit) return Promise.resolve({ synced: 0, failed: 0, changedRecordIds: [] })
  pendingRecords.request(recordIds)
  if (recordIds.some(id => typeof id === 'string' && id)) pendingRevision += 1
  if (pendingFlight) return pendingFlight
  const requested = pendingRecords
  const task = enqueue(async signal => {
    try {
      let discoveryRevision = pendingRevision
      const pending = await api('/integrations/pending', { signal })
      const linked = await Promise.all([getDeckLinkedIds(signal), api('/integrations/calendar/links', { signal })])
      signal.throwIfAborted()
      let automaticDeckIds = new Set(pending.automaticDeckRecordIds || [])
      let deckIds = new Set([...(pending.deckRecordIds || []), ...(linked[0].recordIds || []), ...automaticDeckIds])
      const ids = [...new Set([...(pending.recordIds || []), ...deckIds, ...(linked[1].recordIds || [])])]
      const summary = { synced: 0, failed: 0, changedRecordIds: [] }; const changed = new Set()
      const run = async id => {
        signal.throwIfAborted()
        try {
          // A task can be connected while another record is syncing. Refresh the
          // permission-filtered discovery once per new batch before using it.
          if (discoveryRevision !== pendingRevision) {
            const revision = pendingRevision
            const [currentPending, currentLinked] = await Promise.all([
              api('/integrations/pending', { signal }), getDeckLinkedIds(signal),
            ])
            signal.throwIfAborted()
            automaticDeckIds = new Set(currentPending.automaticDeckRecordIds || [])
            deckIds = new Set([...(currentPending.deckRecordIds || []), ...(currentLinked.recordIds || []), ...automaticDeckIds])
            discoveryRevision = revision
          }
          const result = await synchronize(id, signal, deckIds.has(id), automaticDeckIds.has(id))
          if (result.changed) changed.add(id)
          const needsReview = ['error', 'conflict'].includes(result.calendar.status) || ['error', 'conflict', 'review'].includes(result.deck.status)
          if (needsReview) summary.failed++
          else summary.synced++
        } catch { signal.throwIfAborted(); summary.failed++ }
      }
      await requested.drain(ids, run, signal)
      // A save may arrive between the drain promise settling and this continuation.
      // Recheck synchronously before clearing the active flight below.
      while (requested.hasPending()) await requested.drain([], run, signal)
      summary.changedRecordIds = [...changed]
      return summary
    } finally {
      // Clear inside the operation, before its promise resolves, so a save cannot
      // attach to a settled scan after that scan has stopped reading requests.
      if (pendingFlight === task) pendingFlight = null
    }
  })
  pendingFlight = task
  return task
}
