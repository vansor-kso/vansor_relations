import { DATE_TODAY, KIND_LABELS } from '../model.js'
import { buildStakeholderDeadlineIndex } from '../map/deadlines.js'

const active = record => record && !record.deletedAt && !['archived', 'cancelled'].includes(record.status)
const compare = (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
const normalize = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')

/** Build a graph only from supplied, permission-filtered people and organisations. */
export function stakeholderGraph(records = [], members = [], today = DATE_TODAY()) {
  const available = records.filter(active)
  const stakeholders = available.filter(record => ['organization', 'person'].includes(record.kind)).sort(compare)
  const byId = new Map(stakeholders.map(record => [record.id, record]))
  const owners = new Map(members.map(member => [member.userId, member.displayName]))
  const deadlines = buildStakeholderDeadlineIndex(available)
  const edges = []
  const explicitEmployment = new Set()
  for (const record of available.filter(item => item.kind === 'relationship').sort(compare)) {
    const data = record.data || {}
    if (!byId.has(data.sourceId) || !byId.has(data.targetId) || data.sourceId === data.targetId) continue
    const label = data.relationshipType || 'Connected to'
    edges.push({ id: record.id, recordId: record.id, sourceId: data.sourceId, targetId: data.targetId, label,
      derived: false, strength: data.strength || '', influence: data.influence || '', since: data.startAt || '', until: data.endAt || '',
      notes: data.rationale || data.description || '', evidenceUrl: data.evidenceUrl || '', record })
    if (normalize(label) === 'works at') explicitEmployment.add(`${data.sourceId}\0${data.targetId}`)
  }
  for (const person of stakeholders.filter(item => item.kind === 'person')) {
    const organisation = byId.get(person.data?.organizationId)
    if (organisation?.kind !== 'organization' || explicitEmployment.has(`${person.id}\0${organisation.id}`)) continue
    edges.push({ id: `employment:${person.id}:${organisation.id}`, recordId: person.id, sourceId: person.id,
      targetId: organisation.id, label: 'Works at', derived: true, strength: '', influence: '', since: '', until: '',
      notes: 'From the organisation saved in this person’s address-book record.', evidenceUrl: '', record: person })
  }
  const neighbours = new Map(stakeholders.map(record => [record.id, new Set()]))
  for (const edge of edges) {
    neighbours.get(edge.sourceId).add(edge.targetId)
    neighbours.get(edge.targetId).add(edge.sourceId)
  }
  const nodes = stakeholders.map(record => {
    const data = record.data || {}
    const dates = (deadlines.get(record.id) || []).filter(item => !item.completed)
    const upcoming = dates.find(item => item.date >= today)
    const overdue = dates.filter(item => item.date < today)
    return { id: record.id, name: record.name, kind: record.kind, type: KIND_LABELS[record.kind],
      roles: record.roles || [], priority: record.priority || 'normal', tags: record.tags || [],
      doNotContact: Boolean(data.doNotContact), status: record.status || 'active',
      email: data.email || '', phone: data.phone || data.mobile || '', website: data.website || data.linkedInUrl || '',
      organization: byId.get(data.organizationId)?.name || '', jobTitle: data.jobTitle || '', industry: data.industry || '',
      owner: owners.get(record.ownerId) || record.ownerName || '', description: data.description || '',
      nextDeadline: upcoming || null, overdueCount: overdue.length, connectionCount: neighbours.get(record.id).size, record }
  })
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  return { nodes, edges: edges.map(edge => ({ ...edge, sourceName: nodeById.get(edge.sourceId).name, targetName: nodeById.get(edge.targetId).name })), neighbours }
}

/** Combine search, category filters and an optional bounded neighbourhood without dangling links. */
export function filterStakeholderGraph(graph, filters = {}) {
  const query = normalize(filters.search)
  const eligible = graph.nodes.filter(node => (!filters.kind || node.kind === filters.kind)
    && (!filters.role || node.roles.includes(filters.role)) && (!filters.priority || node.priority === filters.priority))
  let edges = graph.edges.filter(edge => !filters.connectionType || edge.label === filters.connectionType)
  const allowed = new Set(eligible.map(node => node.id))
  const adjacency = new Map(eligible.map(node => [node.id, new Set()]))
  for (const edge of edges) if (allowed.has(edge.sourceId) && allowed.has(edge.targetId)) {
    adjacency.get(edge.sourceId).add(edge.targetId); adjacency.get(edge.targetId).add(edge.sourceId)
  }
  if (filters.focusId) {
    const found = new Set(allowed.has(filters.focusId) ? [filters.focusId] : [])
    let frontier = [...found]
    for (let depth = 0; depth < (filters.depth === 2 ? 2 : 1); depth++) {
      const next = []
      for (const id of frontier) for (const neighbour of adjacency.get(id) || []) if (!found.has(neighbour)) { found.add(neighbour); next.push(neighbour) }
      frontier = next
    }
    for (const id of allowed) if (!found.has(id)) allowed.delete(id)
  }
  const matches = eligible.filter(node => allowed.has(node.id) && (!query || normalize([
    node.name, node.type, node.organization, node.jobTitle, node.industry, node.email, node.phone, node.owner, ...node.roles, ...node.tags,
  ].join(' ')).includes(query)))
  const matchedIds = new Set(matches.map(node => node.id))
  const visible = new Set(matchedIds)
  if (query && filters.context !== false) for (const id of matchedIds) for (const neighbour of adjacency.get(id) || []) if (allowed.has(neighbour)) visible.add(neighbour)
  if (filters.connectedOnly) for (const id of visible) if (!adjacency.get(id)?.size) visible.delete(id)
  if (filters.connectionType) {
    const connected = new Set(edges.flatMap(edge => [edge.sourceId, edge.targetId]))
    for (const id of visible) if (!connected.has(id)) visible.delete(id)
  }
  edges = edges.filter(edge => visible.has(edge.sourceId) && visible.has(edge.targetId))
  return { nodes: eligible.filter(node => visible.has(node.id)).map(node => ({ ...node, context: !matchedIds.has(node.id) })), edges,
    matchedCount: matches.filter(node => visible.has(node.id)).length, totalCount: graph.nodes.length }
}

/** A brief label keeps graph cards legible; full values remain in the detail preview. */
export function shortLabel(value, limit = 27) {
  const text = String(value || '')
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
}
