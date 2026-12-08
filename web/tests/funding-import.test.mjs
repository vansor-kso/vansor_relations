import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTable, writeCsv } from '../lib/import/csv.js'
import { csvSourceRows, suggestMapping } from '../lib/import/records.js'
import { importContract } from '../lib/import/contract.js'
import { importTemplate } from '../lib/import/templates.js'
import { validateRecord } from '../../review/validation.js'

const source = (headers, row) => {
  const table = parseTable(writeCsv([headers, row]))
  return csvSourceRows(table, suggestMapping(table.headers, 'funding', true))[0]
}
const context = { user: { id: 'alice' }, members: [{ userId: 'alice', displayName: 'Alice' }], settings: {} }

test('CSV applications retain decisions, actual receipts, zero values and multiple independent dates', () => {
  const applications = [{ id: 'round', name: 'Fictional 2027 application', status: 'awarded', currency: 'EUR', requestedAmount: 1000, awardedAmount: 600, submittedAt: '2026-12-01', decisionAt: '2027-01-15',
    scheduledDates: [{ id: 'report', label: 'First report', dueAt: '2027-06-01', completed: false }, { id: 'closing', label: 'Closing report', dueAt: '2027-12-01', completed: false }],
    payments: [{ id: 'advance', amount: 0, receivedAt: '2027-02-01', reference: 'Fictional zero receipt' }, { id: 'first', amount: 300, receivedAt: '2027-03-01' }] }]
  const row = source(['kind', 'name', 'applications'], ['funding', 'Fictional programme', JSON.stringify(applications)])
  assert.deepEqual(row.errors, [])
  const normalized = validateRecord(row.records[0], context, null, true)
  assert.equal(normalized.data.applications[0].status, 'awarded')
  assert.equal(normalized.data.applications[0].payments[0].amount, 0)
  assert.equal(normalized.data.applications[0].scheduledDates.length, 2)
  assert.equal(normalized.data.applications[0].scheduledDates[0].completed, false)
  assert.equal(normalized.data.applications[0].decisionExpectedAt, '')
})

test('invalid application JSON fails during preview without creating partial financial data', () => {
  for (const applications of [[null], [{ name: 'Missing currency', requestedAmount: 0 }], [{ name: 'Bad receipt', currency: 'EUR', payments: [{ amount: 10 }] }], [{ name: 'Foreign binding', accountId: 7 }], Array.from({ length: 51 }, () => ({ name: 'Round' }))]) {
    const row = source(['kind', 'name', 'applications'], ['funding', 'Invalid fixture', JSON.stringify(applications)])
    assert.ok(row.errors.length)
    assert.equal(row.records[0].data.applications, undefined)
  }
})

test('CSV Mail rules normalize multiple exact addresses and domains without granting mailbox access', () => {
  const row = source(['kind', 'name', 'mailAddresses', 'mailDomains', 'mailTrackingEnabled', 'mailIncludeContactAddresses'],
    ['funding', 'Fictional programme', 'Finance@Example.invalid;contact@example.invalid|finance@example.invalid', '@EXAMPLE.invalid,*.invalid', 'false', 'true'])
  assert.ok(row.errors.length, 'Arbitrary wildcard domains must fail preview.')
  const valid = source(['kind', 'name', 'mailAddresses', 'mailDomains', 'mailTrackingEnabled', 'mailIncludeContactAddresses'],
    ['organization', 'Fictional partner', 'Finance@Example.invalid;contact@example.invalid|finance@example.invalid', '@EXAMPLE.invalid,*@second.example.invalid', 'false', 'true'])
  assert.deepEqual(valid.errors, [])
  assert.deepEqual(valid.records[0].data.mailAddresses, ['finance@example.invalid', 'contact@example.invalid'])
  assert.deepEqual(valid.records[0].data.mailDomains, ['example.invalid', 'second.example.invalid'])
  assert.equal(valid.records[0].data.mailTrackingEnabled, false)
  assert.equal(valid.records[0].data.mailIncludeContactAddresses, true)
  assert.equal(valid.records[0].data.accountIds, undefined)
  assert.doesNotThrow(() => validateRecord(valid.records[0], context, null, true))
  const comma = source(['kind', 'name', 'mailAddresses'], ['person', 'Example person', 'one@example.invalid,two@example.invalid'])
  assert.deepEqual(comma.errors, [])
  assert.equal(comma.records[0].data.mailAddresses.length, 2)
})

test('agent contracts and full templates expose bounded application ledgers and all four Mail match fields', () => {
  const contract = importContract()
  assert.equal(contract.structuredFields.applications.maxItems, 50)
  assert.equal(contract.structuredFields.applications.item.properties.payments.maxItems, 100)
  assert.deepEqual(contract.structuredFields.applications.item.properties.status, ['draft', 'submitted', 'awarded', 'rejected', 'withdrawn'])
  for (const [kind, definition] of Object.entries(contract.kinds)) {
    for (const field of ['mailAddresses', 'mailDomains', 'mailTrackingEnabled', 'mailIncludeContactAddresses']) assert.ok(definition.fields.some(entry => entry.key === field), `${kind}.${field}`)
    const table = parseTable(importTemplate(kind, 'full'))
    assert.ok(table.headers.length <= 128)
    for (const field of ['mailAddresses', 'mailDomains', 'mailTrackingEnabled', 'mailIncludeContactAddresses']) assert.ok(table.headers.includes(field), `${kind}.${field}`)
    assert.ok(!table.headers.includes('accountIds'))
  }
  assert.ok(parseTable(importTemplate('funding', 'starter')).headers.includes('applications'))
})
