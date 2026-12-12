import { nextTick } from 'vue'
import { DATE_TODAY } from '../model.js'
import { scheduleDate } from '../schedule.js'
import { taskScheduleLabel } from '../task-display.js'

/** Format stored amounts without making up a currency or replacing unknown with zero. */
export function applicationMoney(value, currency) {
  if (!Number.isFinite(value)) return 'Not recorded'
  if (!currency) return `${value.toLocaleString()} · currency not set`
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value) }
  catch { return `${value.toLocaleString()} ${currency}` }
}

/** Show the nearest unfinished application obligation, including work after an award. */
export function nextApplicationDate(application, today = DATE_TODAY()) {
  const dates = (application.scheduledDates || []).filter(date => !date.completed && date.dueAt)
    .map(date => ({ date: scheduleDate(date.dueAt), dueAt: date.dueAt, label: date.label }))
  if (application.status === 'submitted' && application.decisionExpectedAt) dates.push({ date: scheduleDate(application.decisionExpectedAt), dueAt: application.decisionExpectedAt, label: 'Expected decision' })
  const valid = dates.filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date) || Date.parse(a.dueAt) - Date.parse(b.dueAt))
  const next = valid[0]
  return next ? { ...next, overdue: next.date < today, text: `${next.date < today ? 'Overdue · ' : ''}${next.label} · ${taskScheduleLabel(next.dueAt)}` } : null
}

/** Filtering keeps actual application history distinct from an opportunity's old stage. */
export function filterApplicationRows(rows, { status = '', currency = '', year = '' } = {}) {
  return rows.filter(({ application }) => (!status || application.status === status)
    && (!currency || (application.currency || 'unknown') === currency)
    && (!year || application.submittedAt?.slice(0, 4) === year))
}

/** Clone a parent record while replacing only the selected application and its saved revision. */
export function recordWithApplication(record, application) {
  const draft = JSON.parse(JSON.stringify(record))
  const applications = Array.isArray(draft.data.applications) ? draft.data.applications : []
  const index = applications.findIndex(item => item.id === application.id)
  if (index >= 0) applications[index] = JSON.parse(JSON.stringify(application))
  else applications.push(JSON.parse(JSON.stringify(application)))
  draft.data.applications = applications
  return draft
}

/** Identify one application within its parent grant, including multiple rounds of the same name. */
export function applicationAnchor(recordId, applicationId) {
  return `funding-round-${encodeURIComponent(recordId)}:${encodeURIComponent(applicationId)}`
}

/** After the parent opens, focus the requested round from either the map drawer or the list. */
export async function openApplicationRound(emit, recordId, applicationId) {
  emit('open-page', recordId)
  await nextTick()
  const card = document.getElementById(applicationAnchor(recordId, applicationId))
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'start' })
}
