import { DATE_TODAY, isDone, responsibleIds } from './model.js'
import { scheduleDate } from './schedule.js'
import { supportsScheduledDates } from './scheduled-dates.js'
import { fundingApplicationDates } from '../../shared/funding-applications.js'

/** Compare calendar dates without shifting them across time zones or DST changes. */
export function deadlineDays(date, today = DATE_TODAY()) {
  const parse = value => Date.parse(`${value.slice(0, 10)}T00:00:00Z`)
  return Math.round((parse(date) - parse(today)) / 86400000)
}
export function shiftDeadline(date, days) {
  const value = new Date(`${date.slice(0, 10)}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

/** A single derived view covers every dated obligation without duplicating records. */
export function buildDeadlines(records, today = DATE_TODAY()) {
  const deadlines = []
  function add(record, key, date, category, label, completed = false, extra = {}) {
    if (!date) return
    date = scheduleDate(date)
    if (!date) return
    const days = deadlineDays(date, today)
    if (!Number.isFinite(days)) return
    deadlines.push({ id: `${record.id}:${key}`, recordId: record.id, record, date: date.slice(0, 10), category, label, completed, days,
      ownerId: record.kind === 'task' ? record.data.assigneeId || record.ownerId : record.ownerId, ownerIds: responsibleIds(record), ...extra })
  }
  for (const record of records.filter(item => !item.deletedAt && !['archived', 'cancelled'].includes(item.status))) {
    const data = record.data || {}
    if (supportsScheduledDates(record.kind)) {
      const completed = ['completed', 'done'].includes(record.status)
        || record.kind === 'opportunity' && ['won', 'lost'].includes(data.stage)
        || record.kind === 'project' && data.deliveryStatus === 'completed'
        || record.kind === 'initiative' && data.stage === 'completed'
      for (const date of data.scheduledDates || []) {
        add(record, `scheduled:${date.id}`, date.dueAt, 'scheduled', `${record.name} · ${date.label}`, completed || date.completed === true,
          { scheduledDateId: date.id, dateCategory: date.category || 'other', dueAt: date.dueAt })
      }
    }
    if (record.kind === 'task') add(record, 'due', data.dueAt, 'follow-up', record.name, isDone(record))
    if (record.kind === 'document') add(record, 'expiry', data.expiresAt, 'document', `${record.name} · expiry / review`)
    if (record.kind === 'agreement') {
      add(record, 'renewal', data.renewalAt, 'agreement', `${record.name} · renewal`)
      add(record, 'end', data.endAt, 'agreement', `${record.name} · end date`)
      const target = data.renewalAt || data.endAt
      if (target && Number.isInteger(data.noticeDays) && data.noticeDays > 0) add(record, 'notice', shiftDeadline(target, -data.noticeDays), 'notice', `${record.name} · notice deadline`)
    }
    if (record.kind === 'project') {
      add(record, 'delivery', data.endAt, 'project', `${record.name} · delivery`, data.deliveryStatus === 'completed' || record.status === 'completed')
      for (const [index, milestone] of (data.milestones || []).entries()) add(record, `milestone-${milestone.id || index}`, milestone.dueAt, 'milestone', `${record.name} · ${milestone.name}`, Boolean(milestone.done), { milestoneId: milestone.id, milestoneIndex: index })
    }
    if (record.kind === 'opportunity') add(record, 'close', data.expectedCloseAt, 'opportunity', `${record.name} · expected close`, ['won', 'lost'].includes(data.stage))
    if (record.kind === 'initiative') add(record, 'initiative', data.dueAt, 'initiative', `${record.name} · review / delivery`, data.stage === 'completed')
    if (record.kind === 'funding') {
      const completed = ['completed', 'done'].includes(record.status)
      const phases = data.deadlines || []
      if (!phases.length && data.deadlineAt && ['confirmed', 'provisional', 'planned', 'window'].includes(data.deadlineStatus)) {
        add(record, 'funding', data.deadlineAt, 'funding', `${record.name} · ${data.deadlineStatus === 'confirmed' ? 'deadline' : 'estimated deadline'}`, completed, { certainty: data.deadlineStatus })
      }
      for (const phase of phases) {
        if (!['confirmed', 'provisional', 'planned', 'window'].includes(phase.dateStatus)) continue
        const provisional = phase.dateStatus !== 'confirmed'
        add(record, `funding-${phase.id}`, phase.dueAt, 'funding', `${record.name} · ${phase.name}${provisional ? ' (estimate)' : ''}${phase.condition ? ' (conditional)' : ''}`, completed || phase.done, { certainty: phase.dateStatus, phaseId: phase.id, time: phase.time, timezone: phase.timezone })
      }
      add(record, 'funding-review', data.nextReviewAt, 'review', `${record.name} · funding review`, completed)
      for (const date of fundingApplicationDates(record)) {
        add(record, date.id, date.dueAt, 'scheduled', `${record.name} · ${date.label}`, completed || date.completed === true,
          { applicationId: date.applicationId, scheduledDateId: date.scheduledDateId, dateCategory: date.category || 'other', dueAt: date.dueAt, certainty: date.estimated ? 'planned' : 'confirmed' })
      }
    }
    if (['organization', 'person'].includes(record.kind)) add(record, 'review', data.nextReviewAt, 'relationship', `${record.name} · relationship review`)
  }
  return deadlines.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
}
