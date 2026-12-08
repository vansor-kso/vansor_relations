import { MINDMAP_VIEW_TYPE, normalizeMindmapViewData } from '../../../shared/mindmap-views.js'

/** Named maps are saved views, not copies of the address book. */
export function savedMindmaps(records = []) {
  return records.filter(record => record.kind === 'view' && record.data?.viewType === MINDMAP_VIEW_TYPE
    && !record.deletedAt && !['archived', 'cancelled'].includes(record.status))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** Apply a saved membership set and optional bounded neighbourhood to an authorised graph. */
export function namedMindmapGraph(graph, record = null) {
  if (!record) return graph
  let data
  try { data = normalizeMindmapViewData(record.data) }
  catch { return { nodes: [], edges: [], neighbours: new Map() } }
  const allowed = new Set(graph.nodes.map(node => node.id))
  const members = new Set(data.relatedIds.filter(id => allowed.has(id)))
  let frontier = [...members]
  for (let depth = 0; depth < data.filters.mindmapDepth; depth++) {
    const next = []
    for (const id of frontier) for (const neighbour of graph.neighbours.get(id) || []) {
      if (allowed.has(neighbour) && !members.has(neighbour)) { members.add(neighbour); next.push(neighbour) }
    }
    frontier = next
  }
  const edges = graph.edges.filter(edge => members.has(edge.sourceId) && members.has(edge.targetId))
  const neighbours = new Map([...members].map(id => [id, new Set()]))
  for (const edge of edges) {
    neighbours.get(edge.sourceId).add(edge.targetId)
    neighbours.get(edge.targetId).add(edge.sourceId)
  }
  return { nodes: graph.nodes.filter(node => members.has(node.id)).map(node => ({ ...node, connectionCount: neighbours.get(node.id).size })), edges, neighbours }
}
