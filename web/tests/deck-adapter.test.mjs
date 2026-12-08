import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

// Only the session/router helpers are substituted. The actual adapter and its
// same-origin transport execute against deterministic request/response fixtures.
const bundle = await build({
  stdin: { contents: "export * from './web/lib/integrations/deck-sync.js'; export {executeDeckConnection} from './web/lib/integrations/deck.js'", resolveDir: process.cwd(), sourcefile: 'deck-adapter-test.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'fixture-session', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/(router|auth)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path.endsWith('/router')
      ? "export const generateUrl = path => '/index.php' + path;" : "export const getRequestToken = () => 'fictional-token';" }))
  } }],
})
const adapter = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

/** Install a private in-memory REST fixture and restore globals after each test. */
function fixture(t) {
  const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  globalThis.window = { location: { origin: 'https://nextcloud.example.invalid', href: 'https://nextcloud.example.invalid/index.php/apps/vansor_relations/' },
    VANSOR_CONFIG: { mode: 'nextcloud', apiBase: '/api/v1', requestToken: 'fictional-token' } }
  globalThis.document = { head: { dataset: {} } }
  t.after(() => { Object.assign(globalThis, original) })
  const marker = `<!-- vansor-relations:${'a'.repeat(64)} -->`
  const local = { title: 'Fictional proposal task', description: 'Prepare documents', startdate: '2027-01-02T09:00:00.000Z', duedate: '2027-01-06T14:00:00.000Z', done: false, tags: ['Proposal'], assignees: ['alice'] }
  const data = { requests: [], local, marker, cards: [], labels: [], errors: [], connection: { status: 'not-connected' }, revision: 3,
    mutateAfterLabel: false, previewMemberIds: ['alice'], previewMembershipFailure: false }
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  globalThis.fetch = async (target, options = {}) => {
    const path = new URL(target, window.location.href).pathname
    const method = options.method || 'GET'; const body = options.body ? JSON.parse(options.body) : null
    data.requests.push({ path, method, body })
    if (path === '/api/v1/integrations/records/task/deck/plan') {
      assert.deepEqual(body, { automatic: true })
      data.connection = { status: 'pending', automatic: true, boardId: 1, stackId: 2 }
      return json({ ...data.connection, recordRevision: data.revision, requestId: 'fixture-auto-request' })
    }
    if (path === '/api/v1/integrations/records/task/deck/result') {
      data.errors.push(body); data.connection = { ...data.connection, ...body }; return json({ deck: data.connection })
    }
    if (path === '/api/v1/integrations/records/task/deck/exchange') return json({ record: { id: 'task', kind: 'task', revision: data.revision },
      connection: data.connection, local, memberIds: ['alice'], marker, sourceUrl: 'https://nextcloud.example.invalid/#tasks/task' })
    if (path.endsWith('/deck/exchange/preview')) {
      if (data.previewMembershipFailure) return json({ error: { code: 'membership_unavailable', message: 'A selected workspace member could not be verified.' } }, 503)
      data.preview = body; return json({ token: 'fixture-preview', memberIds: data.previewMemberIds, memberIdsComplete: false })
    }
    if (path.endsWith('/deck/exchange/commit')) {
      data.connection = { ...data.preview, status: 'linked', baseline: { local, remote: body.snapshot } }; data.revision++
      return json({ changed: true, status: 'synced', connection: data.connection, record: { id: 'task', revision: data.revision } })
    }
    const route = path.replace('/index.php/apps/deck/api/v1.0', '')
    if (route === '/boards/1' && method === 'GET') return json({ id: 1, owner: { uid: 'alice' }, users: [{ uid: 'alice' }], permissions: { PERMISSION_EDIT: true }, labels: data.labels })
    if (route === '/boards/1/stacks' && method === 'GET') return json([2, 3].map(id => ({ id, cards: data.cards.filter(card => card.stackId === id) })))
    if (route === '/boards/1/labels' && method === 'POST') {
      const label = { id: data.labels.length + 1, ...body }; data.labels.push(label)
      if (data.mutateAfterLabel) data.cards[0].title = 'A separate edit in Deck'
      return json(label)
    }
    if (route === '/boards/1/stacks/2/cards' && method === 'POST') {
      const card = { id: data.cards.length + 11, stackId: 2, owner: 'alice', labels: [], assignedUsers: [], done: null, ...body }
      data.cards.push(card); return json(card)
    }
    const match = route.match(/^\/boards\/1\/stacks\/(\d+)\/cards\/(\d+)(?:\/(\w+))?$/)
    if (match) {
      const card = data.cards.find(card => card.id === Number(match[2]) && card.stackId === Number(match[1]))
      if (!card) return json({ error: 'Missing fixture card' }, 404)
      if (method === 'GET') return json(card)
      if (method === 'PUT' && !match[3]) Object.assign(card, body)
      else if (method === 'PUT' && match[3] === 'assignLabel') card.labels.push(data.labels.find(label => label.id === body.labelId))
      else if (method === 'PUT' && match[3] === 'removeLabel') card.labels = card.labels.filter(label => label.id !== body.labelId)
      else if (method === 'PUT' && match[3] === 'assignUser') card.assignedUsers.push({ type: 0, participant: { uid: body.userId } })
      else if (method === 'PUT' && match[3] === 'unassignUser') card.assignedUsers = card.assignedUsers.filter(user => user.participant.uid !== body.userId)
      else throw new Error(`Unexpected fixture operation ${method} ${route}`)
      return json(card)
    }
    throw new Error(`Unexpected fixture request ${method} ${path}`)
  }
  return data
}

test('automatic Deck creation uses the saved destination and exports complete task fields once', async t => {
  const data = fixture(t)
  const result = await adapter.connectAutomaticDeckTask('task')
  assert.equal(result.status, 'synced')
  assert.equal(data.cards.length, 1)
  assert.equal(data.cards[0].startdate, data.local.startdate)
  assert.equal(data.cards[0].duedate, data.local.duedate)
  assert.deepEqual(data.cards[0].labels.map(label => label.title), ['Proposal'])
  assert.deepEqual(data.cards[0].assignedUsers.map(user => user.participant.uid), ['alice'])
  assert.ok(data.cards[0].description.includes('#tasks/task'))
  assert.ok(data.cards[0].description.includes(data.marker))
  await adapter.connectDeckTask('task', 1, 2)
  assert.equal(data.requests.filter(request => request.method === 'POST' && request.path.endsWith('/stacks/2/cards')).length, 1)
})

test('automatic Deck creation reports an unavailable assignee before writing a partial card', async t => {
  const data = fixture(t); data.local.assignees = ['outside-board']
  await assert.rejects(adapter.connectAutomaticDeckTask('task'), /not a member/)
  assert.equal(data.cards.length, 0)
  assert.equal(data.errors[0].status, 'error')
  assert.equal(data.errors[0].requestId, 'fixture-auto-request')
  assert.equal(data.connection.automatic, true)
})

test('retrying a lost Deck creation finds a card moved to another list without creating a duplicate', async t => {
  const data = fixture(t)
  data.cards.push({ id: 11, stackId: 3, description: `Existing card\n${data.marker}`, labels: [], assignedUsers: [] })
  const recovered = await adapter.executeDeckConnection({ boardId: 1, stackId: 2, marker: data.marker })
  assert.equal(recovered.id, 11); assert.equal(recovered.stackId, 3)
  assert.equal(data.requests.filter(request => request.method === 'POST').length, 0)
  await assert.rejects(adapter.connectDeckTask('task', 1, 2), /another list/)
  assert.equal(data.cards.length, 1)
})

test('a concurrent Deck edit during label preparation prevents an automatic card overwrite', async t => {
  const data = fixture(t); data.mutateAfterLabel = true
  await assert.rejects(adapter.connectAutomaticDeckTask('task'), /changed while labels/)
  assert.equal(data.cards[0].title, 'A separate edit in Deck')
  assert.equal(data.requests.filter(request => request.method === 'PUT' && /\/cards\/\d+$/.test(request.path)).length, 0)
  assert.equal(data.errors[0].status, 'error')
})

test('outgoing Deck assignments use targeted preview membership beyond the capped display roster', async t => {
  const data = fixture(t)
  await adapter.connectAutomaticDeckTask('task')
  data.cards[0].assignedUsers.push({ type: 0, participant: { uid: 'inherited-member' } }, { type: 0, participant: { uid: 'external-board-user' } })
  data.previewMemberIds = ['alice', 'inherited-member']
  data.local.assignees = []
  await adapter.applyDeckDirection('task', 'push')
  assert.deepEqual(data.cards[0].assignedUsers.map(user => user.participant.uid), ['external-board-user'])
  assert.equal(data.requests.some(request => request.path.endsWith('/unassignUser') && request.body.userId === 'inherited-member'), true)
  assert.equal(data.requests.some(request => request.path.endsWith('/unassignUser') && request.body.userId === 'external-board-user'), false)
})

test('an unresolved selected membership prevents Deck writes instead of guessing from a partial roster', async t => {
  const data = fixture(t)
  await adapter.connectAutomaticDeckTask('task')
  data.local.title = 'A changed task title'
  data.previewMembershipFailure = true
  const before = data.requests.length
  await assert.rejects(adapter.applyDeckDirection('task', 'push'), /member could not be verified/)
  assert.equal(data.requests.slice(before).some(request => request.method === 'PUT'), false)
  assert.equal(data.requests.slice(before).some(request => request.path.endsWith('/commit')), false)
})

test('a malformed preview cannot turn a capped roster into an outbound assignment decision', async t => {
  const data = fixture(t)
  await adapter.connectAutomaticDeckTask('task')
  data.previewMemberIds = undefined
  data.local.title = 'A changed task title'
  const before = data.requests.length
  await assert.rejects(adapter.applyDeckDirection('task', 'push'), /membership could not be verified/)
  assert.equal(data.requests.slice(before).some(request => request.method === 'PUT'), false)
})
