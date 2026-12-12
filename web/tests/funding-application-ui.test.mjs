import assert from 'node:assert/strict'
import test from 'node:test'
import { applicationMoney, filterApplicationRows, nextApplicationDate, recordWithApplication } from '../lib/funding/application-ui.js'
import { taskScheduleLabel } from '../lib/task-display.js'

test('editing one round preserves its parent revision, attachments and other rounds', () => {
  const record = { id: 'funding', revision: 12, name: 'Pilot programme', data: {
    relatedIds: ['document', 'task'], applications: [{ id: 'first', name: 'First round', requestedAmount: 100 }, { id: 'second', name: 'Second round', requestedAmount: 250 }],
  } }
  const edited = recordWithApplication(record, { ...record.data.applications[1], requestedAmount: 300 })
  assert.equal(edited.revision, 12, 'optimistic concurrency uses the original revision')
  assert.deepEqual(edited.data.relatedIds, ['document', 'task'])
  assert.deepEqual(edited.data.applications.map(item => item.requestedAmount), [100, 300])
  assert.equal(record.data.applications[1].requestedAmount, 250, 'the draft does not mutate live workspace state')
  const appended = recordWithApplication(record, { id: 'third', name: 'Later round' })
  assert.equal(appended.data.applications.length, 3)
  assert.equal(record.data.applications.length, 2)
})

test('application filters distinguish unknown dates and currency without dropping them by default', () => {
  const rows = [
    { application: { id: 'unknown', status: 'draft', currency: '' } },
    { application: { id: 'eur', status: 'submitted', currency: 'EUR', submittedAt: '2027-01-01' } },
    { application: { id: 'dkk', status: 'awarded', currency: 'DKK', submittedAt: '2026-12-01' } },
  ]
  assert.equal(filterApplicationRows(rows).length, 3)
  assert.deepEqual(filterApplicationRows(rows, { year: '2027' }).map(row => row.application.id), ['eur'])
  assert.deepEqual(filterApplicationRows(rows, { currency: 'unknown' }).map(row => row.application.id), ['unknown'])
  assert.equal(filterApplicationRows(rows, { status: 'submitted', currency: 'DKK' }).length, 0)
})

test('the next date keeps overdue reports visible after an award and ignores completed work', () => {
  const application = { status: 'awarded', decisionExpectedAt: '2026-12-01', scheduledDates: [
    { label: 'Future claim', dueAt: '2027-02-01' },
    { label: 'Overdue report', dueAt: '2027-01-02', completed: false },
    { label: 'Finished contract', dueAt: '2026-11-01', completed: true },
  ] }
  const next = nextApplicationDate(application, '2027-01-05')
  assert.equal(next.label, 'Overdue report')
  assert.equal(next.overdue, true)
  assert.match(next.text, /^Overdue/)
  assert.equal(nextApplicationDate({ status: 'submitted', decisionExpectedAt: '2027-01-06' }, '2027-01-05').label, 'Expected decision')
  assert.equal(nextApplicationDate({ status: 'awarded', decisionExpectedAt: '2027-01-06' }), null)
})

test('unknown amounts and currencies are never presented as invented financial facts', () => {
  assert.equal(applicationMoney(null, 'EUR'), 'Not recorded')
  assert.equal(applicationMoney(undefined, ''), 'Not recorded')
  assert.match(applicationMoney(0, 'EUR'), /0/)
  assert.equal(applicationMoney(120.49, 'EUR'), '€120.49', 'recorded payments retain their cents')
  assert.match(applicationMoney(100, ''), /currency not set/)
})

test('the next application obligation keeps its cutoff time and orders same-day instants correctly', () => {
  const application = { status: 'submitted', decisionExpectedAt: '2027-01-06T16:00:00+01:00', scheduledDates: [
    { label: 'Later cutoff', dueAt: '2027-01-06T12:30:00Z' },
    { label: 'Earlier cutoff', dueAt: '2027-01-06T14:00:00+02:00' },
  ] }
  const next = nextApplicationDate(application, '2027-01-05')
  assert.equal(next.label, 'Earlier cutoff')
  assert.equal(next.dueAt, '2027-01-06T14:00:00+02:00')
  assert.equal(next.text, `Earlier cutoff · ${taskScheduleLabel(next.dueAt)}`)
  assert.match(next.text, /GMT/)
  const expected = nextApplicationDate({ status: 'submitted', decisionExpectedAt: '2027-01-06T16:00:00+01:00' }, '2027-01-05')
  assert.equal(expected.text, `Expected decision · ${taskScheduleLabel('2027-01-06T16:00:00+01:00')}`)
})
