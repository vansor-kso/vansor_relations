import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS } from '../../shared/constants.js'
import { normalizeFundingReminders, resolveFundingReminders } from '../../shared/funding-reminders.js'
import { sameManagedEvent } from '../lib/integrations/ical.js'

const event = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:funding@example.invalid\r\nDTSTART;VALUE=DATE:20270201\r\nSUMMARY:Proposal cutoff\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
const alarm = days => `BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER;RELATED=START:-P${days}D\r\nDESCRIPTION:Review funding\r\nX-VANSOR-FUNDING-REMINDER:1\r\nEND:VALARM\r\n`
const withAlarm = days => event.replace('END:VEVENT', `${alarm(days)}END:VEVENT`)

test('old and new workspaces use the same seven-day enabled default', () => {
  assert.deepEqual(resolveFundingReminders(undefined), { enabled: true, daysBefore: 7 })
  assert.deepEqual(DEFAULT_SETTINGS.fundingReminders, resolveFundingReminders(null))
  assert.deepEqual(normalizeFundingReminders({ enabled: false, daysBefore: 30 }), { enabled: false, daysBefore: 30 })
})

test('funding reminder policy accepts whole bounded days and no email channel', () => {
  for (const value of [null, [], {}, { enabled: 'true', daysBefore: 7 }, { enabled: true, daysBefore: 0 }, { enabled: true, daysBefore: 366 }, { enabled: true, daysBefore: 1.5 }, { enabled: true, daysBefore: '7' }, { enabled: true, daysBefore: 7, channel: 'email' }]) assert.throws(() => normalizeFundingReminders(value))
})

test('Calendar timeout recovery verifies the saved managed alarm', () => {
  assert.equal(sameManagedEvent(withAlarm(7), withAlarm(7)), true)
  assert.equal(sameManagedEvent(withAlarm(7).replace('RELATED=START:', 'VALUE=DURATION:'), withAlarm(7)), true)
  assert.equal(sameManagedEvent(event, withAlarm(7)), false)
  assert.equal(sameManagedEvent(withAlarm(14), withAlarm(7)), false)
  assert.equal(sameManagedEvent(withAlarm(7).replace('ACTION:DISPLAY', 'ACTION:EMAIL'), withAlarm(7)), false)
  assert.equal(sameManagedEvent(withAlarm(7).replace('X-VANSOR-FUNDING-REMINDER:1', 'X-USER-REMINDER:1'), withAlarm(7)), false)
  assert.equal(sameManagedEvent(withAlarm(7).replace('END:VEVENT', `${alarm(7)}END:VEVENT`), withAlarm(7)), false)
})
