import { DATE_TODAY } from '../model.js'
import { calendarDate } from '../map/deadlines.js'
import { fundingDeadlines } from './model.js'
import { summariseFundingApplications } from './applications.js'

/** Summarise recorded finances and actionable dates without treating estimates as awards. */
export function fundingDashboard(records = [], { today = DATE_TODAY(), horizonDays = 90 } = {}) {
  const funding = records.filter(record => record.kind === 'funding' && !record.deletedAt)
  const active = funding.filter(record => !['archived', 'cancelled', 'closed', 'completed'].includes(record.status))
  const end = new Date(`${today}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + horizonDays)
  const until = end.toISOString().slice(0, 10)
  const dated = active.flatMap(record => fundingDeadlines(record)
    .filter(date => !date.done && calendarDate(date.dueAt))
    .map(date => ({ ...date, record, key: `${record.id}:${date.id}`, date: calendarDate(date.dueAt) })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.record.name.localeCompare(b.record.name) || a.key.localeCompare(b.key))
  const datedIds = new Set(dated.map(date => date.record.id))
  return {
    active, finances: summariseFundingApplications(funding),
    upcoming: dated.filter(date => date.dateStatus === 'confirmed' && date.date >= today && date.date <= until),
    overdue: dated.filter(date => date.dateStatus === 'confirmed' && date.date < today),
    estimates: dated.filter(date => date.dateStatus !== 'confirmed' && date.date >= today && date.date <= until),
    preparing: active.filter(record => record.data?.stage === 'preparing' || record.data?.applications?.some(application => application.status === 'draft')),
    undated: active.filter(record => !datedIds.has(record.id)),
  }
}
