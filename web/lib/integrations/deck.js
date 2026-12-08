import { generateUrl } from '@nextcloud/router'
import { nativeFetch, positiveId } from './transport.js'

/** Deck's documented REST API independently enforces board/card permissions. */
export async function deckRequest(path, { signal, method = 'GET', body } = {}) {
  if (!/^\/boards(?:\/\d+(?:\/labels(?:\/\d+)?|\/stacks(?:\/\d+(?:\/cards(?:\/\d+(?:\/(?:assignLabel|removeLabel|assignUser|unassignUser|reorder))?)?)?)?)?)?$/.test(path)) throw new Error('Unsupported Deck request.')
  const response = await nativeFetch(generateUrl('/apps/deck/api/v1.0') + path, {
    signal, method, headers: { Accept: 'application/json', 'OCS-APIRequest': 'true', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) throw new Error(`Deck request failed (${response.status}). Check your board permissions and retry.`)
  return response.status === 204 ? {} : response.json()
}

export async function getDeckBoards(signal) {
  const items = await deckRequest('/boards', { signal })
  return (Array.isArray(items) ? items : []).filter(board => !board.deletedAt && !board.archived)
}

export async function getDeckStacks(boardId, signal) {
  const items = await deckRequest(`/boards/${positiveId(boardId)}/stacks`, { signal })
  return Array.isArray(items) ? items : []
}

export async function getDeckBoard(boardId, signal) {
  return deckRequest(`/boards/${positiveId(boardId)}`, { signal })
}

export function getDeckCard(boardId, stackId, cardId, signal) {
  return deckRequest(`/boards/${positiveId(boardId)}/stacks/${positiveId(stackId)}/cards/${positiveId(cardId)}`, { signal })
}

/** Existing cards are connected without rewriting their content. */
export async function executeDeckConnection(plan, signal) {
  const base = `/boards/${positiveId(plan.boardId)}/stacks/${positiveId(plan.stackId)}`
  if (plan.cardId) return deckRequest(`${base}/cards/${positiveId(plan.cardId)}`, { signal })
  const create = async () => {
    // Search the whole board: a card may have moved after a creation response was lost.
    const stacks = await getDeckStacks(plan.boardId, signal)
    const existing = stacks.flatMap(stack => (stack.cards || []).map(card => ({ ...card, stackId: stack.id })))
      .filter(card => !card.deletedAt && (card.description || '').includes(plan.marker))
    if (existing.length > 1) throw new Error('More than one Deck card is linked to this record. Choose the intended existing card.')
    // Stack listings can contain abbreviated assignments or descriptions. Hydrate
    // a recovered card before the caller compares its complete writable fields.
    if (existing.length === 1) return getDeckCard(plan.boardId, existing[0].stackId, existing[0].id, signal)
    return deckRequest(`${base}/cards`, { signal, method: 'POST', body: { title: plan.title, type: 'plain', order: 999, description: plan.description, duedate: plan.duedate, ...(plan.startdate ? { startdate: plan.startdate } : {}) } })
  }
  // Serialize tabs on this origin; after a lost response the stable marker finds
  // the existing card before another creation request is considered.
  return navigator.locks?.request ? navigator.locks.request(`vansor-deck:${plan.marker}`, { signal }, create) : create()
}
