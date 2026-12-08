import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOverview } from '../lib/overview/model.js'
import { productOverview } from '../lib/products/overview.js'
import { defaultProductPriorityRubric } from '../../shared/product-priority-rubric.js'

const today = '2027-01-01'
const options = { today, horizonDays: 30 }
const record = (id, kind, data = {}, extra = {}) => ({ id, kind, name: id, status: 'active', ownerId: 'owner-a', roles: [], priority: 'normal', data, ...extra })
const ratings = (value = 4) => ({ valueScore: value, easeScore: value, demandScore: value, fitScore: value, confidenceScore: value })
const funding = (id, data = {}, extra = {}) => record(id, 'funding', { stage: 'researching', deadlineAt: '2027-01-10', deadlineStatus: 'confirmed', ...data }, extra)
const product = (id, data = {}, extra = {}) => record(id, 'initiative', { initiativeType: 'product', stage: 'evaluating', ...data }, extra)
const ids = items => items.map(item => item.id)

test('overview separates portfolio subjects, retains stage counts and never totals incompatible money', () => {
  const records = [
    funding('EUR', { amountMax: 50000, currency: 'EUR', referenceMax: 80000000 }),
    funding('SEK', { amountMax: 50000, currency: 'SEK', amountBasis: 'loan' }),
    funding('Awarded', { stage: 'awarded' }),
    product('Product', { ...ratings(), valueAmount: 100000, currency: 'EUR', valueBasis: 'Illustrative yearly margin' }),
    product('Idea', { initiativeType: 'idea' }),
    product('Missing item type', { initiativeType: undefined }),
    product('Unsupported item type', { initiativeType: 'other' }),
    product('Application assessment', { initiativeType: 'funding', relatedId: 'EUR', ...ratings() }),
    record('Customer', 'organization', {}, { roles: ['Customer', 'Partner', 'Customer'] }),
    record('Person', 'person', {}, { roles: ['Partner'] }),
  ]
  const before = JSON.stringify(records)
  const result = buildOverview(records, options)
  assert.equal(result.funding.total, 3)
  assert.equal(result.products.total, 2)
  assert.equal(result.stakeholders.total, 2)
  assert.equal(result.stakeholders.organisations.length, 1)
  assert.equal(result.stakeholders.people.length, 1)
  assert.equal(result.funding.stages.find(stage => stage.id === 'awarded').count, 1)
  assert.deepEqual(result.stakeholders.roleCounts, [{ role: 'Partner', count: 2 }, { role: 'Customer', count: 1 }])
  assert.deepEqual(ids(result.funding.unassessed), ['SEK'])
  assert.equal(result.funding.amount, undefined)
  assert.equal(result.funding.totalValue, undefined)
  assert.equal(result.products.totalValue, undefined)
  assert.equal(result.products.records[0].data.valueBasis, 'Illustrative yearly margin')
  assert.equal(JSON.stringify(records), before, 'aggregation must not mutate record order or content')
})

test('upcoming funding counts an opportunity once while phases retain separate deadlines and certainty', () => {
  const records = [funding('Phases', { deadlineAt: '2027-01-01', deadlines: [
    { id: 'a', name: 'Stage A', dueAt: today, dateStatus: 'confirmed' },
    { id: 'b', name: 'Stage B', dueAt: '2027-01-31', dateStatus: 'confirmed' },
    { id: 'c', name: 'Stage C', dueAt: '2027-01-15', dateStatus: 'planned' },
    { id: 'd', name: 'Done', dueAt: '2027-01-04', dateStatus: 'confirmed', done: true },
    { id: 'e', name: 'Past estimate', dueAt: '2026-12-01', dateStatus: 'planned' },
  ] }), funding('Too late', { deadlineAt: '2027-02-01' }), funding('Rolling', { deadlineAt: null, deadlineStatus: 'rolling' })]
  const result = buildOverview(records, options)
  assert.deepEqual(ids(result.funding.upcoming), ['Phases'])
  assert.deepEqual(result.deadlines.upcoming.map(item => item.phaseId), ['a', 'b'])
  assert.deepEqual(result.deadlines.estimates.map(item => item.phaseId), ['c'])
  assert.equal(result.deadlines.estimates[0].isEstimate, true)
  assert.equal(result.deadlines.estimates[0].statusLabel, 'Estimate')
  assert.equal(result.deadlines.overdue.length, 0, 'a past estimate is not an overdue obligation')
  assert.deepEqual(ids(result.funding.undated), ['Rolling'])
})

test('completed work ends reminders while funding decisions keep unfinished dates visible', () => {
  const records = [
    ...['awarded', 'rejected', 'withdrawn', 'closed'].map(stage => funding(stage, { stage, deadlineAt: '2026-12-01' })),
    record('Completed task', 'task', { dueAt: '2026-12-01', completedAt: '2026-12-02' }),
    record('Won deal', 'opportunity', { stage: 'won', expectedCloseAt: '2026-12-01' }),
    record('Lost deal', 'opportunity', { stage: 'lost', expectedCloseAt: '2026-12-01' }),
    record('Finished project', 'project', { deliveryStatus: 'completed', milestones: [{ id: 'old', name: 'Old unfinished tickbox', dueAt: '2026-12-01' }] }),
    product('Completed', { stage: 'completed', dueAt: '2026-12-01' }),
    product('Parked', { stage: 'parked', dueAt: '2026-12-01' }),
    product('Completed status', { dueAt: '2026-12-01' }, { status: 'completed' }),
    record('Archived task', 'task', { dueAt: '2026-12-01' }, { status: 'archived' }),
    record('Cancelled task', 'task', { dueAt: '2026-12-01' }, { status: 'cancelled' }),
    record('Deleted task', 'task', { dueAt: '2026-12-01' }, { deletedAt: '2026-12-01T10:00:00Z' }),
  ]
  const result = buildOverview(records, options)
  assert.deepEqual(result.deadlines.all.map(item => item.recordId).sort(), ['awarded', 'closed', 'rejected', 'withdrawn'])
  assert.equal(result.attention.length, 0)
  assert.equal(result.funding.unassessed.length, 0)
  assert.equal(result.products.unassessed.length, 0)
  assert.equal(result.products.withoutNextStep.length, 0)
  assert.ok(result.products.ranked.every(item => item.inactive))
})

test('mine uses task assignee with owner fallback and retains evidence owned by colleagues', () => {
  const customer = record('My customer', 'organization', {}, { priority: 'high' })
  const myFund = funding('My funding', { eligibilityStatus: 'eligible' })
  const records = [customer, myFund,
    record('Assigned to me', 'task', { assigneeId: 'owner-a', dueAt: '2026-12-31', relatedId: customer.id }, { ownerId: 'owner-b' }),
    record('Assigned elsewhere', 'task', { assigneeId: 'owner-b', dueAt: '2026-12-31' }),
    record('Owner fallback', 'task', { dueAt: today }),
    record('Their customer', 'organization', {}, { ownerId: 'owner-b' }),
    record('Recent meeting', 'interaction', { relatedId: customer.id, completed: true, channel: 'meeting', occurredAt: '2026-12-30' }, { ownerId: 'owner-b' }),
    product('Their assessment of my fund', { initiativeType: 'funding', relatedId: myFund.id, ...ratings() }, { ownerId: 'owner-b' }),
  ]
  const result = buildOverview(records, { ...options, ownerId: 'owner-a' })
  assert.deepEqual(result.deadlines.overdue.map(item => item.recordId), ['Assigned to me'])
  assert.deepEqual(result.deadlines.upcoming.map(item => item.recordId), ['Owner fallback', myFund.id])
  assert.equal(result.stakeholders.total, 1)
  assert.equal(result.stakeholders.stale.length, 0)
  assert.equal(result.stakeholders.noFollowup.length, 0)
  assert.equal(result.funding.unassessed.length, 0)
})

test('search subjects keep independent contact, task and assessment context without widening the result set', () => {
  const customer = record('Selected customer', 'organization', {}, { priority: 'critical' })
  const fund = funding('Selected funding', { eligibilityStatus: 'eligible' })
  const context = [customer, fund, record('Unmatched customer', 'organization'),
    record('Meeting', 'interaction', { relatedId: customer.id, completed: true, channel: 'call', occurredAt: '2026-12-28' }),
    record('Undated next action', 'task', { relatedId: customer.id }),
    product('Assessment', { initiativeType: 'funding', relatedId: fund.id, ...ratings() }),
  ]
  const result = buildOverview([customer, fund], { ...options, contextRecords: context })
  assert.equal(result.stakeholders.total, 1)
  assert.equal(result.stakeholders.stale.length, 0)
  assert.equal(result.stakeholders.noFollowup.length, 0, 'undated open follow-ups still count as planned work')
  assert.equal(result.funding.unassessed.length, 0)
  assert.equal(result.products.total, 0)
  assert.equal(result.attention.length, 0)
})

test('contact freshness only uses valid past completed external interactions', () => {
  const customers = ['Note only', 'Planned meeting', 'Future contact', 'Archived contact', 'Cancelled contact', 'Status without completion', 'Unknown channel', 'Real contact', 'Old contact', 'Do not contact'].map(name => record(name, 'organization', { doNotContact: name === 'Do not contact' }, { priority: 'high' }))
  const interaction = (id, data, extra = {}) => record(id, 'interaction', { completed: true, channel: 'meeting', occurredAt: '2026-12-31', ...data }, extra)
  const result = buildOverview([...customers,
    interaction('Note', { relatedId: 'Note only', channel: 'note' }),
    interaction('Planned', { relatedId: 'Planned meeting', completed: false }),
    interaction('Future', { relatedId: 'Future contact', occurredAt: '2027-02-01' }),
    interaction('Archived', { relatedId: 'Archived contact' }, { status: 'archived' }),
    interaction('Cancelled', { relatedId: 'Cancelled contact' }, { status: 'cancelled' }),
    interaction('Status only', { relatedId: 'Status without completion', completed: false }, { status: 'completed' }),
    interaction('Unknown', { relatedId: 'Unknown channel', channel: undefined }),
    interaction('Real', { relatedId: 'Real contact', channel: 'call' }),
    interaction('Old', { relatedId: 'Old contact', occurredAt: '2026-10-01' }),
  ], options)
  assert.equal(result.stakeholders.stale.length, 9)
  assert.equal(result.stakeholders.lastContact['Real contact'], '2026-12-31')
  assert.equal(result.stakeholders.lastContact['Future contact'], null)
  assert.ok(!result.attention.some(item => item.recordId === 'Do not contact'))
})

test('newest duplicate revisions and deleted context do not inflate metrics or resurrect evidence', () => {
  const customer = record('Customer', 'organization', {}, { revision: 1 })
  const fund = funding('Fund', {}, { revision: 2 })
  const deletedAssessment = product('Assessment', { initiativeType: 'funding', relatedId: fund.id, ...ratings() }, { revision: 3, deletedAt: today })
  const oldAssessment = { ...deletedAssessment, revision: 2, deletedAt: null }
  const result = buildOverview([customer, customer, { ...fund, revision: 1 }, fund, oldAssessment, deletedAssessment,
    record('Old meeting', 'interaction', { relatedId: customer.id, completed: true, channel: 'call', occurredAt: '2026-12-31' }, { status: 'archived' }),
  ], options)
  assert.equal(result.stakeholders.total, 1)
  assert.equal(result.funding.total, 1)
  assert.equal(result.funding.records[0].revision, 2)
  assert.equal(result.funding.unassessed.length, 1)
  assert.equal(result.deadlines.upcoming.length, 1)
  assert.equal(result.stakeholders.stale.length, 1)
})

test('complete scores use the shared rubric, while partial answers and ineligible funding remain explicit', () => {
  const records = [funding('Accessible', { eligibilityStatus: 'eligible' }), funding('Ineligible', { eligibilityStatus: 'ineligible' }),
    product('Partial assessment', { initiativeType: 'funding', relatedId: 'Accessible', valueScore: 5 }),
    product('Value first', { ...ratings(1), valueScore: 5, score: 100, decisionNotes: 'Review evidence' }),
    product('Fit first', { ...ratings(1), fitScore: 5, score: 100, decisionNotes: 'Review evidence' }),
  ]
  const result = buildOverview(records, { ...options, weights: { valueScore: 100, easeScore: 0, demandScore: 0, fitScore: 0, confidenceScore: 0 } })
  assert.deepEqual(result.products.ranked.map(item => item.score), [100, 20])
  assert.equal(result.products.ranked[0].record.id, 'Value first')
  assert.equal(result.funding.unassessed.some(item => item.id === 'Accessible'), false, 'zero-weight unknown answers do not change a computed score')
  assert.ok(!result.attention.some(item => item.recordId === 'Ineligible'))
  const ordinaryRubric = buildOverview(records, options)
  assert.ok(ordinaryRubric.funding.unassessed.some(item => item.id === 'Accessible'))
  assert.ok(ordinaryRubric.attention.some(item => item.recordId === 'Accessible' && item.action === 'assess'))
})

test('attention stays bounded and includes each actionable domain despite a large funding backlog', () => {
  const records = [
    ...Array.from({ length: 20 }, (_, i) => funding(`Fund ${i}`, { eligibilityStatus: 'unassessed' })),
    ...Array.from({ length: 8 }, (_, i) => record(`Task ${i}`, 'task', { dueAt: '2026-12-01' })),
    product('Incomplete product'),
    record('Important customer', 'organization', {}, { priority: 'critical' }),
  ]
  const result = buildOverview(records, options)
  assert.equal(result.attention.length, 6)
  assert.equal(new Set(result.attention.map(item => item.recordId)).size, 6)
  assert.deepEqual(new Set(result.attention.map(item => item.kind)), new Set(['task', 'funding', 'initiative', 'stakeholder']))
  assert.equal(result.attention.filter(item => item.kind === 'funding').length, 2)
  assert.ok(result.attention.every(item => ['open', 'assess', 'followup'].includes(item.action)))
})

test('derived reminders include documents, agreement notice dates and milestones without invalid dates', () => {
  const result = buildOverview([
    record('Document', 'document', { expiresAt: '2027-01-06' }),
    record('Agreement', 'agreement', { renewalAt: '2027-02-05', noticeDays: 30 }),
    record('Project', 'project', { endAt: '2027-01-29', milestones: [{ id: 'm', name: 'Demo', dueAt: '2027-01-10' }] }),
    record('Invalid', 'task', { dueAt: '2027-02-31' }),
  ], { ...options, horizonDays: 90 })
  assert.deepEqual(result.deadlines.upcoming.map(item => item.category), ['notice', 'document', 'milestone', 'project', 'agreement'])
  assert.equal(result.deadlines.upcoming.find(item => item.category === 'notice').date, '2027-01-06')
  assert.ok(result.deadlines.upcoming.every(item => item.recordId !== 'Invalid'))
})

test('only supplied accessible records can influence summaries or disclose related names', () => {
  const fund = funding('Visible fund', { relatedIds: ['hidden-customer'] })
  const item = product('Visible product', { relatedId: 'hidden-fund', ...ratings() })
  const result = buildOverview([fund, item], options)
  assert.equal(result.stakeholders.total, 0)
  assert.equal(result.products.ranked[0].blockers.length, 0, 'an inaccessible related record cannot be inferred')
  assert.ok(!JSON.stringify(result.attention).includes('Secret customer name'))
  assert.deepEqual(ids(result.records), [fund.id, item.id])
})


test('funding application finances retain archived receipts, ownership and deletion boundaries', () => {
  const application = { id: 'round', name: 'Pilot round', status: 'awarded', currency: 'EUR', requestedAmount: 100000, awardedAmount: 80000, payments: [{ id: 'first', amount: 20000, receivedAt: '2026-12-01' }] }
  const archived = funding('Archived award', { applications: [application] }, { status: 'archived' })
  const otherOwner = funding('Colleague award', { applications: [{ ...application, currency: 'SEK' }] }, { ownerId: 'owner-b' })
  const removed = funding('Deleted award', { applications: [application] }, { deletedAt: '2026-12-01' })
  const result = buildOverview([archived, otherOwner, removed], { ...options, ownerId: 'owner-a' })
  assert.equal(result.funding.total, 0, 'active opportunity counts exclude archived history')
  assert.equal(result.funding.applications.counts.applications, 1)
  assert.deepEqual(result.funding.applications.currencies.map(group => [group.currency, group.requested, group.awarded, group.received, group.outstanding]), [['EUR', 100000, 80000, 20000, 60000]])
})

test('post-award reports remain in Overview and expected decisions stay estimates', () => {
  const applications = [{ id: 'award', name: 'Awarded pilot', status: 'awarded', decisionExpectedAt: '2027-01-03', scheduledDates: [
    { id: 'report', label: 'Progress report', dueAt: '2027-01-10', completed: false },
    { id: 'complete', label: 'Signed contract', dueAt: '2027-01-02', completed: true },
  ] }, { id: 'pending', name: 'New round', status: 'submitted', decisionExpectedAt: '2027-01-15', scheduledDates: [] }]
  const result = buildOverview([funding('Pilot programme', { stage: 'awarded', deadlineAt: '', applications })], options)
  assert.equal(result.deadlines.upcoming.length, 1)
  assert.match(result.deadlines.upcoming[0].label, /Progress report/)
  assert.equal(result.deadlines.estimates.length, 1)
  assert.match(result.deadlines.estimates[0].label, /New round/)
  assert.equal(result.funding.upcoming.length, 1)
  assert.equal(result.attention[0].action, 'open')
  assert.match(result.attention[0].reason, /remaining funding work/)
  assert.doesNotMatch(result.attention[0].reason, /whether we can apply/)
})


test('custom product criteria drive Overview priorities and attention without changing funding assessments', () => {
  const productPriorityRubric = defaultProductPriorityRubric()
  for (const criterion of productPriorityRubric.criteria) criterion.weight = criterion.key === 'fitScore' ? 100 : 0
  const weights = { valueScore: 100, easeScore: 0, demandScore: 0, fitScore: 0, confidenceScore: 0 }
  const records = [
    product('High commercial value', { ...ratings(1), valueScore: 5, decisionNotes: 'Review evidence' }),
    product('Strong strategic fit', { fitScore: 5, decisionNotes: 'Prepare pilot' }),
    product('Fit not answered', { valueScore: 5, decisionNotes: 'Gather fit evidence' }),
    funding('Eligible grant', { eligibilityStatus: 'eligible' }),
    product('Grant assessment', { initiativeType: 'funding', relatedId: 'Eligible grant', valueScore: 5 }),
  ]
  const result = buildOverview(records, { ...options, weights, productPriorityRubric })
  const summary = productOverview(result.products.ranked)
  assert.deepEqual(summary.topProducts.map(item => [item.record.id, item.score]), [
    ['Strong strategic fit', 100], ['High commercial value', 20],
  ])
  assert.equal(summary.counts.needsAssessment, 1)
  assert.equal(result.products.ranked.find(item => item.record.id === 'Strong strategic fit').total, 1)
  assert.ok(result.attention.some(item => item.recordId === 'Fit not answered' && item.action === 'assess'))
  assert.equal(result.funding.unassessed.length, 0, 'funding retains its own 100% value rubric')
})
