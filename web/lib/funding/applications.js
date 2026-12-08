import { FUNDING_APPLICATION_STATUSES, normalizeFundingApplications } from '../../../shared/funding-applications.js'

export const APPLICATION_STATUSES = [
  { id: 'draft', label: 'Not applied yet' }, { id: 'submitted', label: 'Awaiting decision' },
  { id: 'awarded', label: 'Awarded' }, { id: 'rejected', label: 'Not awarded' }, { id: 'withdrawn', label: 'Withdrawn' },
]
export const applicationStatusLabel = value => APPLICATION_STATUSES.find(item => item.id === (typeof value === 'string' ? value : value?.status))?.label || 'Not applied yet'
export const applicationIsSubmitted = application => Boolean(application.submittedAt) || ['submitted', 'awarded', 'rejected', 'withdrawn'].includes(application.status)
export const applicationReceivedAmount = application => (application.payments || []).reduce((total, payment) => total + (Number.isFinite(payment.amount) ? payment.amount : 0), 0)
export const applicationOutstandingAmount = application => application.status === 'awarded' && Number.isFinite(application.awardedAmount) ? Math.max(0, application.awardedAmount - applicationReceivedAmount(application)) : null

/** Start a round without inventing submission, award or payment facts. */
export function newFundingApplication(currency = '') {
  return { id: crypto.randomUUID(), name: '', status: 'draft', reference: '', currency, requestedAmount: null,
    submittedAt: '', decisionExpectedAt: '', decisionAt: '', awardedAmount: null, notes: '', sourceUrl: '', scheduledDates: [], payments: [] }
}
export function newFundingPayment() { return { id: crypto.randomUUID(), amount: null, receivedAt: '', reference: '', notes: '' } }

/** Surface canonical validation to the editor without mutating its draft. */
export function applicationValidation(application) {
  try { normalizeFundingApplications([application]); return [] }
  catch (error) { return [{ field: error.field || 'applications', message: error.message }] }
}

/** Keep recorded financial history when opportunities are archived; deleted data stays excluded. */
export function fundingApplicationRows(records = []) {
  return records.filter(record => record.kind === 'funding' && !record.deletedAt)
    .flatMap(record => (record.data?.applications || []).map(application => ({ record, application })))
}
function counts() { return { ...Object.fromEntries(FUNDING_APPLICATION_STATUSES.map(status => [status, 0])), applications: 0 } }
function currencyGroup(currency) {
  return { currency, requested: 0, awarded: 0, received: 0, pending: 0, rejected: 0, outstanding: 0,
    unknown: { requested: 0, awarded: 0, pending: 0, rejected: 0, outstanding: 0 }, counts: counts() }
}

/** Aggregate recorded amounts by currency, with explicit counts for unknown values. */
export function summariseFundingApplications(records = []) {
  const funding = records.filter(record => record.kind === 'funding' && !record.deletedAt)
  const rows = fundingApplicationRows(funding); const groups = new Map(); const totals = counts()
  const add = (group, key, value) => { if (Number.isFinite(value)) group[key] += value; else group.unknown[key] += 1 }
  for (const { application } of rows) {
    const currency = application.currency || ''; const status = application.status || 'draft'
    if (!groups.has(currency)) groups.set(currency, currencyGroup(currency))
    const group = groups.get(currency)
    group.counts.applications++; totals.applications++
    if (Object.hasOwn(totals, status)) { group.counts[status]++; totals[status]++ }
    if (applicationIsSubmitted(application)) add(group, 'requested', application.requestedAmount)
    if (status === 'submitted') add(group, 'pending', application.requestedAmount)
    if (status === 'rejected') add(group, 'rejected', application.requestedAmount)
    if (status === 'awarded') {
      add(group, 'awarded', application.awardedAmount)
      add(group, 'outstanding', applicationOutstandingAmount(application))
    }
    group.received += applicationReceivedAmount(application)
  }
  const legacyUntracked = funding.filter(record => !(record.data?.applications || []).length && ['submitted', 'awarded', 'rejected', 'withdrawn', 'closed'].includes(record.data?.stage))
  const notApplied = funding.filter(record => !(record.data?.applications || []).some(applicationIsSubmitted) && !legacyUntracked.includes(record)).length
  return { rows, currencies: [...groups.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    counts: { ...totals, opportunities: funding.length, notApplied, legacyUntracked: legacyUntracked.length }, legacyUntracked }
}
