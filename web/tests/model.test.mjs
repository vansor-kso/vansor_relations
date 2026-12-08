import assert from 'node:assert/strict'
import test from 'node:test'
import { lastContact, parseCsv, references, safeUrl, isLocated } from '../lib/model.js'

test('CSV preserves graph source IDs, quoted commas, embedded newlines and escaped quotes', () => {
  const rows = parseCsv('id,kind,name,organizationId,description\r\nold-org,organization,"North, South",,"Line one\nLine ""two"""\r\nold-person,person,Alex,old-org,Contact\r\n')
  assert.equal(rows[0].id, 'old-org')
  assert.equal(rows[0].name, 'North, South')
  assert.equal(rows[0].data.description, 'Line one\nLine "two"')
  assert.equal(rows[1].data.organizationId, 'old-org')
})

test('CSV rejects malformed structure before an import can be confirmed', () => {
  assert.throws(() => parseCsv('name\n"Unclosed'), /unclosed/)
  assert.throws(() => parseCsv('email\nhello@example.invalid'), /name column/)
  assert.throws(() => parseCsv('name,kind\nExtra,organization,unexpected'), /expected 2/)
  assert.throws(() => parseCsv('name,name\nOne,Two'), /unique/)
})

test('Unfamiliar CSV columns are retained as custom values instead of silently discarded', () => {
  const [record] = parseCsv('name,market_focus,registry_reference\nExample,Arctic,REG-123')
  assert.deepEqual(record.data.customFields, { market_focus: 'Arctic', registry_reference: 'REG-123' })
})

test('CSV handles UTF-8 BOM, semicolon-separated roles and numeric coordinates', () => {
  const [record] = parseCsv('\uFEFFname,kind,roles,tags,latitude,longitude\nOffice,site,Customer;Partner,Arctic;radar,55.68,12.57')
  assert.deepEqual(record.roles, ['Customer', 'Partner'])
  assert.deepEqual(record.tags, ['Arctic', 'radar'])
  assert.equal(record.data.latitude, 55.68)
  assert.equal(record.data.longitude, 12.57)
})

test('Flat organisation spreadsheets produce linked canonical location records', () => {
  const [organisation, site] = parseCsv('name,city,country,latitude,longitude\nExample Port,Copenhagen,Denmark,55.68,12.57')
  assert.equal(organisation.kind, 'organization')
  assert.equal(organisation.data.city, undefined)
  assert.equal(organisation.data.latitude, undefined)
  assert.equal(site.kind, 'site')
  assert.equal(site.data.organizationId, organisation.id)
  assert.equal(site.data.city, 'Copenhagen')
  assert.equal(site.data.latitude, 55.68)
  assert.equal(site.data.precision, 'unknown')
})

test('Flat person locations keep an existing source ID and a person link', () => {
  const [person, site] = parseCsv('id,kind,name,country\ncontact-1,person,Alex,Denmark')
  assert.equal(person.id, 'contact-1')
  assert.equal(site.data.personId, 'contact-1')
  assert.equal(site.data.organizationId, undefined)
  assert.equal(site.data.latitude, null)
  assert.equal(site.data.longitude, null)
})

test('Last-contact date ignores drafts and internal notes even when they are newer', () => {
  const records = [
    { kind: 'interaction', data: { relatedIds: ['org'], occurredAt: '2026-12-01', channel: 'call', completed: true } },
    { kind: 'interaction', data: { relatedIds: ['org'], occurredAt: '2026-12-07', channel: 'note', completed: true } },
    { kind: 'interaction', data: { relatedIds: ['org'], occurredAt: '2026-12-08', channel: 'meeting', completed: false } },
    { kind: 'interaction', data: { relatedIds: ['different-org'], occurredAt: '2026-12-06', channel: 'email', completed: true } },
  ]
  assert.equal(lastContact('org', records), '2026-12-01')
  assert.equal(lastContact('unknown', records), null)
})

test('Reference graph collects and deduplicates all canonical links', () => {
  assert.deepEqual(references({ data: { organizationId: 'org', relatedId: 'org', sourceId: 'person', documentId: 'doc', relatedIds: ['person', 'project'] } }), ['org', 'person', 'doc', 'project'])
})

test('External links cannot introduce script, data or file protocols', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '')
  assert.equal(safeUrl('data:text/html,test'), '')
  assert.equal(safeUrl('file:///etc/passwd'), '')
  assert.equal(safeUrl('https://example.invalid/path'), 'https://example.invalid/path')
})

test('An absent or nonnumeric coordinate never becomes a map point at zero', () => {
  assert.equal(isLocated({ kind: 'site', data: { latitude: null, longitude: null } }), false)
  assert.equal(isLocated({ kind: 'site', data: { latitude: '', longitude: '' } }), false)
  assert.equal(isLocated({ kind: 'site', data: { latitude: 0, longitude: 0 } }), true)
})
