import { titleCase } from '../model.js'

/** Use the same permission-filtered groups as the product connection diagram. */
export const PRODUCT_DIAGRAMS = [
  { id: 'connections', label: 'Connections by category' },
  { id: 'funding', label: 'Funding by application stage' },
  { id: 'maturity', label: 'Linked products and ideas by TRL' },
  { id: 'tasks', label: 'Linked tasks by status' },
  { id: 'stakeholders', label: 'Stakeholders by type' },
]

const COLORS = ['#00769e', '#c87821', '#4c9580', '#9366b8', '#d16079', '#697fa5', '#5a8838', '#9c641b', '#368cb4', '#80878c']

/** Rehydrate only known chart options, never cached names or links. */
export function diagramPreferences(value) {
  if (!Array.isArray(value)) return []
  const result = []
  for (const option of value) {
    if (!PRODUCT_DIAGRAMS.some(item => item.id === option?.id) || result.some(item => item.id === option.id)) continue
    result.push({ id: option.id, style: option.style === 'bars' ? 'bars' : 'ring' })
  }
  return result
}

/** Group explicitly linked records once each, with an explicit unknown bucket. */
export function productDiagram(id, groups = []) {
  const buckets = new Map()
  const included = new Set()
  for (const group of groups) {
    for (const record of group.records) {
      if (included.has(record.id)) continue
      let label
      if (id === 'connections') label = group.label
      if (id === 'funding' && group.id === 'funding') label = titleCase(record.data?.stage || 'unknown')
      if (id === 'maturity' && group.id === 'products') {
        const trl = record.data?.trl
        label = Number.isInteger(trl) && trl >= 1 && trl <= 9 ? 'TRL ' + trl : 'Unassessed'
      }
      if (id === 'tasks' && group.id === 'delivery' && record.kind === 'task') {
        label = record.data?.completedAt ? 'Completed' : titleCase(record.status || 'unknown')
      }
      if (id === 'stakeholders' && group.id === 'stakeholders') {
        label = { organization: 'Organisation', person: 'Person', site: 'Location' }[record.kind]
      }
      if (!label) continue
      included.add(record.id)
      if (!buckets.has(label)) buckets.set(label, [])
      buckets.get(label).push(record)
    }
  }
  const total = included.size
  let offset = 0
  const rows = [...buckets].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([label, records], index) => {
    const start = offset
    offset += records.length
    return { label, records, size: records.length * 100 / total, color: COLORS[index % COLORS.length],
      start: start * 100 / total, end: offset * 100 / total }
  })
  return { total, rows, fill: rows.length ? 'conic-gradient(' + rows.map(row => row.color + ' ' + row.start + '% ' + row.end + '%').join(', ') + ')' : '' }
}
