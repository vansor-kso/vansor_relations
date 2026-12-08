import test from 'node:test'
import assert from 'node:assert/strict'
import { filterStakeholderGraph, stakeholderGraph, shortLabel } from '../lib/mindmap/model.js'
import { connectionPath, graphBounds, layoutStakeholders, topologyKey, NODE_HEIGHT, NODE_WIDTH } from '../lib/mindmap/layout.js'

const record = (id, kind, data = {}, extra = {}) => ({ id, kind, name: id, status: 'active', roles: [], priority: 'normal', data, ...extra })
const relationship = (id, sourceId, targetId, type = 'Partner of', data = {}) => record(id, 'relationship', { sourceId, targetId, relationshipType: type, ...data })
const fixtures = () => [record('alpha', 'organization', { industry: 'Sensors' }, { roles: ['Customer'], priority: 'high' }),
  record('beta', 'organization', {}, { roles: ['Partner'] }), record('carol', 'person', { organizationId: 'alpha', jobTitle: 'Engineer', email: 'carol@example.org' }),
  record('isolated', 'person'), relationship('partnership', 'alpha', 'beta')]

test('mindmap retains every active stakeholder, including unlocated and disconnected address-book entries', () => {
  const graph = stakeholderGraph([...fixtures(), record('gone', 'person', {}, { deletedAt: '2026-01-01' }), record('old', 'organization', {}, { status: 'archived' }), record('fund', 'funding')])
  assert.deepEqual(graph.nodes.map(node => node.id), ['alpha', 'beta', 'carol', 'isolated'])
  assert.equal(graph.nodes.find(node => node.id === 'isolated').connectionCount, 0)
  assert.equal(graph.edges.length, 2)
})

test('mindmap derives employment only from an accessible person and organisation and deduplicates explicit Works at', () => {
  const graph = stakeholderGraph([...fixtures(), relationship('employment', 'carol', 'alpha', 'Works at')])
  const employment = graph.edges.filter(edge => edge.sourceId === 'carol' && edge.targetId === 'alpha')
  assert.equal(employment.length, 1)
  assert.equal(employment[0].derived, false)
  assert.equal(employment[0].recordId, 'employment')
  const orphan = stakeholderGraph([record('person', 'person', { organizationId: 'private-company' }), relationship('bad', 'person', 'private-company')])
  assert.equal(orphan.edges.length, 0)
  assert.equal(orphan.nodes[0].organization, '')
  assert.equal(orphan.nodes[0].connectionCount, 0)
})

test('deleted links, missing endpoints and self-loops do not invent visible graph connections', () => {
  const graph = stakeholderGraph([record('a', 'organization'), record('b', 'person'),
    relationship('missing', 'a', 'hidden'), relationship('self', 'a', 'a'),
    { ...relationship('deleted', 'a', 'b'), deletedAt: '2026-01-01' }])
  assert.equal(graph.edges.length, 0)
  assert.equal(graph.nodes.length, 2)
  assert.equal(graph.nodes.every(node => node.connectionCount === 0), true)
})

test('relationship direction, type and distinct parallel records are retained for inspection', () => {
  const graph = stakeholderGraph([record('a', 'organization'), record('b', 'organization'),
    relationship('funding', 'a', 'b', 'Funds', { strength: 'strong', rationale: 'Joint research', evidenceUrl: 'https://example.org' }),
    relationship('supply', 'b', 'a', 'Supplies')])
  const edge = graph.edges.find(item => item.id === 'funding')
  assert.equal(edge.sourceName, 'a'); assert.equal(edge.targetName, 'b')
  assert.equal(edge.notes, 'Joint research'); assert.equal(edge.strength, 'strong')
  assert.equal(graph.edges.length, 2)
  assert.equal(graph.nodes[0].connectionCount, 1)
})

test('search can retain neighbouring context and can be narrowed to direct matches', () => {
  const graph = stakeholderGraph(fixtures())
  const context = filterStakeholderGraph(graph, { search: 'carol@example.org' })
  assert.deepEqual(context.nodes.map(node => node.id), ['alpha', 'carol'])
  assert.equal(context.nodes[0].context, true)
  assert.equal(context.matchedCount, 1)
  assert.equal(context.edges.length, 1)
  const strict = filterStakeholderGraph(graph, { search: 'engineer', context: false })
  assert.deepEqual(strict.nodes.map(node => node.id), ['carol'])
  assert.equal(strict.edges.length, 0)
})

test('combined kind, role, importance and relationship filters keep only valid visible endpoints', () => {
  const graph = stakeholderGraph(fixtures())
  assert.deepEqual(filterStakeholderGraph(graph, { kind: 'organization', role: 'Customer', priority: 'high' }).nodes.map(node => node.id), ['alpha'])
  assert.deepEqual(filterStakeholderGraph(graph, { connectionType: 'Works at' }).nodes.map(node => node.id), ['alpha', 'carol'])
  const people = filterStakeholderGraph(graph, { kind: 'person' })
  assert.equal(people.nodes.length, 2)
  assert.equal(people.edges.length, 0)
  assert.equal(filterStakeholderGraph(graph, { connectedOnly: true }).nodes.some(node => node.id === 'isolated'), false)
})

test('one- and two-step neighbourhood focus terminates on cycles and never retains dangling edges', () => {
  const records = ['a', 'b', 'c', 'd', 'outside'].map(id => record(id, 'organization'))
  const graph = stakeholderGraph([...records, relationship('ab', 'a', 'b'), relationship('bc', 'b', 'c'), relationship('cd', 'c', 'd'), relationship('db', 'd', 'b')])
  assert.deepEqual(filterStakeholderGraph(graph, { focusId: 'a', depth: 1 }).nodes.map(node => node.id), ['a', 'b'])
  const two = filterStakeholderGraph(graph, { focusId: 'a', depth: 2 })
  assert.deepEqual(two.nodes.map(node => node.id), ['a', 'b', 'c', 'd'])
  const ids = new Set(two.nodes.map(node => node.id))
  assert.equal(two.edges.every(edge => ids.has(edge.sourceId) && ids.has(edge.targetId)), true)
  assert.equal(filterStakeholderGraph(graph, { focusId: 'missing' }).nodes.length, 0)
})

test('hover facts use visible member names, permitted organisations and explicitly linked dates', () => {
  const records = [record('org', 'organization', {}, { ownerId: 'member' }), record('person', 'person', { organizationId: 'org' }),
    record('task', 'task', { relatedId: 'person', dueAt: '2027-01-12' }),
    record('overdue', 'task', { relatedId: 'org', dueAt: '2026-01-01' }),
    record('done', 'task', { relatedId: 'org', dueAt: '2027-01-02', completedAt: '2026-12-01' }),
    record('unrelated', 'task', { relatedId: 'hidden-record', dueAt: '2027-01-01' })]
  const graph = stakeholderGraph(records, [{ userId: 'member', displayName: 'Alex' }], '2026-12-07')
  const org = graph.nodes.find(node => node.id === 'org')
  assert.equal(org.owner, 'Alex'); assert.equal(org.nextDeadline.recordId, 'task'); assert.equal(org.overdueCount, 1)
  assert.equal(graph.nodes.find(node => node.id === 'person').organization, 'org')
})

test('branch layout is deterministic, complete and non-overlapping for disconnected and connected records', () => {
  const graph = stakeholderGraph(fixtures())
  const positions = layoutStakeholders(graph.nodes, graph.edges)
  assert.deepEqual(positions, layoutStakeholders([...graph.nodes].reverse(), [...graph.edges].reverse()))
  assert.equal(positions.size, graph.nodes.length)
  for (const [id, point] of positions) {
    assert.equal(Number.isFinite(point.x) && Number.isFinite(point.y), true)
    for (const [otherId, other] of positions) if (otherId !== id) {
      assert.equal(Math.abs(point.x - other.x) >= NODE_WIDTH || Math.abs(point.y - other.y) >= NODE_HEIGHT, true)
    }
  }
  const bounds = graphBounds(positions)
  for (const point of positions.values()) {
    assert.equal(point.x >= bounds.x && point.x + NODE_WIDTH <= bounds.x + bounds.width, true)
    assert.equal(point.y >= bounds.y && point.y + NODE_HEIGHT <= bounds.y + bounds.height, true)
  }
})

test('layout keeps a large address book complete without quadratic force simulation', () => {
  const records = Array.from({ length: 600 }, (_, index) => record(`org-${String(index).padStart(3, '0')}`, 'organization'))
  const links = Array.from({ length: 100 }, (_, index) => relationship(`r-${index}`, records[index].id, records[index + 1].id))
  const graph = stakeholderGraph([...records, ...links])
  const positions = layoutStakeholders(graph.nodes, graph.edges)
  assert.equal(positions.size, 600)
  assert.equal(new Set([...positions.values()].map(point => `${point.x},${point.y}`)).size, 600)
})

test('parallel and reverse connection paths remain directional, finite and distinguishable', () => {
  const source = { x: 0, y: 0 }; const target = { x: 350, y: 100 }
  const forward = connectionPath(source, target); const reverse = connectionPath(target, source)
  assert.notEqual(forward.path, reverse.path)
  assert.notEqual(forward.path, connectionPath(source, target, 12).path)
  assert.equal(forward.path.includes('NaN'), false)
  assert.notEqual(connectionPath(source, { x: 0, y: 150 }).path, '')
  assert.equal(connectionPath(source, null).path, '')
  assert.deepEqual(layoutStakeholders([], []), new Map())
  assert.equal(shortLabel('A long customer name', 8), 'A long…')
})

test('contact preferences remain present in node summaries without hiding the address-book facts', () => {
  const graph = stakeholderGraph([record('person', 'person', { doNotContact: true, email: 'person@example.org', phone: '+45 12345678' })])
  assert.equal(graph.nodes[0].doNotContact, true)
  assert.equal(graph.nodes[0].email, 'person@example.org')
  assert.equal(graph.nodes[0].phone, '+45 12345678')
  assert.equal(graph.nodes[0].status, 'active')
})


test('data refreshes and renames preserve a layout while endpoint changes invalidate its topology', () => {
  const graph = stakeholderGraph(fixtures())
  const refreshed = { nodes: [...graph.nodes].reverse().map(node => ({ ...node, name: node.name + ' updated', overdueCount: 2 })), edges: [...graph.edges].reverse().map(edge => ({ ...edge, notes: 'Updated notes' })) }
  assert.equal(topologyKey(graph), topologyKey(refreshed))
  assert.notEqual(topologyKey(graph), topologyKey({ ...graph, nodes: graph.nodes.slice(1) }))
  assert.notEqual(topologyKey(graph), topologyKey({ ...graph, edges: graph.edges.map((edge, index) => index ? edge : { ...edge, targetId: 'isolated' }) }))
})
