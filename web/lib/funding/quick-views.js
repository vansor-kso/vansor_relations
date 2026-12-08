import { DATE_TODAY, titleCase } from '../model.js'
import { DATE_STATUS_LABELS, filterFunding, fundingDeadlines, nextFundingDeadline } from './model.js'
import { deadlineRange, matchesDatesInRange } from '../map/deadlines.js'

export const FUNDING_QUICK_VIEWS = [
  { id: 'all', label: 'All funding' },
  { id: 'upcoming', label: 'Upcoming deadlines' },
  { id: 'preparing', label: 'In preparation' },
  { id: 'eligibility', label: 'Eligibility to check' },
]

const EMPTY_FILTERS = { country: '', scope: '', type: '', stage: '', certainty: '', horizon: '', eligibility: '', ownerId: '', deadlineMode: '', deadlineYear: '', deadlineFrom: '', deadlineTo: '', deadlineIncludeCompleted: false }
const PRESETS = { all: {}, upcoming: { certainty: 'confirmed', horizon: '90' }, preparing: { stage: 'preparing' }, eligibility: { eligibility: 'check' } }
const ELIGIBILITY_LABELS = { check: 'Eligibility to check', unassessed: 'Not assessed', 'needs-check': 'Needs checking', eligible: 'Eligible', ineligible: 'Not eligible' }
const HORIZON_LABELS = { '30': 'Next 30 days', '90': 'Next 90 days', '365': 'Next year', undated: 'No exact date' }
const CLOSED_STATUSES = new Set(['completed', 'closed', 'cancelled'])

/** Create independent filter state, optionally seeded by an Overview drill-down. */
export function fundingFilters(initial = {}) {
  initial = initial && typeof initial === 'object' ? initial : {}
  const filters = { ...EMPTY_FILTERS, ...PRESETS[initial.quickView] }
  for (const key of Object.keys(EMPTY_FILTERS)) {
    if (typeof initial[key] === 'string') filters[key] = initial[key]
  }
  if (initial.eligible === true && !filters.eligibility) filters.eligibility = 'eligible'
  filters.deadlineIncludeCompleted = initial.deadlineIncludeCompleted === true
  return filters
}

/** Use calendar dates from unfinished phases that satisfy both visible date filters. */
function matchingDatedPhases(record, filters, today) {
  const todayMs = new Date(`${today}T00:00:00Z`).valueOf()
  const range = deadlineRange(filters)
  return fundingDeadlines(record).filter(phase => {
    if ((phase.done && !(range.active && range.includeCompleted)) || !/^\d{4}-\d{2}-\d{2}$/.test(phase.dueAt || '')) return false
    const parsed = new Date(`${phase.dueAt}T00:00:00Z`)
    if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== phase.dueAt) return false
    if (filters.certainty && phase.dateStatus !== filters.certainty) return false
    if (filters.horizon === 'undated') return false
    if (!matchesDatesInRange([phase], filters)) return false
    const days = (parsed.valueOf() - todayMs) / 86400000
    return !filters.horizon || (days >= 0 && days <= Number(filters.horizon))
  }).sort((a, b) => a.dueAt.localeCompare(b.dueAt))
}

/** Sort a filtered opportunity by the relevant phase, retaining ordinary next-date order. */
export function fundingSortDate(record, filters = {}, today = DATE_TODAY()) {
  if (!filters.horizon && !filters.certainty && !deadlineRange(filters).active) return nextFundingDeadline(record, today)?.dueAt || '9999-12-31'
  const phases = matchingDatedPhases(record, filters, today)
  return (phases.find(phase => phase.dueAt >= today) || phases.at(-1))?.dueAt || '9999-12-31'
}

/** Identify a preset only while its criteria still match the visible filters. */
export function activeFundingQuickView(filters) {
  if (deadlineRange(filters).active) return ''
  const keys = Object.keys(EMPTY_FILTERS).filter(key => key !== 'country' && key !== 'ownerId' && !key.startsWith('deadline'))
  for (const [id, preset] of Object.entries(PRESETS)) {
    if (id === 'all' && Object.entries(filters).some(([key, value]) => !key.startsWith('deadline') && Boolean(value))) continue
    if (keys.every(key => (filters[key] || '') === (preset[key] || ''))) return id
  }
  return ''
}

/** Readable removable chips expose every criterion, including collapsed filters. */
export function fundingFilterChips(filters, ownerLabel = '') {
  const labels = {
    country: value => `Map country: ${value}`,
    scope: value => `Scope: ${value}`,
    type: value => `Instrument: ${value}`,
    stage: value => `Stage: ${titleCase(value)}`,
    certainty: value => `Has date: ${DATE_STATUS_LABELS[value] || value}`,
    horizon: value => HORIZON_LABELS[value] || `Next ${value} days`,
    eligibility: value => ELIGIBILITY_LABELS[value] || value,
    ownerId: value => `Owner: ${ownerLabel || value}`,
  }
  const chips = Object.entries(filters).filter(([key, value]) => value && labels[key]).map(([key, value]) => ({ key, label: labels[key](value) }))
  const range = deadlineRange(filters)
  if (range.active) chips.push({ key: 'deadlineMode', label: range.error || `Deadlines: ${range.label}${range.includeCompleted ? ' · including completed' : ''}` })
  return chips
}

/** Match date and certainty on the same unfinished phase, including later rounds. */
export function filterFundingView(records, filters = {}, today = DATE_TODAY()) {
  const base = filterFunding(records, { ...filters, horizon: '', certainty: '', eligible: false }, today)
  const range = deadlineRange(filters)
  return base.filter(record => {
    const data = record.data || {}
    if (record.status === 'cancelled') return false
    if (filters.ownerId && record.ownerId !== filters.ownerId) return false
    if (filters.eligibility === 'check' && !['unassessed', 'needs-check'].includes(data.eligibilityStatus || 'unassessed')) return false
    if (filters.eligibility && filters.eligibility !== 'check' && data.eligibilityStatus !== filters.eligibility) return false
    if (range.active) {
      if (range.error || (!range.includeCompleted && CLOSED_STATUSES.has(record.status))) return false
      if (!matchingDatedPhases(record, filters, today).length) return false
    }
    const phases = fundingDeadlines(record).filter(phase => !phase.done || (range.active && range.includeCompleted))
    const dated = phases.filter(phase => /^\d{4}-\d{2}-\d{2}$/.test(phase.dueAt || ''))
    if (filters.horizon === 'undated' && dated.length) return false
    if (filters.horizon && filters.horizon !== 'undated') {
      if (CLOSED_STATUSES.has(record.status)) return false
      return matchingDatedPhases(record, filters, today).length > 0
    }
    if (filters.certainty) return phases.length
      ? phases.some(phase => phase.dateStatus === filters.certainty)
      : (data.deadlineStatus || 'unknown') === filters.certainty
    return true
  })
}
