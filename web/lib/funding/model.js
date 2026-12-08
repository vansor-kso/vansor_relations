import { DATE_TODAY, dateLabel, money, titleCase } from '../model.js'
import { fundingApplicationDates } from '../../../shared/funding-applications.js'
import { scheduleDate } from '../schedule.js'

export const FUNDING_COLORS = { confirmed: '#16806a', provisional: '#b47813', planned: '#97611c', window: '#97611c', rolling: '#6471b6', awaiting: '#71818c', portal: '#536b7d', unknown: '#71818c' }
export const DATE_STATUS_LABELS = { confirmed: 'Confirmed in source', provisional: 'Provisional', planned: 'Planned / unconfirmed', window: 'Month window', rolling: 'Rolling', awaiting: 'Awaiting announcement', portal: 'Programme portal', unknown: 'Date not known' }

/** Include application obligations and reporting dates alongside the programme's phases. */
export function fundingDeadlines(record) {
  const data = record.data || {}
  const phases = data.deadlines?.length ? data.deadlines : data.deadlineAt
    ? [{ id: 'main', name: 'Application deadline', dueAt: data.deadlineAt, dateStatus: data.deadlineStatus || 'unknown', dateText: data.deadlineText }] : []
  const dates = [...(data.scheduledDates || []).map(date => ({ ...date, id: `scheduled:${date.id}` })), ...fundingApplicationDates(record)]
  return [...phases, ...dates.map(date => ({ id: date.id, name: date.label, dueAt: scheduleDate(date.dueAt),
    dateStatus: date.estimated ? 'planned' : 'confirmed', done: date.completed === true || ['completed', 'done'].includes(record.status), applicationId: date.applicationId }))]
}

/** Prefer the next date; retain the last date for a clearly labelled past opportunity. */
export function nextFundingDeadline(record, today = DATE_TODAY()) {
  const dates = fundingDeadlines(record).filter(item => item.dueAt && !item.done).sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  return dates.find(item => item.dueAt >= today) || dates.at(-1) || null
}

export function deadlineSummary(record) {
  const phase = nextFundingDeadline(record)
  return phase ? `${dateLabel(phase.dueAt)}${phase.dateStatus === 'confirmed' ? '' : ' · estimate'}`
    : DATE_STATUS_LABELS[record.data.deadlineStatus] || 'Date not known'
}

/** Use the same phase for filtering, map colour and the visible next-date badge. */
export function fundingDateStatus(record) { return nextFundingDeadline(record)?.dateStatus || record.data?.deadlineStatus || 'unknown' }

/** Currency values remain separate; no FX conversion or programme-budget aggregation. */
export function fundingAmount(record) {
  const { amountMin: min, amountMax: max, currency, amountText } = record.data || {}
  if (currency && (Number.isFinite(min) || Number.isFinite(max))) {
    if (Number.isFinite(min) && Number.isFinite(max) && min !== max) return `${money(min, currency)} – ${money(max, currency)}`
    return `${Number.isFinite(max) && !Number.isFinite(min) ? 'Up to ' : Number.isFinite(min) && !Number.isFinite(max) ? 'From ' : ''}${money(Number.isFinite(max) ? max : min, currency)}`
  }
  return amountText || 'Amount to confirm'
}

export function locationSummary(record) {
  const data = record.data || {}
  return [data.city, data.country].filter(Boolean).join(', ') || 'Location to add'
}

export function locationMeaning(record) {
  if (record.data?.locationBasis === 'representative' && record.data?.precision === 'city') return 'Institutional city reference point'
  return ({ administrator: 'Funding organisation location', eligibility: 'Eligible area', delivery: 'Project delivery location', representative: 'Country / region reference point', unknown: 'Location meaning to confirm' })[record.data?.locationBasis] || 'Location meaning to confirm'
}

export function hasFundingLocation(record) {
  return Number.isFinite(record.data?.latitude) && Number.isFinite(record.data?.longitude)
}

/** Apply one filter set to both map/list and timeline, preserving undated entries. */
export function filterFunding(records, filters = {}, today = DATE_TODAY()) {
  const todayMs = new Date(`${today}T00:00:00Z`).valueOf()
  return records.filter(record => {
    if (record.kind !== 'funding' || record.status === 'archived' || record.deletedAt) return false
    const data = record.data || {}; const phase = nextFundingDeadline(record, today)
    if (filters.country && data.country !== filters.country) return false
    if (filters.scope && data.fundingCountry !== filters.scope) return false
    if (filters.type && data.fundingType !== filters.type) return false
    if (filters.stage && data.stage !== filters.stage) return false
    if (filters.certainty && (phase?.dateStatus || data.deadlineStatus || 'unknown') !== filters.certainty) return false
    if (filters.eligible && data.eligibilityStatus !== 'eligible') return false
    if (filters.horizon === 'undated' && phase) return false
    if (filters.horizon && filters.horizon !== 'undated') {
      const days = phase ? (new Date(`${phase.dueAt}T00:00:00Z`).valueOf() - todayMs) / 86400000 : null
      if (days === null || days < 0 || days > Number(filters.horizon)) return false
    }
    return true
  })
}

export const stageLabel = record => titleCase(record.data?.stage || 'researching')
