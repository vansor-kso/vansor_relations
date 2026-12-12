import { DATE_TODAY, responsibleIds, titleCase } from '../model.js'
import { buildDeadlines, deadlineDays } from '../deadlines.js'
import { directoryIndex } from '../directory.js'
import { rankPriorities } from '../funding/priorities.js'
import { summariseFundingApplications } from '../funding/applications.js'
import { isProductRecord, productPortfolio, PRODUCT_STAGES } from '../products/model.js'
import { overviewAttention } from './attention.js'
import { isLiveRecord, isOpenFollowup, stakeholderCoverage } from '../stakeholders.js'

const FUNDING_STAGES = ['researching', 'eligible', 'preparing', 'submitted', 'awarded', 'rejected', 'withdrawn', 'closed']
const CLOSED_FUNDING = new Set(['awarded', 'rejected', 'withdrawn', 'closed'])
const CLOSED_STATUSES = new Set(['completed', 'closed', 'cancelled', 'archived'])

/** Return a valid calendar date without coercing impossible dates into another month. */
function calendarDate(value) {
  if (typeof value !== 'string') return ''
  const date = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return ''
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date ? date : ''
}

/** Retain the newest supplied revision, including deletion markers, before filtering. */
function accessibleRecords(records, { includeArchived = false } = {}) {
  const unique = new Map()
  for (const record of records || []) {
    if (!record?.id) continue
    const previous = unique.get(record.id)
    if (!previous || (Number(record.revision) || 0) >= (Number(previous.revision) || 0)) unique.set(record.id, record)
  }
  return [...unique.values()].filter(record => includeArchived ? !record.deletedAt : isLiveRecord(record))
    .map(record => record.data && typeof record.data === 'object' ? record : { ...record, data: {} })
}

/** Ended work stays in portfolio counts but never creates an overdue suggestion. */
function actionable(record) {
  if (CLOSED_STATUSES.has(record.status)) return false
  if (record.kind === 'task') return isOpenFollowup(record)
  if (record.kind === 'funding') return !CLOSED_FUNDING.has(record.data.stage)
  if (record.kind === 'initiative') return !['completed', 'parked'].includes(record.data.stage)
  if (record.kind === 'opportunity') return !['won', 'lost'].includes(record.data.stage)
  if (record.kind === 'project') return record.data.deliveryStatus !== 'completed'
  return true
}

/** Stage counts retain empty stages for a stable, comparable pipeline display. */
function stageCounts(records, stages, fallback) {
  const counts = new Map(stages.map(id => [id, 0]))
  for (const record of records) {
    const id = record.data.stage || fallback
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  return [...counts].map(([id, count]) => ({ id, label: titleCase(id), count }))
}

/** Separate confirmed/scheduled obligations from estimates; retain all source context. */
function overviewDeadlines(records, today, horizonDays) {
  const unique = new Map()
  // Funding decisions do not close reporting, contracting or payment-claim dates.
  const dated = records.filter(record => record.kind === 'funding' ? !CLOSED_STATUSES.has(record.status) : actionable(record))
  for (const item of buildDeadlines(dated, today)) {
    if (item.completed || !calendarDate(item.date)) continue
    const isEstimate = Boolean(item.certainty && item.certainty !== 'confirmed')
    unique.set(item.id, { ...item, isEstimate, statusLabel: isEstimate ? 'Estimate' : item.category === 'funding' ? 'Confirmed in source' : 'Scheduled' })
  }
  const all = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
  const upcoming = all.filter(item => !item.isEstimate && item.days >= 0 && item.days <= horizonDays)
  return {
    all, upcoming,
    overdue: all.filter(item => !item.isEstimate && item.days < 0),
    estimates: all.filter(item => item.isEstimate && item.days >= 0 && item.days <= horizonDays),
  }
}

/** Derive contact health from accessible completed interactions and open follow-ups. */
function stakeholderOverview(records, all, today, staleDays) {
  const stakeholders = records.filter(record => ['organization', 'person'].includes(record.kind))
  const pastInteractions = all.filter(record => record.kind !== 'interaction' || (record.data.completed === true
    && ['meeting', 'call', 'email', 'visit'].includes(record.data.channel)
    && calendarDate(record.data.occurredAt) && calendarDate(record.data.occurredAt) <= today))
  const index = directoryIndex(pastInteractions)
  const { followupIds: hasFollowup } = stakeholderCoverage(all)
  const lastContact = Object.fromEntries(stakeholders.map(record => [record.id, index.contact.get(record.id) || null]))
  const roles = new Map()
  for (const record of stakeholders) for (const role of new Set(record.roles || [])) roles.set(role, (roles.get(role) || 0) + 1)
  return {
    records: stakeholders, total: stakeholders.length,
    organisations: stakeholders.filter(record => record.kind === 'organization'),
    people: stakeholders.filter(record => record.kind === 'person'),
    stale: stakeholders.filter(record => !lastContact[record.id] || deadlineDays(lastContact[record.id], today) < -staleDays),
    noFollowup: stakeholders.filter(record => !hasFollowup.has(record.id)),
    unassigned: stakeholders.filter(record => !record.ownerId), lastContact,
    roleCounts: [...roles].map(([role, count]) => ({ role, count })).sort((a, b) => b.count - a.count || a.role.localeCompare(b.role)),
  }
}

/**
 * Build an Overview from already-authorised records without fetching or mutating data.
 *
 * `ownerId` selects assigned tasks (owner is the fallback) and owned portfolio records.
 * Related records from `contextRecords` still establish contact, follow-up
 * and assessment evidence. Calendar dates use UTC day arithmetic, never local offsets.
 * Only explicit application amounts enter the financial ledger, grouped by currency.
 * Programme budgets and product-value assumptions never enter those totals.
 *
 * @param {Array<object>} records Permission-filtered records from the current workspace.
 * @param {object} options Today, upcoming horizon, owner, stale interval and priority settings.
 * @returns {object} Portfolio collections, dated work and up to six actionable suggestions.
 */
export function buildOverview(records, { contextRecords = records, today = DATE_TODAY(), horizonDays = 30, ownerId = '', staleDays = 60, weights = {}, productPriorityRubric = null } = {}) {
  today = calendarDate(today) || DATE_TODAY()
  horizonDays = Number.isFinite(Number(horizonDays)) ? Math.max(0, Math.min(3650, Math.trunc(Number(horizonDays)))) : 30
  staleDays = Number.isFinite(Number(staleDays)) ? Math.max(1, Math.trunc(Number(staleDays))) : 60
  const all = accessibleRecords(contextRecords)
  const scoped = accessibleRecords(records).filter(record => !ownerId || responsibleIds(record).includes(ownerId))
  const financialScope = accessibleRecords(records, { includeArchived: true }).filter(record => !ownerId || responsibleIds(record).includes(ownerId))
  const deadlines = overviewDeadlines(scoped, today, horizonDays)
  const fundingRecords = scoped.filter(record => record.kind === 'funding')
  const assessments = rankPriorities(all.filter(record => record.kind === 'initiative' && record.data.initiativeType === 'funding'), weights, all)
  const assessed = new Set(assessments.filter(item => item.score !== null).map(item => item.record.data.relatedId).filter(Boolean))
  const upcomingIds = new Set(deadlines.upcoming.filter(item => item.record.kind === 'funding').map(item => item.recordId))
  const datedIds = new Set(deadlines.all.filter(item => item.record.kind === 'funding').map(item => item.recordId))
  const funding = {
    records: fundingRecords, total: fundingRecords.length,
    applications: summariseFundingApplications(financialScope),
    stages: stageCounts(fundingRecords, FUNDING_STAGES, 'researching'),
    upcoming: fundingRecords.filter(record => upcomingIds.has(record.id)),
    undated: fundingRecords.filter(record => actionable(record) && !datedIds.has(record.id)),
    unassessed: fundingRecords.filter(record => actionable(record) && !assessed.has(record.id)),
  }
  const productRecords = scoped.filter(isProductRecord)
  const ranked = productPortfolio(productRecords, weights, all, productPriorityRubric)
    .map(item => ({ ...item, inactive: item.inactive || !actionable(item.record) }))
    .sort((a, b) => Number(a.inactive) - Number(b.inactive))
  const products = {
    records: productRecords, total: productRecords.length, ranked,
    stages: stageCounts(productRecords, PRODUCT_STAGES, 'evaluating'),
    unassessed: ranked.filter(item => !item.inactive && item.score === null).map(item => item.record),
    withoutNextStep: ranked.filter(item => !item.inactive && !item.record.data.decisionNotes?.trim()).map(item => item.record),
  }
  const stakeholders = stakeholderOverview(scoped, all, today, staleDays)
  const attentionAll = overviewAttention({ funding, products, stakeholders, deadlines }, { includeAll: true })
  return { today, horizonDays, ownerId, records: scoped, funding, products, stakeholders, deadlines,
    attention: attentionAll.slice(0, 6), attentionAll }
}
