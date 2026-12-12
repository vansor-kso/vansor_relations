import test from 'node:test'
import assert from 'node:assert/strict'
import { cardSnapshot, taskSnapshot, deckSyncDecision, outgoingSnapshot, selectedDeckSnapshot, cleanDeckDescription, boardUsers } from '../lib/integrations/deck-model.js'

const local = () => taskSnapshot({ name: 'Prepare proposal', status: 'open', tags: ['Maritime', '2027'], data: { description: 'Call the partner', startAt: '2027-01-02', dueAt: '2027-01-06T15:00:00+01:00', assigneeId: 'anna', assigneeIds: ['anna', 'bo'] } })
const card = () => ({ title: 'Prepare proposal', description: 'Call the partner', startdate: '2027-01-02T00:00:00Z', duedate: '2027-01-06T14:00:00Z', done: null, labels: [{ id: 2, title: '2027' }, { id: 1, title: 'Maritime' }], assignedUsers: [{ type: 0, participant: { uid: 'bo' } }, { type: 0, participant: { uid: 'anna' } }] })

test('Deck round-trip preserves offset-aware dates, multiple users and unordered labels', () => {
  assert.deepEqual(cardSnapshot(card()), local())
})

test('a Relations-only task change requests an outward update', () => {
  const baseline = { local: local(), remote: local() }
  assert.deepEqual(deckSyncDecision({ ...local(), duedate: '2027-02-01T10:00:00.000Z' }, local(), baseline), { action: 'push', localChanges: ['duedate'], remoteChanges: [] })
})

test('a Deck-only title, completion and user change requests an inward update', () => {
  const remote = { ...local(), title: 'Submit proposal', done: true, assignees: ['bo'] }
  const decision = deckSyncDecision(local(), remote, { local: local(), remote: local() })
  assert.equal(decision.action, 'pull')
  assert.deepEqual(decision.remoteChanges, ['title', 'done', 'assignees'])
})

test('simultaneous edits remain a conflict, including edits to different fields', () => {
  const decision = deckSyncDecision({ ...local(), description: 'Changed here' }, { ...local(), title: 'Changed there' }, { local: local(), remote: local() })
  assert.equal(decision.action, 'conflict')
})

test('an unchanged snapshot and an unreviewed legacy link have different states', () => {
  assert.equal(deckSyncDecision(local(), local(), { local: local(), remote: local() }).action, 'none')
  assert.equal(deckSyncDecision(local(), local(), null).action, 'review')
})

test('external board users remain assigned when a workspace user edits local assignees', () => {
  const result = outgoingSnapshot({ ...local(), assignees: ['bo'] }, { ...local(), assignees: ['anna', 'supplier-user'] }, ['anna', 'bo'])
  assert.deepEqual(result.assignees, ['bo', 'supplier-user'])
})

test('group assignments are not incorrectly treated as individual user identifiers', () => {
  const remote = card()
  remote.assignedUsers.push({ type: 1, participant: { uid: 'contractors' } })
  assert.deepEqual(cardSnapshot(remote).assignees, ['anna', 'bo'])
})

test('legacy and Workspace source footers normalize to the same task without a spurious sync', () => {
  const description = '# Proposal\n\n[Brief](https://example.invalid/brief)'
  const snapshots = ['Relations', 'Workspace'].map(name => {
    const footer = `\n\n[Open the source record in ${name}](https://cloud.example.invalid/#tasks/record)\n<!-- vansor-relations:${'a'.repeat(64)} -->`
    assert.equal(cleanDeckDescription(description + footer), description)
    return cardSnapshot({ ...card(), description: description + footer })
  })
  assert.deepEqual(snapshots[0], snapshots[1])
  assert.equal(deckSyncDecision(snapshots[0], snapshots[1], { local: snapshots[0], remote: snapshots[0] }).action, 'none')
  assert.equal(cleanDeckDescription(description), description)
})

test('footer removal still requires the exact durable marker and leaves human text intact', () => {
  for (const name of ['Relations', 'Workspace']) {
    const link = `[Open the source record in ${name}](https://cloud.example.invalid/#tasks/record)`
    for (const text of [link, `${link}\n<!-- vansor-workspace:${'a'.repeat(64)} -->`, `${link}\n<!-- vansor-relations:short -->`, `${link}\n<!-- vansor-relations:${'a'.repeat(64)} -->\nHuman follow-up`]) {
      assert.equal(cleanDeckDescription(text), text)
    }
  }
})

test('board owner is available once even when also listed among board users', () => {
  assert.deepEqual(boardUsers({ owner: { uid: 'anna', displayname: 'Anna' }, users: [{ uid: 'anna', displayname: 'Anna' }, { uid: 'bo', displayname: 'Bo' }] }), [{ id: 'anna', name: 'Anna' }, { id: 'bo', name: 'Bo' }])
})

test('clearing a deadline, all tags and all workspace assignees remains a real update', () => {
  const empty = { ...local(), duedate: null, tags: [], assignees: [] }
  assert.deepEqual(deckSyncDecision(empty, local(), { local: local(), remote: local() }).localChanges, ['duedate', 'tags', 'assignees'])
})

test('checkbox selection order and duplicate selections do not create false write conflicts', () => {
  const selected = selectedDeckSnapshot(local(), { tags: ['To review', '2027', 'Review demo', '2027'], assignees: ['bo', 'anna', 'bo'] })
  assert.deepEqual(selected.tags, ['2027', 'Review demo', 'To review'])
  assert.deepEqual(selected.assignees, ['anna', 'bo'])
})
