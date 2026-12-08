import { DATE_TODAY, isDone, isLocated, references } from './model.js'
import { directoryIndex } from './directory.js'

const active = record => record.status !== 'archived' && !record.deletedAt
const normalized = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')

/** Group exact signals within one kind; a shared signal is evidence to review, never a merge instruction. */
export function duplicateGroups(records) {
  const signals = new Map()
  for (const record of records.filter(record => active(record) && ['organization', 'person'].includes(record.kind))) {
    const data = record.data || {}
    const pairs = [['Name', normalized(record.name)], ['Email', normalized(data.email)]]
    if (record.kind === 'organization') {
      pairs.push(['Registration ID', normalized(data.registrationId)])
      try { if (data.website) pairs.push(['Website domain', new URL(data.website).hostname.toLowerCase().replace(/^www\./, '')]) } catch { /* Invalid legacy URLs are not a matching signal. */ }
    }
    for (const [reason, value] of pairs.filter(([, value]) => value)) {
      const key = record.kind + ':' + reason + ':' + value
      if (!signals.has(key)) signals.set(key, { key, reason, value, records: [] })
      signals.get(key).records.push(record)
    }
  }
  const seen = new Set()
  return [...signals.values()].filter(group => {
    if (group.records.length < 2) return false
    const identity = group.records.map(record => record.id).sort().join(',')
    if (seen.has(identity)) return false
    seen.add(identity)
    return true
  })
}

/** Produce explicit, actionable checks rather than an unexplained relationship score. */
export function qualityQueues(records, today = DATE_TODAY()) {
  const live = records.filter(active); const index = directoryIndex(live)
  const stakeholders = live.filter(record => ['organization', 'person'].includes(record.kind))
  const linked = new Set(live.flatMap(references))
  return [
    { key: 'contact', title: 'Contact details to add', hint: 'No email, phone or mobile is recorded.', records: stakeholders.filter(record => !record.data?.email && !record.data?.phone && !record.data?.mobile) },
    { key: 'location', title: 'Locations without map coordinates', hint: 'Add both coordinates or keep the location explicitly unlocated.', records: live.filter(record => record.kind === 'site' && !isLocated(record)) },
    { key: 'review', title: 'Relationship reviews due', hint: 'The next review date is today or earlier.', records: stakeholders.filter(record => record.data?.nextReviewAt && record.data.nextReviewAt.slice(0, 10) <= today) },
    { key: 'risk', title: 'Relationships needing attention', hint: 'Marked at risk or needing attention by your team.', records: stakeholders.filter(record => ['at-risk', 'needs-attention'].includes(record.data?.relationshipHealth)) },
    { key: 'document', title: 'Documents needing renewal or review', hint: 'The document expiry or review date has arrived.', records: live.filter(record => record.kind === 'document' && record.data?.expiresAt && record.data.expiresAt.slice(0, 10) <= today) },
    { key: 'unlinked', title: 'Documents with no record connection', hint: 'Link the document to an organisation, agreement, project or other record.', records: live.filter(record => record.kind === 'document' && references(record).length === 0 && !linked.has(record.id)) },
    { key: 'undated', title: 'Open follow-ups without a deadline', hint: 'Add a due date so the work appears in deadline views.', records: live.filter(record => record.kind === 'task' && !isDone(record) && !record.data?.dueAt) },
    { key: 'nextstep', title: 'Important relationships without a next step', hint: 'Critical or high-importance records with no dated open follow-up.', records: stakeholders.filter(record => ['critical', 'high'].includes(record.priority) && !index.nextTask.has(record.id)) },
  ]
}
