import { api } from '../api.js'
import { positiveId } from './transport.js'
import { deckRequest, getDeckBoard, getDeckCard, getDeckStacks, executeDeckConnection } from './deck.js'
import { boardUsers, cardOwner, cardSnapshot, changedDeckFields, deckSyncDecision, outgoingSnapshot, selectedDeckSnapshot, sortedStrings } from './deck-model.js'

const endpoint = id => `/integrations/records/${encodeURIComponent(id)}/deck/exchange`
const binding = connection => ({ boardId: positiveId(connection.boardId), stackId: positiveId(connection.stackId), cardId: positiveId(connection.cardId) })
const cardPath = connection => `/boards/${positiveId(connection.boardId)}/stacks/${positiveId(connection.stackId)}/cards/${positiveId(connection.cardId)}`

/** Serialize manual and automatic changes in this browser without storing credentials. */
async function locked(id, signal, operation) {
  signal?.throwIfAborted()
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(`vansor-deck-exchange:${id}`, { ...(signal ? { signal } : {}) }, operation)
  return operation()
}

export const getDeckExchange = (id, signal) => api(endpoint(id), { signal })
export const getDeckLinkedIds = signal => api('/integrations/deck/links', { signal })

/** Card moves within the selected board retain the connection; other boards require relinking. */
async function readLinked(connection, signal) {
  let actual = binding(connection)
  const stacks = await getDeckStacks(actual.boardId, signal)
  const stack = stacks.find(item => (item.cards || []).some(card => Number(card.id) === actual.cardId && !card.deletedAt))
  if (!stack) throw new Error('This Deck card was removed, archived, or moved to another board. Reconnect it explicitly.')
  actual = { ...actual, stackId: Number(stack.id) }
  const card = await getDeckCard(actual.boardId, actual.stackId, actual.cardId, signal)
  if (Number(card.stackId) !== actual.stackId || card.deletedAt) throw new Error('This Deck card moved again. Refresh its connection.')
  return { card, binding: actual, stack }
}

export async function inspectDeckRecord(id, signal) {
  const state = await getDeckExchange(id, signal)
  if (!state.connection?.cardId) return { ...state, status: 'not-connected', changed: false }
  const linked = await readLinked(state.connection, signal)
  const remote = cardSnapshot(linked.card)
  const decision = state.local ? deckSyncDecision(state.local, remote, state.connection.baseline) : { action: 'review', localChanges: [], remoteChanges: [] }
  return { ...state, ...linked, remote, decision, status: decision.action === 'conflict' ? 'conflict' : 'linked', changed: false }
}

/** Labels are board-owned. Reuse matching titles and create only missing chosen labels. */
async function ensureLabels(boardId, names, signal) {
  let board = await getDeckBoard(boardId, signal)
  const result = []
  for (const title of sortedStrings(names)) {
    let label = (board.labels || []).find(item => item.title === title)
    if (!label) {
      label = await deckRequest(`/boards/${positiveId(boardId)}/labels`, { signal, method: 'POST', body: { title, color: '0082c9' } })
      board.labels = [...(board.labels || []), label]
    }
    result.push(Number(label.id))
  }
  return result
}

/** Deck lacks atomic conditional updates; check the observed snapshot immediately before writing. */
async function writeCard(connection, snapshot, observed, footer, signal) {
  const base = cardPath(connection)
  let card = await getDeckCard(connection.boardId, connection.stackId, connection.cardId, signal)
  if (changedDeckFields(cardSnapshot(card), observed).length || Number(card.stackId) !== Number(connection.stackId)) throw new Error('The Deck card changed after the preview. Refresh to compare the latest changes.')
  const labelIds = await ensureLabels(connection.boardId, snapshot.tags, signal)
  // Label creation can take time: repeat the meaningful card comparison before mutation.
  card = await getDeckCard(connection.boardId, connection.stackId, connection.cardId, signal)
  if (changedDeckFields(cardSnapshot(card), observed).length) throw new Error('The Deck card changed while labels were prepared. Refresh before sending.')
  await deckRequest(base, { signal, method: 'PUT', body: {
    title: snapshot.title, description: `${snapshot.description}${footer}`, type: card.type || 'plain', owner: cardOwner(card),
    order: card.order || 0, startdate: snapshot.startdate, duedate: snapshot.duedate,
    done: snapshot.done ? card.done || new Date().toISOString() : null,
  } })
  const currentLabels = (card.labels || []).map(label => Number(label.id))
  for (const labelId of currentLabels.filter(id => !labelIds.includes(id))) await deckRequest(`${base}/removeLabel`, { signal, method: 'PUT', body: { labelId } })
  for (const labelId of labelIds.filter(id => !currentLabels.includes(id))) await deckRequest(`${base}/assignLabel`, { signal, method: 'PUT', body: { labelId } })
  const currentUsers = cardSnapshot(card).assignees
  for (const userId of currentUsers.filter(id => !snapshot.assignees.includes(id))) await deckRequest(`${base}/unassignUser`, { signal, method: 'PUT', body: { userId, type: 0 } })
  for (const userId of snapshot.assignees.filter(id => !currentUsers.includes(id))) await deckRequest(`${base}/assignUser`, { signal, method: 'PUT', body: { userId, type: 0 } })
  const saved = await getDeckCard(connection.boardId, connection.stackId, connection.cardId, signal)
  if (changedDeckFields(cardSnapshot(saved), snapshot).length) throw new Error('Deck saved only part of the change, or the card changed concurrently. Refresh and review both versions before retrying.')
  return saved
}

/** Apply one explicit direction against a fresh snapshot, leaving simultaneous edits visible. */
async function exchange(id, direction, signal, expected) {
  const current = await inspectDeckRecord(id, signal)
  if (!current.local || !current.remote) return { status: 'not-connected', changed: false }
  if (expected && (expected.record.revision !== current.record.revision || changedDeckFields(current.remote, expected.remote).length)) throw new Error('The record or Deck card changed since your preview. Refresh before choosing a direction.')
  const plan = await api(`${endpoint(id)}/preview`, { signal, method: 'POST', body: { ...current.binding, snapshot: current.remote } })
  let snapshot = current.remote
  if (direction === 'push') {
    // The preview checks these exact remote/local assignees even when its wider
    // workspace roster is capped. Never classify them from a partial display list.
    if (!Array.isArray(plan.memberIds)) throw new Error('Workspace membership could not be verified for this Deck change. Refresh Relations before retrying.')
    snapshot = outgoingSnapshot(current.local, current.remote, plan.memberIds)
    const footer = `\n\n[Open the source record in Relations](${current.sourceUrl})\n${current.marker}`
    snapshot = cardSnapshot(await writeCard(current.binding, snapshot, current.remote, footer, signal))
  }
  return api(`${endpoint(id)}/commit`, { signal, method: 'POST', body: { token: plan.token, action: direction, snapshot } })
}

export function applyDeckDirection(id, direction, expected, signal) {
  if (!['pull', 'push'].includes(direction)) throw new Error('Choose a synchronization direction.')
  return locked(id, signal, () => exchange(id, direction, signal, expected))
}

export function syncDeckLinked(id, signal) {
  return locked(id, signal, async () => {
    const current = await inspectDeckRecord(id, signal)
    const action = current.decision?.action
    if (action === 'conflict' || action === 'review') return { ...current, status: action === 'review' ? 'review' : 'conflict', changed: false }
    if (!['push', 'pull'].includes(action)) {
      if (current.binding && Number(current.binding.stackId) !== Number(current.connection.stackId)) {
        const preview = await api(`${endpoint(id)}/preview`, { signal, method: 'POST', body: { ...current.binding, snapshot: current.remote } })
        signal?.throwIfAborted()
        return api(`${endpoint(id)}/commit`, { signal, method: 'POST', body: { token: preview.token, action: 'observe', snapshot: current.remote } })
      }
      return { status: current.status === 'not-connected' ? 'not-connected' : 'synced', changed: false }
    }
    return exchange(id, action, signal, current)
  })
}

/** Create or connect a card, then establish a deliberate common baseline. */
export function connectDeckTask(id, boardId, stackId, options = {}, signal) {
  return locked(id, signal, async () => {
    const state = await getDeckExchange(id, signal)
    if (state.record.kind !== 'task') throw new Error('Create a linked follow-up first to synchronize task fields with Deck.')
    if (options.automaticRevision && state.record.revision !== options.automaticRevision) throw new Error('This task changed while automatic linking started. It will be checked again.')
    let card
    if (options.cardId) {
      card = await getDeckCard(boardId, stackId, options.cardId, signal)
    } else {
      const snapshot = selectedDeckSnapshot(state.local, options)
      const board = await getDeckBoard(boardId, signal)
      if (board.archived || board.deletedAt || board.permissions?.PERMISSION_EDIT === false) throw new Error('Choose an active Deck board where you can edit cards.')
      const assignable = new Set(boardUsers(board).map(user => user.id))
      if (snapshot.assignees.some(user => !assignable.has(user))) throw new Error('A task assignee is not a member of this Deck board. Add them in Deck or choose a board where they are a member.')
      const plan = { boardId, stackId, cardId: null, marker: state.marker, title: snapshot.title,
        description: `${snapshot.description}\n\n[Open the source record in Relations](${state.sourceUrl})\n${state.marker}`, startdate: snapshot.startdate, duedate: snapshot.duedate }
      card = await executeDeckConnection(plan, signal)
      if (Number(card.stackId) !== Number(stackId)) throw new Error('A card for this task already exists in another list. Link that existing card to continue.')
      card = await writeCard({ boardId, stackId, cardId: card.id }, snapshot, cardSnapshot(card), `\n\n[Open the source record in Relations](${state.sourceUrl})\n${state.marker}`, signal)
    }
    if (Number(card.stackId) !== Number(stackId) || card.deletedAt) throw new Error('This card is no longer in the selected list. Reload the board.')
    const snapshot = cardSnapshot(card)
    const selected = { boardId: Number(boardId), stackId: Number(stackId), cardId: Number(card.id) }
    const preview = await api(`${endpoint(id)}/preview`, { signal, method: 'POST', body: { ...selected, snapshot } })
    // Existing-card linking imports its task fields only when explicitly selected.
    return api(`${endpoint(id)}/commit`, { signal, method: 'POST', body: { token: preview.token, action: 'connect', importFields: !options.cardId || options.direction === 'pull', snapshot } })
  })
}

/** Use the server-approved personal scope and retain a visible failure for retries. */
export async function connectAutomaticDeckTask(id, signal) {
  const base = `/integrations/records/${encodeURIComponent(id)}/deck`
  const plan = await api(`${base}/plan`, { signal, method: 'POST', body: { automatic: true } })
  try {
    return await connectDeckTask(id, plan.boardId, plan.stackId, { automaticRevision: plan.recordRevision }, signal)
  } catch (error) {
    signal?.throwIfAborted()
    await api(`${base}/result`, { signal, method: 'POST', body: { status: 'error', error: error.message, automatic: true, requestId: plan.requestId } })
    throw error
  }
}

export async function importDeckCard(boardId, stackId, cardId, options = {}, signal) {
  const card = await getDeckCard(boardId, stackId, cardId, signal)
  if (Number(card.stackId) !== Number(stackId) || card.deletedAt) throw new Error('The selected card moved or was removed. Reload the board.')
  return api('/integrations/deck/import', { signal, method: 'POST', body: { boardId: Number(boardId), stackId: Number(stackId), cardId: Number(cardId),
    snapshot: cardSnapshot(card), relatedId: options.relatedId || '', visibility: options.visibility || 'restricted' } })
}
