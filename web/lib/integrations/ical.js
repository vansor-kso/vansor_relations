/** Compare managed event fields after RFC5545 line unfolding, without guessing ETags. */
export function comparableEvent(text) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  if (lines.filter(line => line === 'BEGIN:VEVENT').length !== 1) return null
  if (lines.some(line => /^(?:ATTENDEE|ORGANIZER|RRULE|RDATE|EXDATE|RECURRENCE-ID)(?:;|:)/.test(line))) return null
  const fields = ['UID', 'DTSTART', 'DTEND', 'SUMMARY', 'DESCRIPTION', 'CATEGORIES', 'X-VANSOR-COMPLETED', 'URL', 'CLASS', 'TRANSP', 'STATUS']
  const values = {}; const alarms = []; let alarm = null
  for (const line of lines) {
    if (line === 'BEGIN:VALARM') { if (alarm) return null; alarm = {}; continue }
    if (line === 'END:VALARM') {
      // Only our exact display alarm is safely comparable by this small parser.
      // User alarms stay conservative: recovery never adopts an unmodelled write.
      if (!alarm || Object.keys(alarm).length !== 4 || alarm.ACTION !== 'DISPLAY'
        || alarm['X-VANSOR-FUNDING-REMINDER'] !== '1' || !/^START:-P(?:[1-9]\d{0,2})D$/.test(alarm.TRIGGER || '')
        || !alarm.DESCRIPTION || alarms.length) return null
      alarms.push(JSON.stringify(Object.keys(alarm).sort().map(key => [key, alarm[key]])))
      alarm = null; continue
    }
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const key = line.slice(0, colon).split(';')[0].toUpperCase()
    if (alarm) {
      if (!['ACTION', 'TRIGGER', 'DESCRIPTION', 'X-VANSOR-FUNDING-REMINDER'].includes(key) || Object.hasOwn(alarm, key)) return null
      const parameters = line.slice(0, colon).split(';').slice(1)
      if (key === 'TRIGGER') {
        if (parameters.some(value => value !== 'RELATED=START' && value !== 'VALUE=DURATION')) return null
        alarm[key] = `START:${line.slice(colon + 1)}`
      } else {
        if (parameters.length) return null
        alarm[key] = line.slice(colon + 1)
      }
      continue
    }
    if (fields.includes(key)) {
      if (Object.hasOwn(values, key)) return null
      const parameters = ['DTSTART', 'DTEND'].includes(key) ? line.slice(0, colon).split(';').slice(1).sort().join(';') : ''
      values[key] = `${parameters ? `${parameters}:` : ''}${line.slice(colon + 1)}`
    }
  }
  if (alarm) return null
  return `${fields.map(key => `${key}:${values[key] || ''}`).join('\n')}\nALARMS:${alarms.join('|')}`
}

/** Recover only an identical earlier write; manual edits remain a conflict. */
export function sameManagedEvent(actual, expected) {
  const normalized = comparableEvent(actual)
  return normalized !== null && normalized === comparableEvent(expected)
}
