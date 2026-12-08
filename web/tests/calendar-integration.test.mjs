import test from 'node:test'
import assert from 'node:assert/strict'
import { sameManagedEvent } from '../lib/integrations/ical.js'

const event = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:stable@example.invalid\r\nDTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211\r\nSUMMARY:Follow-up\r\nDESCRIPTION:Open source\r\nURL:https://example.invalid/record\r\nCLASS:PRIVATE\r\nTRANSP:TRANSPARENT\r\nSTATUS:CONFIRMED\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'

test('calendar retry recognizes the same event despite server metadata and folding', () => {
  const actual = event.replace('SUMMARY:Follow-up', 'DTSTAMP:20261207T010000Z\r\nSUMMARY:Follow-\r\n up')
  assert.equal(sameManagedEvent(actual, event), true)
})

test('manual calendar edits, invitation recipients and alarms cannot be overwritten by recovery', () => {
  for (const changed of [
    event.replace('SUMMARY:Follow-up', 'SUMMARY:My manual edit'),
    event.replace('20261210', '20261213'),
    event.replace('END:VEVENT', 'ATTENDEE:mailto:someone@example.invalid\r\nEND:VEVENT'),
    event.replace('END:VEVENT', 'BEGIN:VALARM\r\nACTION:DISPLAY\r\nEND:VALARM\r\nEND:VEVENT'),
  ]) assert.equal(sameManagedEvent(changed, event), false)
})

test('calendar recovery rejects missing or multiple event bodies', () => {
  assert.equal(sameManagedEvent('<html>Sign in</html>', event), false)
  assert.equal(sameManagedEvent(event + event, event), false)
})

test('calendar recovery compares timezone parameters, not just clock text', () => {
  const zoned = event.replace('DTSTART;VALUE=DATE:20261210', 'DTSTART;TZID=Europe/Copenhagen:20261210T100000')
    .replace('DTEND;VALUE=DATE:20261211', 'DTEND;TZID=Europe/Copenhagen:20261210T110000')
  assert.equal(sameManagedEvent(zoned.replaceAll('Europe/Copenhagen', 'America/New_York'), zoned), false)
  assert.equal(sameManagedEvent(zoned, zoned), true)
})

test('calendar recovery cannot adopt a changed recurring series as an identical event', () => {
  for (const recurrence of ['RRULE:FREQ=WEEKLY', 'RDATE:20261217T100000Z', 'EXDATE:20261210T100000Z', 'RECURRENCE-ID:20261210T100000Z']) {
    assert.equal(sameManagedEvent(event.replace('END:VEVENT', `${recurrence}\r\nEND:VEVENT`), event), false)
  }
})

test('412 recovery cannot acknowledge a competing category or completion edit', () => {
  const planned = event.replace('END:VEVENT', 'CATEGORIES:Application\r\nX-VANSOR-COMPLETED:FALSE\r\nEND:VEVENT')
  assert.equal(sameManagedEvent(planned.replace('CATEGORIES:Application', 'CATEGORIES:Research'), planned), false)
  assert.equal(sameManagedEvent(planned.replace('X-VANSOR-COMPLETED:FALSE', 'X-VANSOR-COMPLETED:TRUE'), planned), false)
  assert.equal(sameManagedEvent(planned, planned), true)
})
