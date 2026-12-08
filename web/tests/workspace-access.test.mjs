import assert from 'node:assert/strict'
import test from 'node:test'
import { canChangeAccessRole, createWorkspaceAccessState, isLastIndividualAdmin, workspaceAccessRoles, workspaceAccessSource } from '../lib/workspace-access.js'

const person = (userId, directRole = 'editor', overrides = {}) => ({ userId, displayName: `Example ${userId}`, role: directRole, directRole, enabled: true,
  sources: directRole ? [{ kind: 'user', id: userId, displayName: `Example ${userId}`, role: directRole }] : [], ...overrides })
const grant = (kind = 'group', role = 'editor') => ({ id: 'grant-id', kind, principalId: 'example-principal', displayName: 'Example research group', role, available: true })
const snapshot = (changes = {}) => ({ revision: 3, role: 'admin', canManageGrants: true, canGrantManager: true,
  providers: { groups: { available: true, message: '' }, teams: { available: true, message: '' } }, grants: [],
  members: [person('admin', 'admin')], membersComplete: true, ...changes })
const deferred = () => { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail }); return { promise, resolve, reject } }

/** Controlled server responses exercise actual grant requests and readback rather than optimistic UI state. */
function fixture(initial = snapshot()) {
  let remote = initial; const requests = []; const changes = []; const members = []
  const handlers = {}
  const state = createWorkspaceAccessState({ request: async (path, options = {}) => {
    requests.push({ path, ...options })
    const handler = handlers[`${options.method || 'GET'} ${path}`]
    if (handler) return handler(options)
    if (path === '/access' && !options.method) return structuredClone(remote)
    throw new Error('Unexpected fixture operation')
  }, onMembers: value => members.push(value), onChanged: () => changes.push(true) })
  return { state, requests, handlers, changes, members, get remote() { return remote }, set remote(value) { remote = value } }
}

test('group and Team roles never include administrator, while managers can grant only viewer/editor', () => {
  assert.deepEqual(workspaceAccessRoles('group', true).map(role => role.value), ['viewer', 'editor', 'manager'])
  assert.deepEqual(workspaceAccessRoles('team', true).map(role => role.value), ['viewer', 'editor', 'manager'])
  assert.deepEqual(workspaceAccessRoles('user', true).map(role => role.value), ['viewer', 'editor', 'manager', 'admin'])
  assert.deepEqual(workspaceAccessRoles('user', false).map(role => role.value), ['viewer', 'editor'])
  assert.match(workspaceAccessSource({ kind: 'team', id: 't1', displayName: 'Example design team', role: 'manager' }), /^Team: Example design team · Manager$/)
})

test('access loading reads current native state and never creates a grant', async () => {
  const f = fixture()
  assert.equal(await f.state.load(), true)
  assert.equal(f.state.data.value.revision, 3)
  assert.equal(f.members.length, 1)
  assert.deepEqual(f.requests.map(request => request.path), ['/access'])
  assert.equal(f.requests[0].method, undefined)
  assert.equal(f.changes.length, 0)
})

test('invalid or incomplete snapshots cannot be presented as an empty successful access check', async () => {
  for (const remote of [snapshot({ revision: 0 }), snapshot({ providers: {} }), snapshot({ grants: [{ id: 'broken' }] }), snapshot({ members: [{ userId: 'broken' }] })]) {
    const f = fixture(remote)
    assert.equal(await f.state.load(), false)
    assert.equal(f.state.data.value, null)
    assert.equal(f.state.needsRefresh.value, true)
    assert.match(f.state.error.value, /could not be read/)
    assert.equal(f.members.length, 0)
  }
})

test('native directory search never enumerates an empty query and supports one-character names', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['GET /access/search?kind=group&q=X'] = () => ({ items: [{ kind: 'group', id: 'X', displayName: 'X' }], hasMore: false })
  await f.state.search('group', '  ')
  assert.equal(f.requests.length, 1)
  await f.state.search('group', ' X ')
  assert.equal(f.state.searchItems.value[0].id, 'X')
  assert.equal(f.state.searchComplete.value, true)
  assert.equal(f.requests[1].method, undefined)
})

test('empty filtered search is explicit, and unavailable providers or viewers never start directory requests', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['GET /access/search?kind=user&q=unknown'] = () => ({ items: [], hasMore: false })
  await f.state.search('user', 'unknown')
  assert.equal(f.state.searchComplete.value, true)
  assert.deepEqual(f.state.searchItems.value, [])
  f.remote = snapshot({ providers: { groups: { available: true }, teams: { available: false } } }); await f.state.load()
  const count = f.requests.length
  await f.state.search('team', 'Example')
  assert.equal(f.requests.length, count)
  f.remote = snapshot({ role: 'viewer', canManageGrants: false, canGrantManager: false }); await f.state.load()
  const viewerCount = f.requests.length
  await f.state.search('user', 'Example')
  assert.equal(f.requests.length, viewerCount)
})

test('a stale search result cannot overwrite a later query or clear its loading indicator', async () => {
  const f = fixture(); await f.state.load()
  const first = deferred(); const last = deferred()
  f.handlers['GET /access/search?kind=group&q=old'] = () => first.promise
  f.handlers['GET /access/search?kind=team&q=new'] = () => last.promise
  const oldSearch = f.state.search('group', 'old'); const newSearch = f.state.search('team', 'new')
  first.resolve({ items: [{ kind: 'group', id: 'old', displayName: 'Old' }] }); await oldSearch
  assert.equal(f.requests[1].signal.aborted, true)
  assert.deepEqual(f.state.searchItems.value, [])
  assert.equal(f.state.searchLoading.value, true)
  last.resolve({ items: [{ kind: 'team', id: 'new', displayName: 'New' }], hasMore: true }); await newSearch
  assert.equal(f.state.searchItems.value[0].id, 'new')
  assert.equal(f.state.searchLoading.value, false)
  assert.equal(f.state.searchHasMore.value, true)
})

test('a late refresh cannot replace a newer role or member list', async () => {
  const f = fixture(); const first = deferred(); const last = deferred(); let calls = 0
  f.handlers['GET /access'] = () => ++calls === 1 ? first.promise : last.promise
  const oldRead = f.state.load(); const newRead = f.state.load()
  first.resolve(snapshot()); await oldRead
  assert.equal(f.requests[0].signal.aborted, true)
  assert.equal(f.state.loading.value, true)
  assert.equal(f.state.data.value, null)
  last.resolve(snapshot({ role: 'viewer', canManageGrants: false, canGrantManager: false })); await newRead
  assert.equal(f.state.data.value.role, 'viewer')
  assert.equal(f.members.length, 1)
})

test('group access uses the current revision and reports success only after exact fresh readback', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['POST /access/grants'] = options => {
    assert.deepEqual(options.body, { kind: 'group', principalId: 'example-principal', role: 'editor', revision: 3 })
    f.remote = snapshot({ revision: 4, grants: [grant()] })
    return { stale: 'ignored mutation result' }
  }
  assert.equal(await f.state.savePrincipal('group', 'example-principal', 'editor'), true)
  assert.equal(f.state.data.value.revision, 4)
  assert.equal(f.changes.length, 1)
  assert.deepEqual(f.requests.map(request => `${request.method || 'GET'} ${request.path}`), ['GET /access', 'POST /access/grants', 'GET /access'])
})

test('an accepted grant followed by failed readback never emits successful state and refreshes current-user access', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['POST /access/grants'] = () => {
    f.handlers['GET /access'] = () => { throw Object.assign(new Error('Workspace unavailable'), { status: 404 }) }
    return {}
  }
  assert.equal(await f.state.savePrincipal('group', 'example-principal', 'editor'), false)
  assert.equal(f.state.needsRefresh.value, true)
  assert.match(f.state.error.value, /accepted.*could not be confirmed/)
  assert.equal(f.changes.length, 1)
  assert.equal(f.state.data.value.grants.length, 0)
  const calls = f.requests.length
  await f.state.savePrincipal('group', 'example-principal', 'editor')
  assert.equal(f.requests.length, calls, 'uncertain writes cannot be retried until a fresh read')
})

test('a stale revision fails visibly and is never automatically replayed', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['POST /access/grants'] = () => { throw Object.assign(new Error('Access changed in another session.'), { status: 409 }) }
  assert.equal(await f.state.savePrincipal('team', 'example-team', 'viewer'), false)
  assert.equal(f.state.needsRefresh.value, true)
  assert.match(f.state.error.value, /Refresh access.*before retrying/)
  assert.equal(f.requests.length, 2)
  assert.equal(f.changes.length, 0)
})

test('removing one grant preserves another source and uses a guarded revision', async () => {
  const target = grant(); const alternate = { ...grant('team'), id: 'other-grant', principalId: 'other-team' }
  const f = fixture(snapshot({ grants: [target, alternate] })); await f.state.load()
  f.handlers['DELETE /access/grants/grant-id'] = options => {
    assert.deepEqual(options.body, { revision: 3 })
    f.remote = snapshot({ revision: 4, grants: [alternate] }); return {}
  }
  assert.equal(await f.state.removeGrant(target), true)
  assert.deepEqual(f.state.data.value.grants.map(value => value.id), ['other-grant'])
  assert.equal(f.requests.some(request => /circles|provisioning|groups\//.test(request.path)), false)
})

test('removing individual access preserves inherited membership and refreshes the effective list', async () => {
  const editor = person('editor', 'editor'); const f = fixture(snapshot({ members: [person('admin', 'admin'), editor], grants: [grant()] })); await f.state.load()
  f.handlers['DELETE /members/editor'] = () => {
    f.remote = snapshot({ revision: 4, grants: [grant()], members: [person('admin', 'admin'), person('editor', null, { role: 'viewer', sources: [{ kind: 'group', id: 'group', displayName: 'Example group', role: 'viewer' }] })] })
    return { ok: true }
  }
  assert.equal(await f.state.removePerson(editor, 'admin'), true)
  assert.equal(f.state.data.value.members.find(value => value.userId === 'editor').role, 'viewer')
  assert.equal(f.state.data.value.members.find(value => value.userId === 'editor').directRole, null)
})

test('last active individual administrator cannot be demoted and own direct access cannot be removed', async () => {
  const administrator = person('admin', 'admin'); const disabledAdmin = person('disabled', 'admin', { enabled: false })
  const f = fixture(snapshot({ members: [administrator, disabledAdmin] })); await f.state.load()
  assert.equal(isLastIndividualAdmin(f.state.data.value, administrator), true)
  assert.equal(await f.state.savePrincipal('user', 'admin', 'editor'), false)
  assert.equal(await f.state.removePerson(administrator, 'admin'), false)
  assert.equal(f.requests.length, 1)
})

test('managers cannot change either direct or effective manager access, or create administrator grants', async () => {
  const elevated = person('elevated', 'viewer', { role: 'manager' })
  const f = fixture(snapshot({ role: 'manager', canGrantManager: false, members: [person('admin', 'admin'), elevated], grants: [grant('group', 'manager')] })); await f.state.load()
  assert.equal(canChangeAccessRole(f.state.data.value, 'manager'), false)
  assert.equal(await f.state.savePrincipal('user', 'elevated', 'editor'), false)
  assert.equal(await f.state.removePerson(elevated, 'actor'), false)
  assert.equal(await f.state.removeGrant(f.state.data.value.grants[0]), false)
  assert.equal(await f.state.savePrincipal('team', 'new-team', 'admin'), false)
  assert.equal(f.requests.length, 1)
})

test('individual changes use the existing endpoint and verify directRole rather than inherited effective role', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['POST /members'] = options => {
    assert.deepEqual(options.body, { userId: 'new-user', role: 'viewer' })
    f.remote = snapshot({ members: [person('admin', 'admin'), person('new-user', 'viewer', { role: 'editor' })] }); return { ok: true }
  }
  assert.equal(await f.state.savePrincipal('user', 'new-user', 'viewer'), true)
  assert.equal(f.changes.length, 1)
})

test('revoked current-user access triggers parent permission refresh on read and search failures', async () => {
  const f = fixture(); await f.state.load()
  f.handlers['GET /access/search?kind=user&q=Example'] = () => { throw Object.assign(new Error('Permission changed'), { status: 403 }) }
  await f.state.search('user', 'Example')
  assert.equal(f.changes.length, 1)
  f.handlers['GET /access'] = () => { throw Object.assign(new Error('Workspace unavailable'), { status: 404 }) }
  await f.state.load()
  assert.equal(f.changes.length, 2)
  assert.equal(f.state.data.value, null)
})

test('leaving a workspace aborts reads, search and writes; late acceptance cannot appear in another workspace', async () => {
  const f = fixture(); await f.state.load()
  const pending = deferred(); f.handlers['POST /members'] = () => pending.promise
  const save = f.state.savePrincipal('user', 'new-user', 'editor')
  assert.equal(await f.state.load(), false, 'refresh cannot race an outstanding access mutation')
  f.state.stop()
  pending.resolve({ ok: true })
  assert.equal(await save, false)
  assert.equal(f.requests[1].signal.aborted, true)
  assert.equal(f.state.data.value, null)
  assert.equal(f.state.busy.value, false)
  assert.equal(f.changes.length, 0)
  assert.equal(await f.state.load(), false)
  assert.equal(f.requests.length, 2)
})
