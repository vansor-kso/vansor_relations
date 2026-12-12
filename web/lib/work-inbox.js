import { references } from './model.js'
import { validSchedule, scheduleDate } from './schedule.js'
import { isOpenFollowup } from './stakeholders.js'

/** Assigned users are distinct from the record owner and Deck board members. */
export function assignedUsers(task) {
  return [...new Set([task.data?.assigneeId, ...(task.data?.assigneeIds || [])].filter(Boolean))]
}

/** Use exact instants for timed tasks and keep all-day tasks open through local midnight. */
export function workDeadline(value, now) {
  if (!validSchedule(value)) return { bucket: 'undated', timestamp: Infinity }
  const day = scheduleDate(value)
  const timestamp = value.includes('T') ? Date.parse(value) : new Date(day + 'T23:59:59.999').getTime()
  const bucket = timestamp < now.getTime() ? 'late' : new Date(timestamp).toDateString() === now.toDateString() ? 'today' : 'later'
  return { bucket, timestamp }
}

/** Summarize only the accessible, active tasks in the current record context. */
export function workQueue(records, contextId, now) {
  return records.filter(isOpenFollowup)
    .filter(task => !contextId || references(task).includes(contextId))
    .map(task => ({ task, people: assignedUsers(task), ...workDeadline(task.data?.dueAt, now) }))
    .sort((a, b) => a.timestamp - b.timestamp || a.task.name.localeCompare(b.task.name) || a.task.id.localeCompare(b.task.id))
}

/** Keep identity matching independent of display names and of special filter labels. */
export function filterWork(rows, scope, person, userId) {
  return rows.filter(row => {
    if (scope === 'mine' && (!userId || !row.people.includes(userId))) return false
    if (scope === 'unassigned' && row.people.length) return false
    if (scope === 'person' && !row.people.includes(person)) return false
    return true
  })
}
