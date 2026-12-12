/** Pure, deterministic field mapping for a Deck card and its linked follow-up. */
export const DECK_FIELDS = ['title', 'description', 'startdate', 'duedate', 'done', 'tags', 'assignees']

export function deckDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? null : date.toISOString()
}

/** Treat names as plain text and compare labels independently of array ordering. */
export const sortedStrings = values => [...new Set((values || []).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))].sort()

export function cardOwner(card) {
  return typeof card.owner === 'string' ? card.owner : card.owner?.uid || card.owner?.primaryKey || ''
}

export function cardUsers(card) {
  return sortedStrings((card.assignedUsers || []).filter(item => !item.type).map(item => item.participant?.uid || item.participant?.primaryKey || item.userId || ''))
}

/** Accept old and current display names only with our machine footer; preserve ordinary Markdown. */
export function cleanDeckDescription(value = '') {
  return String(value || '').replace(/\n*\[Open the source record in (?:Relations|Workspace)\]\([^\n]*\)\s*\n<!-- vansor-relations:[a-f0-9]{64} -->\s*$/u, '').trimEnd()
}

export function cardSnapshot(card) {
  return {
    title: card.title || '', description: cleanDeckDescription(card.description),
    startdate: deckDate(card.startdate), duedate: deckDate(card.duedate), done: !!card.done,
    tags: sortedStrings((card.labels || []).map(label => label.title)), assignees: cardUsers(card),
  }
}

export function taskSnapshot(record) {
  return {
    title: record.name || '', description: record.data?.description || '',
    startdate: deckDate(record.data?.startAt), duedate: deckDate(record.data?.dueAt),
    done: record.status === 'completed' || !!record.data?.completedAt,
    tags: sortedStrings(record.tags), assignees: sortedStrings([record.data?.assigneeId, ...(record.data?.assigneeIds || [])]),
  }
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
export function changedDeckFields(current, baseline) {
  return DECK_FIELDS.filter(key => !same(current?.[key], baseline?.[key]))
}

/** Simultaneous edits remain a visible decision, even when they concern different fields. */
export function deckSyncDecision(local, remote, baseline) {
  if (!baseline?.local || !baseline?.remote) return { action: 'review', localChanges: [], remoteChanges: [] }
  const localChanges = changedDeckFields(local, baseline.local)
  const remoteChanges = changedDeckFields(remote, baseline.remote)
  return { action: localChanges.length && remoteChanges.length ? 'conflict' : localChanges.length ? 'push' : remoteChanges.length ? 'pull' : 'none', localChanges, remoteChanges }
}

/** Keep Deck-only assignees when workspace members edit the local task assignment. */
export function outgoingSnapshot(local, remote, memberIds) {
  const members = new Set(memberIds)
  return { ...local, assignees: sortedStrings([...local.assignees, ...remote.assignees.filter(id => !members.has(id))]) }
}

/** Checkbox order has no meaning for Deck labels or assigned users. */
export function selectedDeckSnapshot(local, options = {}) {
  return { ...local, tags: sortedStrings(options.tags ?? local.tags), assignees: sortedStrings(options.assignees ?? local.assignees) }
}

export function boardUsers(board) {
  const values = [...(board.users || []), ...(board.owner ? [board.owner] : [])]
  return [...new Map(values.map(value => {
    const user = typeof value === 'string' ? { uid: value } : value
    return [user.uid || user.primaryKey, { id: user.uid || user.primaryKey, name: user.displayname || user.displayName || user.uid || user.primaryKey }]
  }).filter(([id]) => id)).values()]
}
