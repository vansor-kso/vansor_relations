import { hasTag } from './tags.js'
import { references } from './model.js'
import { isLiveRecord, isOpenFollowup } from './stakeholders.js'

/** Index linked records once instead of scanning the whole graph for each table cell. */
export function directoryIndex(records) {
  const index = { byId: new Map(), sites: new Map(), contact: new Map(), nextTask: new Map() }
  for (const record of records) {
    index.byId.set(record.id, record)
    if (!isLiveRecord(record)) continue
    const data = record.data || {}
    if (record.kind === 'site') {
      const owner = data.organizationId || data.personId
      if (!index.sites.has(owner)) index.sites.set(owner, [])
      index.sites.get(owner).push(record)
    }
    if (record.kind === 'interaction' && data.completed && data.channel !== 'note' && data.occurredAt) {
      for (const id of references(record)) if (data.occurredAt > (index.contact.get(id) || '')) index.contact.set(id, data.occurredAt)
    }
    if (isOpenFollowup(record) && data.dueAt) {
      for (const id of references(record)) if (!index.nextTask.has(id) || data.dueAt < index.nextTask.get(id).data.dueAt) index.nextTask.set(id, record)
    }
  }
  return index
}

/** Reuse these filters for the directory, map and saved views. */
export function matchesDirectoryDetails(record, filters, index) {
  if (filters.status && record.status !== filters.status) return false
  if (filters.industry && record.data?.industry !== filters.industry) return false
  if (!hasTag(record, filters.tag)) return false
  if (filters.country && !(index.sites.get(record.id) || []).some(site => site.data?.country === filters.country)) return false
  return true
}

/** Order deterministically and use the name as a tie breaker. */
export function sortDirectory(records, sort, index) {
  const importance = { critical: 0, high: 1, normal: 2, low: 3 }
  return [...records].sort((a, b) => {
    let order = 0
    if (sort === 'updated') order = (b.updatedAt || '').localeCompare(a.updatedAt || '')
    if (sort === 'importance') order = (importance[a.priority] ?? 2) - (importance[b.priority] ?? 2)
    if (sort === 'followup') order = (index.nextTask.get(a.id)?.data.dueAt || '9999').localeCompare(index.nextTask.get(b.id)?.data.dueAt || '9999')
    if (sort === 'contact') order = (index.contact.get(a.id) || '').localeCompare(index.contact.get(b.id) || '')
    return order || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  })
}
const csvCell = value => {
  const text = String(value ?? '')
  return '"' + (/^[\t\r\n ]*[=+@-]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"'
}

/** Export selected readable records, neutralizing spreadsheet formulas in every cell. */
export function directoryCsv(records, index) {
  const columns = ['id', 'kind', 'name', 'roles', 'status', 'priority', 'ownerName', 'email', 'phone', 'industry', 'countries', 'tags', 'nextFollowup', 'lastContact']
  const rows = records.map(record => {
    const data = record.data || {}
    return [record.id, record.kind, record.name, record.roles?.join(';'), record.status, record.priority,
      record.ownerName, data.email, data.phone, data.industry,
      [...new Set((index.sites.get(record.id) || []).map(site => site.data.country).filter(Boolean))].join(';'),
      record.tags?.join(';'), index.nextTask.get(record.id)?.data.dueAt, index.contact.get(record.id)]
  })
  return '\uFEFF' + [columns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
