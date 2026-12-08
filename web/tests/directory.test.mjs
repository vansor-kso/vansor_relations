import assert from 'node:assert/strict'
import test from 'node:test'
import { directoryCsv, directoryIndex, matchesDirectoryDetails, sortDirectory } from '../lib/directory.js'
import { duplicateGroups, qualityQueues } from '../lib/data-quality.js'
const organization = (id, name, data = {}) => ({ id, kind: 'organization', name, status: 'active', priority: 'normal', roles: [], tags: [], data })

test('directory indexes ignore archived work and internal notes when finding the next external action', () => {
  const records = [organization('a', 'Alpha'),
    { id: 'site', kind: 'site', data: { organizationId: 'a', city: 'Nuuk', country: 'Greenland' } },
    { id: 'early', kind: 'task', data: { relatedId: 'a', dueAt: '2026-12-08' } },
    { id: 'late', kind: 'task', data: { relatedId: 'a', dueAt: '2026-12-20' } },
    { id: 'old', kind: 'task', status: 'archived', data: { relatedId: 'a', dueAt: '2026-01-01' } },
    { id: 'note', kind: 'interaction', data: { relatedIds: ['a'], completed: true, channel: 'note', occurredAt: '2026-12-07' } },
    { id: 'call', kind: 'interaction', data: { relatedIds: ['a'], completed: true, channel: 'call', occurredAt: '2026-12-01' } }]
  const index = directoryIndex(records)
  assert.equal(index.sites.get('a')[0].name, undefined)
  assert.equal(index.nextTask.get('a').id, 'early')
  assert.equal(index.contact.get('a'), '2026-12-01')
  assert.equal(matchesDirectoryDetails(records[0], { country: 'Greenland' }, index), true)
  assert.equal(matchesDirectoryDetails(records[0], { country: 'Denmark' }, index), false)
})

test('directory sorts importance and deadlines and neutralizes all exported spreadsheet cells', () => {
  const a = organization('a', '=HYPERLINK("bad")'); const b = { ...organization('b', 'Beta'), priority: 'critical' }
  const index = directoryIndex([a, b])
  assert.deepEqual(sortDirectory([a, b], 'importance', index).map(record => record.id), ['b', 'a'])
  assert.ok(directoryCsv([a], index).includes("'=HYPERLINK"))
  assert.ok(!directoryCsv([a], index).includes('Beta'))
})

test('duplicate groups stay within one kind and surface shared registration or website evidence', () => {
  const a = organization('a', 'Alpha', { registrationId: 'DK-123', website: 'https://www.example.invalid/a', email: 'shared@example.invalid' })
  const b = organization('b', 'Different', { registrationId: 'DK-123', website: 'https://example.invalid/b' })
  const person = { ...organization('p', 'Person', { email: 'shared@example.invalid' }), kind: 'person' }
  const groups = duplicateGroups([a, b, person, { ...b, id: 'old', status: 'archived' }])
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].records.map(record => record.id), ['a', 'b'])
  assert.equal(groups[0].reason, 'Registration ID')
})

test('quality queues explain due reviews missing contacts and unlinked documents', () => {
  const a = organization('a', 'Alpha', { nextReviewAt: '2026-12-07', relationshipHealth: 'at-risk' })
  const document = { id: 'doc', kind: 'document', status: 'active', data: { expiresAt: '2026-12-01' } }
  const queues = qualityQueues([a, document], '2026-12-07')
  for (const key of ['review', 'risk', 'contact', 'document', 'unlinked']) assert.equal(queues.find(queue => queue.key === key).records.length, 1)
  const linked = qualityQueues([a, document, { id: 'agreement', kind: 'agreement', data: { documentId: 'doc' } }], '2026-12-07')
  assert.equal(linked.find(queue => queue.key === 'unlinked').records.length, 0)
})
