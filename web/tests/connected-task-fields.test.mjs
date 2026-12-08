import test from 'node:test'
import assert from 'node:assert/strict'
import { validateRecord } from '../../review/validation.js'
import { validateRecordDraft } from '../lib/recordValidation.js'
import { scheduleInput, scheduleValue, validSchedule } from '../lib/schedule.js'
import { responsibleIds } from '../lib/model.js'
import { buildDeadlines } from '../lib/deadlines.js'
import { buildOverview } from '../lib/overview/model.js'
import { buildStakeholderDeadlineIndex, matchesDeadlineRange } from '../lib/map/deadlines.js'
import { taskAssigneeLabel, taskAssigneeNames, taskScheduleLabel } from '../lib/task-display.js'

const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }, { userId: 'bob', displayName: 'Bob' }, { userId: 'carol', displayName: 'Carol' }], settings: {} }
const task = (id, data = {}, extra = {}) => ({ id, kind: 'task', name: id, status: 'open', ownerId: 'alice', data, ...extra })

/** Use a controlled local zone for DST and calendar-boundary assertions. */
function inTimezone(timezone, operation) {
  const previous = process.env.TZ
  process.env.TZ = timezone
  try { return operation() } finally { previous === undefined ? delete process.env.TZ : process.env.TZ = previous }
}

test('connected tasks preserve exact offset, seconds and fractional precision through an unrelated edit', () => {
  const data = { dueAt: '2027-01-20T14:37:29.123456+01:00', startAt: '2027-01-20T11:00:00+01:00', endAt: '2027-01-20T15:00:00+01:00', assigneeId: 'bob', assigneeIds: ['carol'] }
  const original = task('Work', data)
  assert.deepEqual(validateRecordDraft(original), [])
  const saved = validateRecord({ ...original, name: 'Updated title' }, context, original)
  assert.equal(saved.data.dueAt, data.dueAt)
  assert.equal(saved.data.startAt, data.startAt)
  assert.equal(saved.data.endAt, data.endAt)
  assert.deepEqual(saved.data.assigneeIds, ['carol'])
  inTimezone('Europe/Copenhagen', () => assert.equal(scheduleInput(data.dueAt), '2027-01-20T14:37'))
})

test('date-only and undated tasks remain valid without inventing timestamps or deadlines', () => {
  for (const dueAt of [undefined, '', null, '2027-01-01']) {
    const original = task('Work', { dueAt })
    assert.deepEqual(validateRecordDraft(original), [])
    const saved = validateRecord(original, context)
    assert.equal(saved.data.dueAt, dueAt)
    assert.equal(buildDeadlines([{ ...saved, id: 'work' }], '2026-12-07').length, dueAt ? 1 : 0)
  }
  assert.equal(scheduleValue('2027-01-01', false), '2027-01-01')
  assert.equal(scheduleValue('', true), '')
})

test('task validation rejects impossible dates and rolled-over clock values consistently', () => {
  for (const dueAt of ['2027-02-29', '2027-02-31T12:00:00Z', '2027-01-01T24:00:00Z', '2027-01-01T12:60:00Z', '2027-01-01T12:00:60Z']) {
    assert.equal(validSchedule(dueAt), false, dueAt)
    assert.ok(validateRecordDraft(task('Work', { dueAt })).some(problem => problem.field === 'dueAt'), dueAt)
    assert.throws(() => validateRecord(task('Work', { dueAt }), context), undefined, dueAt)
  }
  assert.equal(validSchedule('2028-02-29T12:00:00+01:00'), true)
})

test('editing a nonexistent spring-DST wall time cannot produce an accepted shifted deadline', () => inTimezone('Europe/Copenhagen', () => {
  const output = scheduleValue('2027-03-28T02:30', true)
  assert.equal(validSchedule(output), false)
  assert.ok(validateRecordDraft(task('Work', { dueAt: output })).some(problem => problem.field === 'dueAt'))
  assert.throws(() => validateRecord(task('Work', { dueAt: output }), context))
  assert.equal(scheduleValue('2027-03-28T03:30', true), '2027-03-28T01:30:00.000Z')
}))

test('both autumn-DST instants survive viewing and saving without being collapsed together', () => inTimezone('Europe/Copenhagen', () => {
  const first = '2027-10-31T00:30:00.000Z'; const second = '2027-10-31T01:30:00.000Z'
  assert.equal(scheduleInput(first), '2027-10-31T02:30')
  assert.equal(scheduleInput(second), '2027-10-31T02:30')
  for (const dueAt of [first, second]) assert.equal(validateRecord(task('Work', { dueAt }), context).data.dueAt, dueAt)
}))

test('planned task end compares actual instants and rejects an end before its start', () => {
  const valid = task('Work', { startAt: '2027-01-01T10:00:00+01:00', endAt: '2027-01-01T09:30:00Z' })
  assert.deepEqual(validateRecordDraft(valid), [])
  assert.doesNotThrow(() => validateRecord(valid, context))
  const invalid = task('Work', { startAt: '2027-01-01T10:00:00+01:00', endAt: '2027-01-01T08:30:00Z' })
  assert.ok(validateRecordDraft(invalid).some(problem => problem.field === 'endAt'))
  assert.throws(() => validateRecord(invalid, context))
})

test('additional task assignees are validated, deduplicated and retain workspace scope', () => {
  const saved = validateRecord(task('Work', { assigneeId: 'bob', assigneeIds: ['bob', 'carol', 'carol'] }), context)
  assert.deepEqual(saved.data.assigneeIds, ['bob', 'carol'])
  assert.deepEqual(responsibleIds(saved), ['bob', 'carol'])
  assert.throws(() => validateRecord(task('Work', { assigneeIds: ['outsider'] }), context), /workspace/)
  assert.throws(() => validateRecord(task('Work', { assigneeIds: { userId: 'bob' } }), context))
  assert.deepEqual(responsibleIds(task('Work', { assigneeId: '', assigneeIds: [] })), ['alice'])
})

test('My work and derived deadline owners include every task assignee, with owner fallback only when unassigned', () => {
  const records = [task('shared', { dueAt: '2027-01-10', assigneeId: 'bob', assigneeIds: ['carol'] }), task('owned', { dueAt: '2027-01-12' })]
  const options = { today: '2027-01-01', horizonDays: 30 }
  assert.deepEqual(buildOverview(records, { ...options, ownerId: 'carol' }).records.map(item => item.id), ['shared'])
  assert.deepEqual(buildOverview(records, { ...options, ownerId: 'bob' }).deadlines.upcoming.map(item => item.recordId), ['shared'])
  assert.deepEqual(buildOverview(records, { ...options, ownerId: 'alice' }).records.map(item => item.id), ['owned'])
  assert.deepEqual(buildDeadlines(records, '2027-01-01')[0].ownerIds, ['bob', 'carol'])
})

test('a timed task uses the locally displayed day in Overview and stakeholder year filters', () => inTimezone('Europe/Copenhagen', () => {
  const org = { id: 'org', kind: 'organization', name: 'Org', status: 'active', ownerId: 'alice', data: {} }
  const work = task('work', { dueAt: scheduleValue('2027-01-01T00:30', true), relatedId: 'org' })
  assert.equal(work.data.dueAt, '2026-12-31T23:30:00.000Z')
  assert.equal(buildDeadlines([org, work], '2027-01-01')[0].date, '2027-01-01')
  assert.deepEqual(buildOverview([org, work], { today: '2027-01-01', horizonDays: 1 }).deadlines.upcoming.map(item => item.recordId), ['work'])
  assert.equal(matchesDeadlineRange(org, buildStakeholderDeadlineIndex([org, work]), { deadlineMode: 'year', deadlineYear: '2027' }), true)
}))

test('task responsibility labels expose additional assignees and preserve a full accessible label', () => {
  const record = task('Work', { assigneeId: 'bob', assigneeIds: ['carol', 'bob', 'alice'] })
  assert.deepEqual(taskAssigneeNames(record, context.members), ['Bob', 'Carol', 'Alice'])
  assert.equal(taskAssigneeLabel(record, context.members), 'Bob, Carol, Alice')
  assert.equal(taskAssigneeLabel(record, context.members, 2), 'Bob, Carol +1')
  assert.equal(taskAssigneeLabel(task('Work', {}), context.members), 'Alice')
  assert.equal(taskAssigneeLabel(task('Work', {}, { ownerId: '' }), context.members), 'Unassigned')
})

test('task time labels show local offset and exact fractional seconds while all-day labels remain date-only', () => inTimezone('Europe/Copenhagen', () => {
  const timed = taskScheduleLabel('2026-12-31T23:30:12.123456Z')
  assert.match(timed, /1 Jan 2027/)
  assert.match(timed, /00:30:12\.123456/)
  assert.match(timed, /GMT\+1/)
  assert.equal(taskScheduleLabel('2027-01-01'), '1 Jan 2027')
  assert.equal(taskScheduleLabel(''), 'No deadline')
  assert.equal(taskScheduleLabel('2027-02-31T12:00:00Z'), 'Check date and time')
  const first = taskScheduleLabel('2027-10-31T00:30:00Z'); const second = taskScheduleLabel('2027-10-31T01:30:00Z')
  assert.match(first, /02:30 GMT\+2/)
  assert.match(second, /02:30 GMT\+1/)
}))
