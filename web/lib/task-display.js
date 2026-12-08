import { dateLabel, responsibleIds } from './model.js'
import { validSchedule } from './schedule.js'

/** Resolve task responsibility from already accessible workspace member names. */
export function taskAssigneeNames(record, members = []) {
  return responsibleIds(record).map(id => members.find(member => member.userId === id)?.displayName
    || (id === record.data?.assigneeId ? record.data.assigneeName : '')
    || (id === record.ownerId ? record.ownerName : '') || id)
}

/** Compact shared responsibility while retaining the complete label for assistive text. */
export function taskAssigneeLabel(record, members = [], maximum = Infinity) {
  const names = taskAssigneeNames(record, members)
  if (!names.length) return 'Unassigned'
  return names.length > maximum ? `${names.slice(0, maximum).join(', ')} +${names.length - maximum}` : names.join(', ')
}

/** Render the local clock and offset for timed work without inventing time on an all-day task. */
export function taskScheduleLabel(value) {
  if (!value) return 'No deadline'
  if (!validSchedule(value)) return 'Check date and time'
  if (!value.includes('T')) return dateLabel(value)
  const date = new Date(value)
  const fraction = value.match(/\.(\d{1,6})/)?.[1] || ''
  const showFraction = Number(fraction) > 0
  const formatter = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', timeZoneName: 'shortOffset',
    ...(date.getSeconds() || showFraction ? { second: '2-digit' } : {}),
    ...(showFraction ? { fractionalSecondDigits: 3 } : {}),
  })
  const clock = formatter.formatToParts(date).map(part => part.type === 'fractionalSecond' ? fraction : part.value).join('')
  return `${dateLabel(value)} · ${clock}`
}
