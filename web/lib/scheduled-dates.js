/** Record kinds that can carry several named Calendar dates. */
export const SCHEDULED_DATE_KINDS = ['organization', 'person', 'opportunity', 'project', 'agreement', 'document', 'funding', 'initiative']
export const SCHEDULED_DATE_CATEGORIES = ['meeting', 'proposal', 'follow-up', 'decision', 'delivery', 'review', 'other']
export const SCHEDULED_DATE_CATEGORY_LABELS = {
  meeting: 'Meeting', proposal: 'Proposal', 'follow-up': 'Follow-up', decision: 'Decision',
  delivery: 'Delivery', review: 'Review', other: 'Other',
}
export const SCHEDULED_DATE_LIMIT = 100

/** Use one capability check in the editor, detail panel and validation. */
export function supportsScheduledDates(kind) { return SCHEDULED_DATE_KINDS.includes(kind) }

/** Record completion closes derived dates; a funding submission or award leaves obligations active. */
export function recordScheduleComplete(record) {
  return ['completed', 'done'].includes(record.status)
    || record.kind === 'task' && Boolean(record.data?.completedAt)
    || record.kind === 'opportunity' && ['won', 'lost'].includes(record.data?.stage)
    || record.kind === 'project' && record.data?.deliveryStatus === 'completed'
    || record.kind === 'initiative' && record.data?.stage === 'completed'
}

/** Assign identity once so editing a name or order does not create another event. */
export function newScheduledDate() {
  return { id: crypto.randomUUID(), label: '', dueAt: '', category: 'other', notes: '', completed: false }
}

/** Keep input order for editing and show the earliest unfinished dates first in profiles. */
export function orderedScheduledDates(items = []) {
  return [...items].sort((a, b) => Number(Boolean(a.completed)) - Number(Boolean(b.completed))
    || (Date.parse(a.dueAt || '9999-12-31') - Date.parse(b.dueAt || '9999-12-31'))
    || String(a.label || '').localeCompare(String(b.label || '')))
}
