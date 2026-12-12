import assert from 'node:assert/strict'
import test from 'node:test'
import { directoryIndex } from '../lib/directory.js'
import { buildOverview } from '../lib/overview/model.js'
import { isLiveLocation, isOpenFollowup, matchesStakeholderChartSelection, matchesStakeholderCoverage, stakeholderCoverage } from '../lib/stakeholders.js'

const organization = id => ({ id, kind: 'organization', name: id, roles: [], status: 'active', data: {} })
const task = (id, status, data = {}) => ({ id, kind: 'task', name: id, status, data: { relatedId: 'org', dueAt: '2027-01-01', ...data } })
const site = (id, status, data = {}) => ({ id, kind: 'site', status, data: { organizationId: 'org', latitude: 0, longitude: 0, ...data } })

test('ended and deleted work cannot create follow-up coverage in charts or directory dates', () => {
  const org = organization('org')
  const ended = ['completed', 'closed', 'done', 'cancelled', 'archived'].map(status => task(status, status))
  ended.push(task('completion-evidence', 'open', { completedAt: '2026-12-01T10:00:00Z' }), { ...task('deleted', 'open'), deletedAt: '2026-12-01T10:00:00Z' })
  assert.ok(ended.every(record => !isOpenFollowup(record)))
  const records = [org, ...ended]
  const coverage = stakeholderCoverage(records)
  assert.equal(matchesStakeholderCoverage(org, 'no-followup', coverage), true)
  assert.equal(matchesStakeholderCoverage(org, 'has-followup', coverage), false)
  assert.deepEqual(buildOverview([org], { contextRecords: records }).stakeholders.noFollowup.map(record => record.id), ['org'])
  assert.equal(directoryIndex(records).nextTask.has('org'), false)

  const open = task('next', 'in-progress')
  records.push(open)
  const updated = stakeholderCoverage(records)
  assert.equal(isOpenFollowup(open), true)
  assert.equal(matchesStakeholderCoverage(org, 'no-followup', updated), false)
  assert.equal(matchesStakeholderCoverage(org, 'has-followup', updated), true)
  assert.equal(directoryIndex(records).nextTask.get('org').id, 'next')
  assert.equal(buildOverview([org], { contextRecords: records }).stakeholders.noFollowup.length, 0)
})

test('removed or incomplete locations cannot establish coverage; valid zero coordinates can', () => {
  const org = organization('org')
  const old = [site('cancelled', 'cancelled'), site('archived', 'archived'),
    { ...site('deleted', 'active'), deletedAt: '2026-12-01T10:00:00Z' }, site('partial', 'active', { longitude: null }), site('invalid', 'active', { latitude: 120 })]
  assert.ok(old.every(record => !isLiveLocation(record)))
  let coverage = stakeholderCoverage(old)
  assert.equal(matchesStakeholderCoverage(org, 'unlocated', coverage), true)
  assert.equal(matchesStakeholderCoverage(org, 'located', coverage), false)
  const current = site('current', 'active')
  coverage = stakeholderCoverage([...old, current])
  assert.deepEqual(coverage.sites.get('org'), [current])
  assert.equal(matchesStakeholderCoverage(org, 'located', coverage), true)
  assert.equal(matchesStakeholderCoverage(org, 'unlocated', coverage), false)
  assert.deepEqual(directoryIndex([...old, current]).sites.get('org').map(record => record.id), ['partial', 'invalid', 'current'])
})

test('a chart selection intersects the existing role and quality filters without replacing them', () => {
  const both = { ...organization('org'), roles: ['Customer', 'Partner'] }
  const partnerOnly = { ...organization('partner'), roles: ['Partner'] }
  const coverage = stakeholderCoverage([both, partnerOnly, site('location', 'active')])
  const roleSelection = { criteria: { role: 'Partner' }, label: 'Partner' }
  assert.equal(matchesStakeholderChartSelection(both, roleSelection, coverage), true)
  assert.equal(matchesStakeholderChartSelection({ ...both, roles: ['Customer'] }, roleSelection, coverage), false)
  const geographicSelection = { criteria: { quality: 'located' }, label: 'With coordinates' }
  const matched = [both, partnerOnly].filter(record => matchesStakeholderCoverage(record, 'no-followup', coverage)
    && matchesStakeholderChartSelection(record, geographicSelection, coverage))
  assert.deepEqual(matched.map(record => record.id), ['org'])
  assert.equal(matchesStakeholderChartSelection({ ...both, status: 'archived' }, roleSelection, coverage), false)
})
