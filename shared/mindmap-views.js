export const MINDMAP_VIEW_TYPE = 'stakeholder-mindmap'

/** Validate a named mindmap while keeping its member IDs in normal record references. */
export function normalizeMindmapViewData(data = {}) {
  const fail = (message, field) => { throw Object.assign(new Error(message), { field }) }
  const members = data.relatedIds
  if (!Array.isArray(members) || !members.length || members.length > 100
    || members.some(id => typeof id !== 'string' || !id.trim() || id.trim().length > 64 || id.includes('\0'))) {
    fail('Choose between 1 and 100 starting stakeholders for this mindmap.', 'relatedIds')
  }
  const filters = data.filters ?? {}
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)
    || Object.keys(filters).some(key => key !== 'mindmapDepth')) {
    fail('Named mindmap filters support only the connections-away setting.', 'filters')
  }
  const depth = filters.mindmapDepth ?? 0
  if (!Number.isInteger(depth) || depth < 0 || depth > 2) {
    fail('Choose selected stakeholders, one connection away or two connections away.', 'filters.mindmapDepth')
  }
  return { ...data, relatedIds: [...new Set(members.map(id => id.trim()))], filters: { mindmapDepth: depth } }
}
