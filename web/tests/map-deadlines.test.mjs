import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStakeholderDeadlineIndex, buildStakeholderWorkIndex, calendarDate, deadlineRange, deadlineYears, matchesDatesInRange, matchesDeadlineRange } from '../lib/map/deadlines.js'

const record = (id, kind, data = {}, extra = {}) => ({ id, kind, name: id, status: 'active', data, ...extra })
const year2027 = { deadlineMode: 'year', deadlineYear: '2027' }

test('map period includes both ends of a year and excludes undated and other years', () => {
  assert.equal(matchesDatesInRange([{ date: '2027-01-01' }], year2027), true)
  assert.equal(matchesDatesInRange([{ date: '2027-12-31' }], year2027), true)
  assert.equal(matchesDatesInRange([{ date: '2026-12-31' }, { date: '2028-01-01' }], year2027), false)
  assert.equal(matchesDatesInRange([], year2027), false)
  assert.equal(matchesDatesInRange([], { deadlineMode: 'all' }), true)
})

test('custom period compares inclusive calendar dates without shifting timed deadlines', () => {
  const filters = { deadlineMode: 'range', deadlineFrom: '2027-03-28', deadlineTo: '2027-03-28' }
  assert.equal(matchesDatesInRange([{ dueAt: '2027-03-28T23:30:00-03:00' }], filters), true)
  assert.equal(matchesDatesInRange([{ dueAt: '2027-03-29T00:01:00+09:00' }], filters), false)
  assert.equal(deadlineRange(filters).from, '2027-03-28')
})

test('invalid or incomplete custom periods and impossible dates cannot broaden a map result', () => {
  const range = { deadlineMode: 'range', deadlineFrom: '2027-04-02', deadlineTo: '2027-04-01' }
  assert.match(deadlineRange(range).error, /on or after/)
  assert.equal(matchesDatesInRange(['2027-04-02'], range), false)
  assert.match(deadlineRange({ deadlineMode: 'range', deadlineFrom: '2027-04-01' }).error, /start and end/)
  assert.equal(calendarDate('2027-02-29'), '')
  assert.equal(calendarDate('2028-02-29'), '2028-02-29')
  assert.equal(calendarDate('2027-02-31'), '')
  assert.equal(matchesDatesInRange(['2027-02-31'], year2027), false)
})

test('stakeholder dates include direct tasks and nested project work but do not spread between stakeholder peers', () => {
  const organisation = record('org', 'organization')
  const peer = record('peer', 'organization', { relatedIds: ['org'] })
  const project = record('project', 'project', { relatedIds: ['org'], endAt: '2028-01-01' })
  const task = record('task', 'task', { relatedId: 'project', dueAt: '2027-03-01' })
  const index = buildStakeholderDeadlineIndex([organisation, peer, project, task])
  assert.equal(matchesDeadlineRange(organisation, index, year2027), true)
  assert.equal(matchesDeadlineRange(peer, index, year2027), false)
  assert.deepEqual(index.get('org').map(item => item.recordId), ['task', 'project'])
})

test('contact tasks and contact review dates roll up to their accessible organisation', () => {
  const org = record('org', 'organization')
  const person = record('person', 'person', { organizationId: 'org', nextReviewAt: '2027-05-01' })
  const sibling = record('sibling', 'person', { organizationId: 'org' })
  const task = record('task', 'task', { relatedId: 'person', dueAt: '2027-04-01' })
  const index = buildStakeholderDeadlineIndex([org, person, sibling, task])
  assert.deepEqual(index.get('org').map(item => item.recordId), ['task', 'person'])
  assert.deepEqual(index.get('person').map(item => item.recordId), ['task', 'person'])
  assert.deepEqual(index.get('sibling'), [])
})

test('completed work requires opt-in and cancelled/deleted work never supplies a deadline', () => {
  const org = record('org', 'organization')
  const complete = record('complete', 'task', { relatedId: 'org', dueAt: '2027-04-01', completedAt: '2026-12-01' })
  const cancelled = record('cancelled', 'task', { relatedId: 'org', dueAt: '2027-04-01' }, { status: 'cancelled' })
  const deleted = record('deleted', 'document', { relatedIds: ['org'], expiresAt: '2027-04-01' }, { deletedAt: '2026-12-01' })
  const index = buildStakeholderDeadlineIndex([org, complete, cancelled, deleted])
  assert.equal(matchesDeadlineRange(org, index, year2027), false)
  assert.equal(matchesDeadlineRange(org, index, { ...year2027, deadlineIncludeCompleted: true }), true)
  assert.deepEqual(index.get('org').map(item => item.recordId), ['complete'])
  const project = record('project', 'project', { relatedIds: ['org'], deliveryStatus: 'completed', milestones: [{ id: 'm', name: 'Milestone', dueAt: '2027-05-01', done: false }] })
  assert.equal(matchesDeadlineRange(org, buildStakeholderDeadlineIndex([org, project]), year2027), false)
})

test('inaccessible linking records cannot reveal an unseen deadline association', () => {
  const org = record('org', 'organization')
  const task = record('task', 'task', { relatedId: 'inaccessible-project', dueAt: '2027-01-01' })
  const index = buildStakeholderDeadlineIndex([org, task])
  assert.deepEqual([...index.keys()], ['org'])
  assert.deepEqual(index.get('org'), [])
  const archived = record('inaccessible-project', 'project', { relatedIds: ['org'] }, { status: 'archived' })
  assert.deepEqual(buildStakeholderDeadlineIndex([org, task, archived]).get('org'), [])
})

test('reverse stakeholder links and explicit relationship endpoints expose connected documents and tasks once', () => {
  const org = record('org', 'organization', { relatedIds: ['doc'] })
  const doc = record('doc', 'document', { url: 'https://example.org', documentType: 'Link' })
  const task = record('task', 'task', { dueAt: '2027-02-01' })
  const relation = record('relation', 'relationship', { sourceId: 'task', targetId: 'org' })
  const work = buildStakeholderWorkIndex([org, doc, task, relation])
  assert.deepEqual(work.get('org').map(item => item.id), ['doc', 'task'])
  assert.deepEqual(buildStakeholderDeadlineIndex([org, doc, task, relation]).get('org').map(item => item.recordId), ['task'])
})

test('cycles in linked work terminate and funding estimates retain their certainty', () => {
  const org = record('org', 'organization')
  const funding = record('funding', 'funding', { relatedIds: ['project'], deadlines: [{ id: 'phase', name: 'Expected call', dueAt: '2027-06-01', dateStatus: 'planned' }] })
  const project = record('project', 'project', { relatedIds: ['funding', 'org'] })
  const index = buildStakeholderDeadlineIndex([org, funding, project])
  assert.equal(index.get('org').length, 1)
  assert.equal(index.get('org')[0].certainty, 'planned')
  assert.equal(matchesDeadlineRange(org, index, year2027), true)
})

test('year choices include present, next and recorded years without hidden or invalid dates', () => {
  const records = [record('org', 'organization', { nextReviewAt: '2031-01-01' }), record('task', 'task', { dueAt: '2027-02-31' }), record('deleted', 'task', { dueAt: '2040-01-01' }, { deletedAt: '2026-01-01' })]
  assert.deepEqual(deadlineYears(records, '2026-12-07'), ['2026', '2027', '2031'])
  assert.deepEqual(deadlineYears(buildStakeholderDeadlineIndex(records), '2026-12-07'), ['2026', '2027', '2031'])
})
