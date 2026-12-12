import assert from 'node:assert/strict'
import test from 'node:test'
import { assignedUsers, workDeadline, workQueue, filterWork } from '../lib/work-inbox.js'
import { shiftTime } from '../lib/schedule.js'

const now = new Date(2026, 10, 1, 12)
const sample = { id: 'x', kind: 'task', name: 'Check', ownerId: 'admin', data: { relatedId: 'call', dueAt: '2026-11-01' } }
const shared = { ...sample, id: 'y', data: { relatedIds: ['call'], assigneeId: 'review', assigneeIds: ['review', 'writer'] } }
const queue = workQueue([sample, shared], 'call', now)

test('Work keeps an unassigned item distinct from the record owner and matches each assignee once', () => {
  assert.deepEqual(assignedUsers(shared), ['review', 'writer'])
  assert.deepEqual(filterWork(queue, 'unassigned').map(row => row.task.id), ['x'])
  assert.deepEqual(filterWork(queue, 'mine', '', 'writer').map(row => row.task.id), ['y'])
  assert.equal(filterWork(queue, 'mine', '', 'admin').length, 0)
  assert.equal(filterWork(queue, 'person', 'review').length, 1)
})

test('Work excludes unrelated, completed and archived tasks, then sorts undated work last', () => {
  const rows = workQueue([shared, sample, { ...sample, status: 'completed' }, { ...sample, status: 'archived' },
    { ...sample, deletedAt: '2026-09-29' }, { ...sample, data: { relatedId: 'other' } }], 'call', now)
  assert.deepEqual(rows.map(row => row.task.id), ['x', 'y'])
})

test('All-day deadlines stay open through the local date and timed deadlines use their instant', () => {
  assert.equal(workDeadline('2026-11-01', now).bucket, 'today')
  assert.equal(workDeadline('2026-10-31', now).bucket, 'late')
  assert.equal(workDeadline('2026-11-02', now).bucket, 'later')
  assert.equal(workDeadline(new Date(now.getTime() - 1000).toISOString(), now).bucket, 'late')
  assert.equal(workDeadline('', now).bucket, 'undated')
})

test('Clock controls adjust exact instants and leave all-day and invalid values unchanged', () => {
  assert.equal(shiftTime('2026-12-31T23:55:12+00:00', 15), '2027-01-01T00:10:12.000Z')
  assert.equal(shiftTime('2026-10-25T02:10:00+01:00', -60), '2026-10-25T00:10:00.000Z')
  for (const value of ['', '2027-01-02', 'bad']) assert.equal(shiftTime(value, 60), value)
})
