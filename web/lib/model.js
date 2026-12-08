import { parseCsvRecords } from './import/records.js'
import { scheduleDate } from './schedule.js'

export const ROLE_COLORS = {
  Customer: '#138a72', Prospect: '#b67d19', Partner: '#7861b5', Supplier: '#617b91',
  Investor: '#c76b52', Shareholder: '#b85f7c', Research: '#3e81b6', Funder: '#4f898d',
  Advisor: '#73804e', Authority: '#727b8c', Other: '#73828a',
}
export const DEFAULT_ROLES = Object.keys(ROLE_COLORS)
export const KIND_LABELS = {
  funding: 'Funding opportunity', initiative: 'Priority item',
  organization: 'Organisation', person: 'Person', site: 'Location', task: 'Follow-up',
  interaction: 'Interaction', opportunity: 'Opportunity', project: 'Project', agreement: 'Agreement',
  document: 'Document', relationship: 'Relationship', view: 'Saved view', feedback: 'Feedback',
}
export const STAGES = ['lead', 'qualified', 'discovery', 'proposal', 'negotiation', 'won', 'lost']
export const DATE_TODAY = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
export const roleColor = role => ROLE_COLORS[role] || '#728694'
export const initial = name => (name || '?').split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase()
export const titleCase = text => String(text || '').replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
export const dateLabel = value => {
  if (!value) return 'Not set'
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? String(value) : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(/^\d{4}-\d{2}-\d{2}$/.test(value) ? { timeZone: 'UTC' } : {}) }).format(date)
}
export const money = (amount, currency = 'EUR') => {
  try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(amount) || 0) }
  catch { return `${Number(amount) || 0} ${currency}` }
}
export const isDone = record => record.kind === 'task' && (!!record.data?.completedAt || record.status === 'completed')
/** A task can belong to several assignees; its owner is the fallback when unassigned. */
export function responsibleIds(record) {
  const assignees = record.kind === 'task' ? [record.data?.assigneeId, ...(record.data?.assigneeIds || [])].filter(Boolean) : []
  return [...new Set(assignees.length ? assignees : [record.ownerId].filter(Boolean))]
}
export const overdue = record => record.kind === 'task' && !isDone(record) && scheduleDate(record.data?.dueAt) && scheduleDate(record.data.dueAt) < DATE_TODAY()
export const isLocated = site => site.kind === 'site' && Number.isFinite(site.data?.latitude) && Number.isFinite(site.data?.longitude)
export const safeUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : '' } catch { return '' }
}

/** Canonical references connect contacts, work and locations without duplicating them. */
export function references(record) {
  const data = record.data || {}
  const partners = record.kind === 'funding' ? (data.partnerAssignments || []).flatMap(item => [item.stakeholderId, ...(item.taskIds || [])]) : []
  return [...new Set([data.organizationId, data.personId, data.relatedId, data.sourceId, data.targetId, data.documentId, ...(data.relatedIds || []), ...partners].filter(Boolean))]
}

export function relatedRecords(record, records) {
  const own = references(record)
  return records.filter(other => other.id !== record.id && (own.includes(other.id) || references(other).includes(record.id)))
}

/** Contact freshness comes only from completed external interactions. */
export function lastContact(id, records) {
  return records.filter(r => r.kind === 'interaction' && r.data?.completed && r.data?.channel !== 'note' && references(r).includes(id))
    .map(r => r.data.occurredAt).filter(Boolean).sort().at(-1) || null
}

export function blankRecord(kind, user = {}, related = null) {
  const data = { description: '' }
  if (['site', 'person', 'opportunity', 'agreement'].includes(kind)) data.organizationId = related?.kind === 'organization' ? related.id : ''
  if (kind === 'site') Object.assign(data, { latitude: null, longitude: null, precision: 'city', locationType: 'Office' })
  if (kind === 'task') Object.assign(data, { relatedId: related?.id || '', dueAt: DATE_TODAY(), completedAt: null, assigneeId: user.id || '', assigneeName: user.displayName || '' })
  if (kind === 'interaction') Object.assign(data, { relatedIds: related ? [related.id] : [], occurredAt: DATE_TODAY(), channel: 'meeting', completed: true })
  if (kind === 'opportunity') Object.assign(data, { stage: 'lead', amount: 0, currency: 'EUR', probability: 10 })
  if (kind === 'funding') Object.assign(data, { level: 'call', stage: 'researching', deadlineStatus: 'unknown', eligibilityStatus: 'unassessed', amountBasis: 'unknown', latitude: null, longitude: null, precision: 'unknown', locationBasis: 'unknown', deadlines: [] })
  if (kind === 'initiative') Object.assign(data, { initiativeType: related?.kind === 'funding' ? 'funding' : 'product', stage: 'evaluating', relatedId: related?.id || '', valueScore: null, easeScore: null, demandScore: null, fitScore: null, confidenceScore: null })
  if (['project', 'document'].includes(kind)) data.relatedIds = related ? [related.id] : []
  if (kind === 'project') data.milestones = []
  if (kind === 'relationship') Object.assign(data, { sourceId: related?.id || '', relationshipType: 'Partner of', influence: 'medium' })
  if (kind === 'feedback') Object.assign(data, { severity: 'idea', resolved: false })
  return { kind, name: '', roles: kind === 'organization' ? ['Prospect'] : [], status: ['task', 'opportunity', 'feedback'].includes(kind) ? 'open' : 'active', priority: 'normal', ownerId: user.id || '', ownerName: user.displayName || '', visibility: 'workspace', allowedUserIds: [], tags: [], data }
}

/** Parse spreadsheet records through the shared, bounded import parser. */
export function parseCsv(text, options = {}) { return parseCsvRecords(text, options) }
