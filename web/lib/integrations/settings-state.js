/** Personal connector fields are saved independently, without overwriting another card. */
export const CONNECTION_DEFAULTS = {
  calendar: { calendarEnabled: false, calendarKey: '' },
  deck: { deckEnabled: false, deckBoardId: null, deckStackId: null, deckAutoLink: false },
}

/** Project a server response to one connection's supported settings. */
export function connectionSettings(kind, settings = {}) {
  return Object.fromEntries(Object.entries(CONNECTION_DEFAULTS[kind]).map(([key, fallback]) => [key, settings[key] ?? fallback]))
}

/** Refresh clean fields but preserve deliberate, unsaved edits on this card. */
export function refreshConnectionDraft(kind, draft, previous, current) {
  const saved = connectionSettings(kind, current)
  return Object.fromEntries(Object.keys(saved).map(key => [key, draft[key] !== previous[key] ? draft[key] : saved[key]]))
}

/** A partial save contains only this card's deliberate changes. */
export function connectionChanges(kind, draft, saved) {
  return Object.fromEntries(Object.keys(CONNECTION_DEFAULTS[kind]).filter(key => draft[key] !== saved[key]).map(key => [key, draft[key]]))
}

/** Configuration is not proof of access; only a successful current read establishes that. */
export function connectionBadge({ loading, error, available, configured, enabled, checked, valid }) {
  if (loading) return { label: 'Checking…', tone: 'neutral' }
  if (error) return { label: 'Needs attention', tone: 'warning' }
  if (available === false) return { label: 'App unavailable', tone: 'warning' }
  if (!configured) return { label: 'Not configured', tone: 'neutral' }
  if (checked && !valid) return { label: 'Selection unavailable', tone: 'warning' }
  if (!enabled) return { label: 'Creation paused', tone: 'neutral' }
  return checked && valid ? { label: 'Connected · access checked', tone: 'success' } : { label: 'Configured · check access', tone: 'neutral' }
}
