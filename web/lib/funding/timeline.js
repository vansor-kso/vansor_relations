import { buildDeadlines } from '../deadlines.js'
import { references } from '../model.js'

const WORK_KINDS = new Set(['task', 'project', 'initiative', 'opportunity', 'agreement', 'document'])
const ACTIVE = record => !record.deletedAt && !['archived', 'cancelled'].includes(record.status)
const STATUS_LABELS = { confirmed: 'Confirmed', provisional: 'Provisional', planned: 'Planning date', rolling: 'Rolling', unknown: 'Date unknown', awaiting: 'Awaiting announcement', portal: 'Programme portal', window: 'Estimated window' }

/** Parse a calendar date without allowing Date to normalise an impossible day. */
export function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : null
}

/** Month bounds are rendering coordinates for an estimate, never a new deadline. */
function monthWindow(start, end = start) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start || '') || !/^\d{4}-(0[1-9]|1[0-2])$/.test(end || '') || end < start) return null
  const [year, month] = end.split('-').map(Number)
  const last = new Date(Date.UTC(year, month, 0, 12)).toISOString().slice(0, 10)
  return { start: `${start}-01`, end: last }
}

/** Follow work-to-work connections without expanding through shared organisations. */
export function timelineRecords(records, allRecords = records, { includeRelated = true, includeAllWork = false } = {}) {
  const active = allRecords.filter(ACTIVE)
  const selected = new Map(records.filter(ACTIVE).map(record => [record.id, record]))
  if (includeAllWork) {
    for (const record of active) if (WORK_KINDS.has(record.kind)) selected.set(record.id, record)
  } else if (includeRelated) {
    const candidates = active.filter(record => WORK_KINDS.has(record.kind))
    const allowed = new Set([...selected.keys(), ...candidates.map(record => record.id)])
    const graph = new Map()
    const connect = (a, b) => {
      if (!allowed.has(a) || !allowed.has(b)) return
      if (!graph.has(a)) graph.set(a, new Set())
      if (!graph.has(b)) graph.set(b, new Set())
      graph.get(a).add(b); graph.get(b).add(a)
    }
    for (const record of active) {
      for (const id of references(record)) connect(record.id, id)
      if (record.kind === 'relationship') connect(record.data?.sourceId, record.data?.targetId)
    }
    const byId = new Map(active.map(record => [record.id, record]))
    const queue = [...selected.keys()]
    for (let index = 0; index < queue.length; index += 1) {
      for (const id of graph.get(queue[index]) || []) {
        if (!selected.has(id)) { selected.set(id, byId.get(id)); queue.push(id) }
      }
    }
  }
  return [...selected.values()].filter(Boolean)
}

/** Derive chart rows from saved facts; missing durations and deadlines stay missing. */
export function buildFundingTimeline(records, allRecords = records, options = {}) {
  const selected = timelineRecords(records, allRecords, options)
  const items = []; const unscheduled = []
  function add(record, key, label, start, end = start, extra = {}) {
    if (!calendarDate(start) || !calendarDate(end) || end < start) return false
    const finished = ['completed', 'done'].includes(record.status)
      || (record.kind === 'project' && record.data?.deliveryStatus === 'completed')
      || (record.kind === 'initiative' && record.data?.stage === 'completed')
    items.push({ id: `${record.id}:${key}`, recordId: record.id, record, label, start, end,
      type: start === end ? 'milestone' : 'range', dateStatus: 'confirmed', completed: finished, ...extra })
    return true
  }
  for (const record of selected) {
    const data = record.data || {}; const before = items.length; const waitingBefore = unscheduled.length
    const start = calendarDate(data.startAt); const end = calendarDate(data.endAt)
    if (['funding', 'project', 'initiative'].includes(record.kind)) {
      if (start && end) add(record, 'work', `${record.name} · planned work`, start, end, { type: 'range', dateStatus: 'planned' })
      else if (start) add(record, 'work-start', `${record.name} · work starts`, start, start, { dateStatus: 'planned' })
      else if (end) add(record, 'work-end', `${record.name} · planned finish`, end, end, { dateStatus: 'planned' })
    }
    if (record.kind === 'funding') {
      const deadlines = data.deadlines?.length ? data.deadlines : [{ id: 'deadline', name: 'Application deadline', dueAt: data.deadlineAt, dateStatus: data.deadlineStatus, dateText: data.deadlineText }]
      for (const [index, deadline] of deadlines.entries()) {
        const status = deadline.dateStatus || 'unknown'
        const key = `deadline-${deadline.id || index}`
        const label = `${record.name} · ${deadline.name || 'Deadline'}`
        const exact = calendarDate(deadline.dueAt)
        if (exact && ['confirmed', 'provisional', 'planned', 'window'].includes(status)) {
          add(record, key, label, exact, exact, { dateStatus: status, completed: Boolean(deadline.done) || ['completed', 'done'].includes(record.status), dateText: deadline.dateText || '', time: deadline.time || '', timezone: deadline.timezone || '' })
        } else {
          unscheduled.push({ id: `${record.id}:${key}`, recordId: record.id, record, label,
            dateStatus: status, reason: deadline.dateText || (['confirmed', 'provisional', 'planned'].includes(status) ? 'No valid date saved' : STATUS_LABELS[status]) || 'No exact date saved' })
        }
      }
      const window = monthWindow(data.windowStartMonth, data.windowEndMonth || data.windowStartMonth)
      if (window) add(record, 'window', `${record.name} · estimated window`, window.start, window.end, { type: 'window', dateStatus: 'window' })
      if (calendarDate(data.nextReviewAt)) add(record, 'funding-review', `${record.name} · funding review`, data.nextReviewAt, data.nextReviewAt, { dateStatus: 'planned' })
      for (const deadline of buildDeadlines([record]).filter(item => item.category === 'scheduled')) {
        add(record, deadline.id, deadline.label, deadline.date, deadline.date, { completed: deadline.completed, dateStatus: deadline.certainty || 'confirmed' })
      }
    } else {
      for (const deadline of buildDeadlines([record])) {
        if (record.kind === 'project' && deadline.category === 'project' && end) continue
        add(record, deadline.id, deadline.label, deadline.date, deadline.date, { completed: deadline.completed, ...(record.kind === 'initiative' ? { dateStatus: 'planned' } : {}) })
      }
    }
    if (items.length === before && unscheduled.length === waitingBefore && ['funding', ...WORK_KINDS].includes(record.kind)) {
      unscheduled.push({ id: `${record.id}:undated`, recordId: record.id, record, label: record.name, dateStatus: 'unknown', reason: 'No schedule saved yet' })
    }
  }
  items.sort((a, b) => a.start.localeCompare(b.start) || a.label.localeCompare(b.label))
  return { items, unscheduled, recordCount: selected.length }
}

/** Frappe renders labels as SVG innerHTML, so escape untrusted record names first. */
export function ganttTask(item, year) {
  const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
  const id = Array.from(item.id, char => char.codePointAt(0).toString(16)).join('_')
  const start = year ? (item.start < `${year}-01-01` ? `${year}-01-01` : item.start) : item.start
  const end = year ? (item.end > `${year}-12-31` ? `${year}-12-31` : item.end) : item.end
  return { id, name: escape(item.label.length > 95 ? `${item.label.slice(0, 92)}…` : item.label), start, end,
    // Frappe passes custom_class to DOMTokenList.add(), which accepts one token.
    progress: item.completed ? 100 : 0, dependencies: '', custom_class: 'vr-timeline-row',
    source: item }
}

export const timelineStatusLabel = value => STATUS_LABELS[value] || value || 'Date unknown'
