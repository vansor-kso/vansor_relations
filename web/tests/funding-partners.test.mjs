import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeFundingPartners, suggestPartnerCandidates, partnerCoverage } from '../../shared/funding-partners.js'
import { referenceIds } from '../../shared/constants.js'
import { references } from '../lib/model.js'
import { jsonSourceRows, csvSourceRows, suggestMapping } from '../lib/import/records.js'
import { buildImportPlan } from '../lib/import/plan.js'
import { parseTable } from '../lib/import/csv.js'
import { connectedExample, importTemplate } from '../lib/import/templates.js'
import { validateRecordDraft } from '../lib/recordValidation.js'

const need = { id: 'validation', title: 'Field validation', tags: ['Maritime'], minimumCount: 2 }
const assignment = { id: 'candidate', needId: 'validation', stakeholderId: 'org', taskIds: ['task'] }
const funding = data => ({ id: 'fund', kind: 'funding', name: 'Fictional call', tags: ['RESEARCH'], data })

test('partner requirements and draft plans retain stable IDs without inventing commitment or money', () => {
  const input = { partnerNeeds: [need], partnerAssignments: [assignment] }
  const before = structuredClone(input)
  const clean = normalizeFundingPartners(input)
  assert.deepEqual(input, before)
  assert.deepEqual(normalizeFundingPartners(clean), clean)
  assert.equal(clean.partnerNeeds[0].required, true)
  assert.equal(clean.partnerAssignments[0].status, 'suggested')
  assert.equal(clean.partnerAssignments[0].budgetAmount, null)
  assert.equal(clean.partnerAssignments[0].effortDays, null)
  assert.deepEqual(clean.partnerAssignments[0].taskIds, ['task'])
  assert.deepEqual(validateRecordDraft(funding(clean)), [])
})

test('partner validation rejects dangling requirements, duplicate pairs, invalid amounts and execution metadata', () => {
  const invalid = [
    { needId: 'removed' }, { stakeholderId: '' }, { status: 'emailed' }, { budgetAmount: 1 }, { budgetAmount: -1, currency: 'EUR' },
    { effortDays: Infinity }, { effortDays: 100001 }, { currency: 'eur' }, { taskIds: [null] }, { workPlan: 'x'.repeat(8001) }, { sendEmail: true },
  ]
  for (const fields of invalid) assert.throws(() => normalizeFundingPartners({ partnerNeeds: [need], partnerAssignments: [{ ...assignment, ...fields }] }))
  assert.throws(() => normalizeFundingPartners({ partnerNeeds: [need], partnerAssignments: [assignment, { ...assignment, id: 'other' }] }), /already assigned/)
  for (const fields of [{ minimumCount: 0 }, { minimumCount: 1.5 }, { required: 'yes' }, { title: '' }, { sourceUrl: 'javascript:alert(1)' }, { sourceUrl: 'https://secret:password@example.invalid' }, { tags: [''] }, { tags: Array(31).fill('tag') }]) {
    assert.throws(() => normalizeFundingPartners({ partnerNeeds: [{ ...need, ...fields }] }))
  }
  assert.throws(() => normalizeFundingPartners({ partnerNeeds: [need, need] }), /unique identifier/)
})

test('tag suggestions are exact, explainable, access-scoped and retain do-not-contact and existing decline', () => {
  const record = funding({ partnerNeeds: [need], partnerAssignments: [{ ...assignment, status: 'declined' }] })
  const org = { id: 'org', kind: 'organization', name: 'Research team', tags: ['research', ' maritime '], data: { doNotContact: true } }
  const rows = [org, { id: 'expert', kind: 'person', name: 'Expert', tags: [], data: { expertiseTags: ['MARITIME'] } },
    { id: 'none', kind: 'organization', name: 'Unmatched', tags: ['maritime-extras'], data: {} },
    { id: 'archived', kind: 'organization', name: 'Archived', tags: ['Research'], status: 'archived', data: {} },
    { id: 'deleted', kind: 'person', name: 'Deleted', tags: ['Research'], deletedAt: '2026-01-01', data: {} },
    { id: 'wrong', kind: 'project', name: 'Wrong kind', tags: ['Research'], data: {} }]
  const suggestions = suggestPartnerCandidates(record, rows, 'validation')
  assert.deepEqual(suggestions.map(item => item.record.id), ['org', 'expert'])
  assert.deepEqual(suggestions[0].existingAssignmentIds, ['candidate'])
  assert.equal(suggestions[0].doNotContact, true)
  assert.ok(suggestions[0].reasons.some(reason => reason.includes('Funding tags')))
  assert.ok(suggestions[1].reasons.some(reason => reason.includes('Profile expertise')))
  assert.deepEqual(suggestPartnerCandidates(record, []), [])
})

test('coverage counts explicit confirmations per need and keeps optional gaps separate', () => {
  const record = funding({ partnerNeeds: [need, { ...need, id: 'optional', required: false }], partnerAssignments: [
    { ...assignment, status: 'confirmed' }, { ...assignment, id: 'two', stakeholderId: 'person', status: 'shortlisted' },
  ] })
  let coverage = partnerCoverage(record)
  assert.equal(coverage.missingCount, 1)
  assert.equal(coverage.needs[0].remaining, 1)
  assert.equal(coverage.needs[0].shortlistedCount, 1)
  record.data.partnerAssignments[1].status = 'confirmed'
  coverage = partnerCoverage(record)
  assert.equal(coverage.complete, true)
  assert.equal(coverage.requiredCount, 1)
  assert.equal(partnerCoverage(funding({})).complete, false)
})

test('nested stakeholder and task links participate in canonical graph references and import resolution', () => {
  const fund = funding({ partnerNeeds: [need], partnerAssignments: [assignment] })
  assert.deepEqual(referenceIds(fund), ['org', 'task'])
  assert.deepEqual(references(fund), ['org', 'task'])
  const existing = [{ id: 'org', kind: 'organization', name: 'Partner', data: {} }, { id: 'task', kind: 'task', name: 'Prepare validation', data: {} }]
  const byName = structuredClone(fund); byName.data.partnerAssignments[0].stakeholderId = 'Partner'; byName.data.partnerAssignments[0].taskIds = ['Prepare validation']
  const plan = buildImportPlan(jsonSourceRows([byName]), existing)
  assert.deepEqual(plan.errors, [])
  assert.equal(plan.records[0].data.partnerAssignments[0].stakeholderId, 'org')
  assert.deepEqual(plan.records[0].data.partnerAssignments[0].taskIds, ['task'])
  const wrong = buildImportPlan(jsonSourceRows([fund]), existing.map(item => item.id === 'task' ? { ...item, kind: 'document' } : item))
  assert.ok(wrong.errors.some(error => error.message.includes('task')))
})

test('partner CSV examples normalize stable requirements and resolve linked examples together', () => {
  for (const csv of [importTemplate('funding', 'starter'), importTemplate('funding', 'full'), connectedExample()]) {
    const table = parseTable(csv)
    const rows = csvSourceRows(table, suggestMapping(table.headers, 'organization', true))
    assert.deepEqual(rows.flatMap(row => row.errors), [])
    const plan = buildImportPlan(rows)
    assert.deepEqual(plan.errors, [])
    const fund = plan.records.find(record => record.kind === 'funding')
    assert.equal(fund.data.partnerNeeds[0].id, 'research-partner')
    if (csv === connectedExample()) assert.equal(fund.data.partnerAssignments[0].stakeholderId, 'guide-org')
  }
})

test('rich stakeholder profiles have typed list imports and reject invalid list shapes in the editor', () => {
  const table = parseTable(importTemplate('organization', 'full'))
  const [row] = csvSourceRows(table, suggestMapping(table.headers, 'organization', true))
  assert.deepEqual(row.errors, [])
  assert.deepEqual(row.records[0].data.expertiseTags, ['Quality assurance', 'User research'])
  assert.deepEqual(validateRecordDraft(row.records[0]), [])
  const invalid = { ...row.records[0], data: { ...row.records[0].data, expertiseTags: ['x'.repeat(101)] } }
  assert.ok(validateRecordDraft(invalid).some(error => error.field === 'expertiseTags'))
})
