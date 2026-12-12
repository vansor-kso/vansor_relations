import assert from 'node:assert/strict'
import test from 'node:test'
import { buildFundingTimeline, calendarDate, ganttTask, timelineRecords } from '../lib/funding/timeline.js'

const record = (id, kind, data = {}) => ({ id, kind, name: id, status: 'active', data })

test('calendar dates reject normalised impossible dates and preserve leap days', () => {
  assert.equal(calendarDate('2028-02-29'), '2028-02-29')
  assert.equal(calendarDate('2027-02-29'), null)
  assert.equal(calendarDate('2027-13-01'), null)
  assert.equal(calendarDate('2027-01-01T12:00:00Z'), null)
})

test('structured funding phases are authoritative and do not duplicate the summary deadline', () => {
  const funding = record('Fund', 'funding', { deadlineAt: '2027-01-01', deadlineStatus: 'confirmed', deadlines: [
    { id: 'first', name: 'Expression of interest', dueAt: '2027-02-10', dateStatus: 'confirmed' },
    { id: 'second', name: 'Full proposal', dueAt: '2027-04-15', dateStatus: 'planned' },
  ] })
  const result = buildFundingTimeline([funding])
  assert.equal(result.items.length, 2)
  assert.equal(result.unscheduled.length, 0)
  assert.deepEqual(result.items.map(item => item.start), ['2027-02-10', '2027-04-15'])
  assert.equal(result.items[1].dateStatus, 'planned')
  assert.ok(result.items.every(item => item.type === 'milestone' && item.start === item.end))
})

test('rolling, portal and unannounced phases never gain invented cutoff dates', () => {
  const funding = record('Open call', 'funding', { deadlines: [
    { id: 'a', name: 'Rolling application', dueAt: '2027-12-31', dateStatus: 'rolling' },
    { id: 'b', name: 'Portal', dateStatus: 'portal' },
    { id: 'c', name: 'Next call', dateStatus: 'awaiting', dateText: 'Announcement expected in spring' },
  ] })
  const result = buildFundingTimeline([funding])
  assert.equal(result.items.length, 0)
  assert.equal(result.unscheduled.length, 3)
  assert.equal(result.unscheduled[2].reason, 'Announcement expected in spring')
})

test('whole-month estimates remain labelled windows and invalid months are rejected', () => {
  const result = buildFundingTimeline([record('Window', 'funding', { deadlineStatus: 'window', windowStartMonth: '2028-02', windowEndMonth: '2028-02' })])
  assert.equal(result.items[0].start, '2028-02-01')
  assert.equal(result.items[0].end, '2028-02-29')
  assert.equal(result.items[0].type, 'window')
  assert.equal(result.items[0].dateStatus, 'window')
  assert.equal(result.unscheduled.length, 1)
  assert.equal(buildFundingTimeline([record('Bad month', 'funding', { windowStartMonth: '2027-13' })]).items.length, 0)
})

test('work periods do not fill unknown funding deadlines and a start alone is a milestone', () => {
  const records = [record('Planned application', 'funding', { startAt: '2027-02-01', endAt: '2027-02-20', deadlineStatus: 'unknown' }), record('Kick-off', 'initiative', { startAt: '2027-04-01' })]
  const result = buildFundingTimeline(records)
  assert.equal(result.items.length, 2)
  assert.equal(result.items[0].type, 'range')
  assert.equal(result.items[0].dateStatus, 'planned')
  assert.equal(result.items[1].type, 'milestone')
  assert.equal(result.unscheduled.length, 1)
})

test('connected work traverses projects and typed connections without common-organisation expansion', () => {
  const fund = record('fund', 'funding', { organizationId: 'agency' })
  const project = record('project', 'project', { relatedIds: ['fund'] })
  const task = record('task', 'task', { relatedId: 'project', dueAt: '2027-02-01' })
  const idea = record('idea', 'initiative')
  const connection = record('edge', 'relationship', { sourceId: 'project', targetId: 'idea' })
  const unrelated = record('other', 'project', { organizationId: 'agency' })
  const all = [fund, project, task, idea, connection, unrelated, record('agency', 'organization')]
  assert.deepEqual(timelineRecords([fund], all).map(item => item.id).sort(), ['fund', 'idea', 'project', 'task'])
  assert.deepEqual(timelineRecords([fund], all, { includeRelated: false }).map(item => item.id), ['fund'])
  assert.equal(timelineRecords([fund], all, { includeAllWork: true }).length, 5)
})

test('archived and deleted connected records do not appear in the timeline', () => {
  const fund = record('fund', 'funding')
  const archived = { ...record('archived', 'task', { relatedId: 'fund' }), status: 'archived' }
  const deleted = { ...record('deleted', 'task', { relatedId: 'fund' }), deletedAt: '2026-12-01' }
  assert.deepEqual(timelineRecords([fund], [fund, archived, deleted]).map(item => item.id), ['fund'])
})

test('Gantt adapter escapes SVG labels and IDs, clips only rendering, and leaves source dates intact', () => {
  const item = { id: '<id" onload="alert(1)>', label: '<script>alert(1)</script> & "quoted"', start: '2026-10-01', end: '2028-04-01', type: 'range', dateStatus: 'planned', completed: false }
  const task = ganttTask(item, '2027')
  assert.match(task.id, /^[0-9a-f_]+$/)
  assert.ok(!task.name.includes('<script>'))
  assert.match(task.name, /&lt;script&gt;/)
  assert.equal(task.start, '2027-01-01'); assert.equal(task.end, '2027-12-31')
  assert.equal(item.start, '2026-10-01'); assert.equal(item.end, '2028-04-01')
  assert.equal(task.dependencies, '')
  assert.match(task.custom_class, /^[A-Za-z0-9_-]+$/, 'Frappe requires a single DOM class token')
})

test('a project delivery range and phases coexist with an independently linked follow-up', () => {
  const fund = record('fund', 'funding', { deadlineAt: '2027-01-15', deadlineStatus: 'confirmed' })
  const project = record('project', 'project', { relatedIds: ['fund'], startAt: '2027-01-01', endAt: '2027-03-31', milestones: [{ id: 'review', name: 'Review', dueAt: '2027-02-15', done: true }] })
  const task = record('task', 'task', { relatedId: 'project', dueAt: '2027-01-10' })
  const result = buildFundingTimeline([fund], [fund, project, task])
  assert.equal(result.items.length, 4)
  assert.equal(result.items.filter(item => item.recordId === 'project').length, 2)
  assert.ok(result.items.some(item => item.completed && item.label.includes('Review')))
})

test('initiative due dates appear once and award decisions do not complete funding obligations', () => {
  const initiative = record('Decision', 'initiative', { dueAt: '2027-01-15', stage: 'completed' })
  const fund = record('Awarded', 'funding', { deadlineAt: '2027-01-10', deadlineStatus: 'confirmed', nextReviewAt: '2027-02-01', stage: 'awarded' })
  const result = buildFundingTimeline([initiative, fund])
  assert.equal(result.items.filter(item => item.recordId === 'Decision').length, 1)
  assert.equal(result.items.filter(item => item.recordId === 'Awarded').length, 2)
  assert.ok(result.items.filter(item => item.recordId === 'Awarded').every(item => !item.completed))
  assert.equal(result.items.find(item => item.recordId === 'Decision').completed, true)
  assert.equal(result.items.find(item => item.recordId === 'Decision').dateStatus, 'planned')
})

test('completed work keeps every derived milestone complete even when its old row checkbox is false', () => {
  const project = record('Delivered project', 'project', { deliveryStatus: 'completed', startAt: '2027-01-01', endAt: '2027-03-01',
    milestones: [{ id: 'legacy', name: 'Saved milestone', dueAt: '2027-02-01', done: false }] })
  const document = { ...record('Completed document', 'document', { expiresAt: '2027-02-02' }), status: 'completed' }
  const agreement = { ...record('Completed agreement', 'agreement', { renewalAt: '2027-02-03', endAt: '2027-03-04', noticeDays: 10 }), status: 'done' }
  const opportunity = { ...record('Closed opportunity', 'opportunity', { expectedCloseAt: '2027-02-04', stage: 'lead' }), status: 'completed' }
  const initiative = { ...record('Completed product', 'initiative', { dueAt: '2027-02-05', stage: 'planned' }), status: 'completed' }
  const result = buildFundingTimeline([project, document, agreement, opportunity, initiative])
  assert.equal(result.items.length, 8)
  assert.ok(result.items.every(item => item.completed))
  assert.ok(result.items.every(item => ganttTask(item).progress === 100))
  assert.equal(project.data.milestones[0].done, false, 'derived completion does not rewrite saved checkboxes')
})
