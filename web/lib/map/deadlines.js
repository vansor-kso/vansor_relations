import { buildDeadlines } from '../deadlines.js'
import { DATE_TODAY, references } from '../model.js'

const STAKEHOLDERS = new Set(['organization', 'person'])
const WORK = new Set(['task', 'document', 'agreement', 'project', 'opportunity', 'initiative', 'funding'])
const CONNECTORS = new Set([...WORK, 'site', 'relationship'])
const activeRecord = record => record && !record.deletedAt && !['archived', 'cancelled'].includes(record.status)

/** Validate a calendar date without allowing Date's invalid-day normalization. */
export function calendarDate(value) {
  if (typeof value !== 'string') return ''
  const date = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? date : ''
}

/** Resolve only explicit work links; reaching a stakeholder ends graph traversal. */
export function buildStakeholderWorkIndex(records = []) {
  const available = records.filter(activeRecord)
  const byId = new Map(available.map(record => [record.id, record]))
  const stakeholders = available.filter(record => STAKEHOLDERS.has(record.kind))
  const result = new Map(stakeholders.map(record => [record.id, []]))
  const anchored = new Map()
  const anchor = (target, stakeholder) => {
    if (!byId.has(target) || !result.has(stakeholder)) return
    if (!anchored.has(target)) anchored.set(target, new Set())
    anchored.get(target).add(stakeholder)
  }
  // A stakeholder may link to work without the work storing a reverse reference.
  for (const stakeholder of stakeholders) for (const id of references(stakeholder)) anchor(id, stakeholder.id)
  const endpoints = new Map()
  for (const link of available.filter(record => record.kind === 'relationship')) {
    const source = byId.get(link.data?.sourceId); const target = byId.get(link.data?.targetId)
    if (!source || !target) continue
    for (const [from, to] of [[source, target], [target, source]]) {
      if (!CONNECTORS.has(from.kind)) continue
      if (!endpoints.has(from.id)) endpoints.set(from.id, new Set())
      endpoints.get(from.id).add(to.id)
    }
  }
  function collect(id, found, visited) {
    const pending = [id]
    while (pending.length) {
      const current = pending.pop()
      if (visited.has(current)) continue
      visited.add(current)
      const record = byId.get(current)
      if (!record) continue
      if (STAKEHOLDERS.has(record.kind)) {
        found.add(current)
        // A contact's work also belongs to their explicitly linked organisation.
        const organisation = byId.get(record.data?.organizationId)
        if (record.kind === 'person' && organisation?.kind === 'organization') found.add(organisation.id)
        continue
      }
      if (!CONNECTORS.has(record.kind)) continue
      pending.push(...(anchored.get(current) || []), ...references(record), ...(endpoints.get(current) || []))
    }
  }
  for (const record of available.filter(item => WORK.has(item.kind))) {
    const found = new Set()
    collect(record.id, found, new Set())
    for (const id of found) result.get(id)?.push(record)
  }
  return result
}

/** Index recorded dates using only the supplied, already permission-filtered records. */
export function buildStakeholderDeadlineIndex(records = []) {
  const work = buildStakeholderWorkIndex(records)
  const index = new Map([...work.keys()].map(id => [id, []]))
  const byId = new Map(records.filter(activeRecord).map(record => [record.id, record]))
  const subjects = new Map()
  for (const [id, connected] of work) {
    for (const record of connected) {
      if (!subjects.has(record.id)) subjects.set(record.id, new Set())
      subjects.get(record.id).add(id)
    }
  }
  for (const deadline of buildDeadlines(records)) {
    if (!calendarDate(deadline.date)) continue
    const targets = new Set(subjects.get(deadline.recordId) || [])
    if (index.has(deadline.recordId)) targets.add(deadline.recordId)
    const source = byId.get(deadline.recordId)
    if (source?.kind === 'person' && index.has(source.data?.organizationId)) targets.add(source.data.organizationId)
    const completed = Boolean(deadline.completed || source?.status === 'completed' || source?.kind === 'project' && source.data?.deliveryStatus === 'completed')
    for (const id of targets) index.get(id).push({ ...deadline, completed })
  }
  return index
}

/** Translate one simple map control into inclusive calendar-date bounds. */
export function deadlineRange(filters = {}) {
  const mode = filters.deadlineMode || 'all'
  const base = { active: mode === 'year' || mode === 'range', from: '', to: '', error: '', label: 'All dates', includeCompleted: Boolean(filters.deadlineIncludeCompleted) }
  if (!base.active) return base
  if (mode === 'year') {
    const year = String(filters.deadlineYear || '')
    if (!/^[1-9]\d{3}$/.test(year)) return { ...base, error: 'Choose a year to show its deadlines.' }
    return { ...base, from: `${year}-01-01`, to: `${year}-12-31`, label: year }
  }
  const from = calendarDate(filters.deadlineFrom); const to = calendarDate(filters.deadlineTo)
  if (!from || !to) return { ...base, error: 'Choose a start and end date.' }
  if (from > to) return { ...base, error: 'The end date must be on or after the start date.' }
  return { ...base, from, to, label: `${from} – ${to}` }
}

/** Shared predicate for stakeholder dates and funding phases; date bounds are inclusive. */
export function matchesDatesInRange(dates = [], filters = {}) {
  const range = deadlineRange(filters)
  if (!range.active) return true
  if (range.error) return false
  return dates.some(item => {
    const value = typeof item === 'string' ? { date: item } : item
    const date = calendarDate(value?.date || value?.dueAt)
    return date && (range.includeCompleted || !value.completed && !value.done) && date >= range.from && date <= range.to
  })
}

export function matchesDeadlineRange(record, index, filters = {}) {
  return matchesDatesInRange(index.get(record.id) || [], filters)
}

/** Include current/next year plus every valid year recorded in accessible work. */
export function deadlineYears(recordsOrIndex = [], today = DATE_TODAY()) {
  const current = Number(today.slice(0, 4))
  const years = new Set([current, current + 1])
  const dates = recordsOrIndex instanceof Map ? [...recordsOrIndex.values()].flat() : buildDeadlines(recordsOrIndex)
  for (const item of dates) {
    const date = calendarDate(item.date)
    if (date) years.add(Number(date.slice(0, 4)))
  }
  return [...years].filter(year => Number.isInteger(year) && year >= 1000 && year <= 9999).sort((a, b) => a - b).map(String)
}
