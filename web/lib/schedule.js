/** Validate a calendar date or an ISO timestamp without accepting rolled-over dates. */
export function validSchedule(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(value)) return false
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value.slice(0, 10) && Number.isFinite(Date.parse(value))
}

/** Display an instant in the browser's local time; leave date-only deadlines unchanged. */
export function scheduleInput(value) {
  if (!value || !value.includes('T')) return value || ''
  if (!validSchedule(value)) return value.slice(0, 16)
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf())) return ''
  const pad = number => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Use the day a person sees for timed work, without shifting all-day source dates. */
export function scheduleDate(value) {
  if (!value || !validSchedule(value)) return ''
  return value.includes('T') ? scheduleInput(value).slice(0, 10) : value
}

/** Convert an intentionally edited local time to an unambiguous UTC timestamp. */
export function scheduleValue(value, timed) {
  if (!value) return ''
  if (!timed) return value
  const date = new Date(value)
  if (!Number.isFinite(date.valueOf()) || scheduleInput(date.toISOString()) !== value.slice(0, 16)) return value
  return date.toISOString()
}

/** Move a timed reminder by elapsed minutes even across midnight and DST changes. */
export function shiftTime(value, minutes) {
  if (!validSchedule(value) || !value.includes('T') || !Number.isSafeInteger(minutes)) return value
  const timestamp = Date.parse(value) + minutes * 60000
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8640000000000000) return value
  const result = new Date(timestamp).toISOString()
  return validSchedule(result) ? result : value
}
