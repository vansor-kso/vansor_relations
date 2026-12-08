export const NODE_WIDTH = 228
export const NODE_HEIGHT = 88
const GAP_X = 100
const GAP_Y = 38

/** Ignore record refreshes and labels; rearrange only when graph membership or endpoints change. */
export function topologyKey(graph = {}) {
  const nodes = (graph.nodes || []).map(node => node.id).sort()
  const edges = (graph.edges || []).map(edge => [edge.id, edge.sourceId, edge.targetId].join('\0')).sort()
  return JSON.stringify([nodes, edges])
}

/** Lay out connected components as compact, deterministic branching mindmaps in linear space. */
export function layoutStakeholders(nodes = [], edges = []) {
  if (!nodes.length) return new Map()
  const byId = new Map(nodes.map(node => [node.id, node]))
  const adjacency = new Map(nodes.map(node => [node.id, new Set()]))
  for (const edge of edges) if (byId.has(edge.sourceId) && byId.has(edge.targetId)) {
    adjacency.get(edge.sourceId).add(edge.targetId); adjacency.get(edge.targetId).add(edge.sourceId)
  }
  const order = (a, b) => adjacency.get(b).size - adjacency.get(a).size
    || Number(byId.get(a).kind === 'person') - Number(byId.get(b).kind === 'person')
    || byId.get(a).name.localeCompare(byId.get(b).name) || a.localeCompare(b)
  const visited = new Set(); const components = []
  for (const root of [...byId.keys()].sort(order)) {
    if (visited.has(root)) continue
    const layers = [[root]]; visited.add(root)
    for (let depth = 0; depth < layers.length; depth++) {
      const next = []
      for (const id of layers[depth]) for (const neighbour of [...adjacency.get(id)].sort(order)) {
        if (visited.has(neighbour)) continue
        visited.add(neighbour); next.push(neighbour)
      }
      if (next.length) layers.push(next)
    }
    const height = Math.max(...layers.map(layer => layer.length)) * (NODE_HEIGHT + GAP_Y) - GAP_Y
    const width = layers.length * (NODE_WIDTH + GAP_X) - GAP_X
    components.push({ layers, height, width, count: layers.flat().length })
  }
  // Shelf packing keeps separate address-book clusters visible without imaginary links.
  components.sort((a, b) => b.count - a.count)
  const totalArea = components.reduce((area, item) => area + (item.width + 90) * (item.height + 110), 0)
  const shelfWidth = Math.max(1000, Math.sqrt(totalArea * 1.65), ...components.map(item => item.width))
  const result = new Map(); let x = 0; let y = 0; let rowHeight = 0
  for (const component of components) {
    if (x && x + component.width > shelfWidth) { x = 0; y += rowHeight + 110; rowHeight = 0 }
    component.layers.forEach((layer, depth) => layer.forEach((id, index) => {
      result.set(id, { x: x + depth * (NODE_WIDTH + GAP_X), y: y + component.height / 2 + (index - (layer.length - 1) / 2) * (NODE_HEIGHT + GAP_Y) - NODE_HEIGHT / 2 })
    }))
    x += component.width + 90; rowHeight = Math.max(rowHeight, component.height)
  }
  return result
}

/** Bound the complete graph, including cards moved in this view, for Fit all. */
export function graphBounds(positions, padding = 70) {
  const points = [...positions.values()]
  if (!points.length) return { x: 0, y: 0, width: 900, height: 600 }
  const x = Math.min(...points.map(point => point.x)) - padding
  const y = Math.min(...points.map(point => point.y)) - padding
  return { x, y, width: Math.max(...points.map(point => point.x)) + NODE_WIDTH + padding - x,
    height: Math.max(...points.map(point => point.y)) + NODE_HEIGHT + padding - y }
}

/** Draw a directional curve between card boundaries; parallel edges retain distinct paths. */
export function connectionPath(source, target, offset = 0) {
  if (!source || !target) return { path: '', x: 0, y: 0 }
  const dx = target.x - source.x; const dy = target.y - source.y
  if (Math.abs(dx) >= NODE_WIDTH / 2) {
    const direction = dx > 0 ? 1 : -1
    const x1 = source.x + (direction > 0 ? NODE_WIDTH : 0); const y1 = source.y + NODE_HEIGHT / 2 + offset
    const x2 = target.x + (direction > 0 ? 0 : NODE_WIDTH); const y2 = target.y + NODE_HEIGHT / 2 + offset
    const curve = Math.max(55, Math.abs(x2 - x1) / 2)
    return { path: `M ${x1} ${y1} C ${x1 + curve * direction} ${y1}, ${x2 - curve * direction} ${y2}, ${x2} ${y2}`, x: (x1 + x2) / 2, y: (y1 + y2) / 2 + offset }
  }
  const direction = dy >= 0 ? 1 : -1
  const x1 = source.x + NODE_WIDTH / 2 + offset; const y1 = source.y + (direction > 0 ? NODE_HEIGHT : 0)
  const x2 = target.x + NODE_WIDTH / 2 + offset; const y2 = target.y + (direction > 0 ? 0 : NODE_HEIGHT)
  const curve = Math.max(40, Math.abs(y2 - y1) / 2)
  return { path: `M ${x1} ${y1} C ${x1} ${y1 + curve * direction}, ${x2} ${y2 - curve * direction}, ${x2} ${y2}`, x: (x1 + x2) / 2 + offset, y: (y1 + y2) / 2 }
}
