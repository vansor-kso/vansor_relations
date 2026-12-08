import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { connectionBadge, connectionChanges, connectionSettings, refreshConnectionDraft } from '../lib/integrations/settings-state.js'

const bundle = await build({
  stdin: { contents: "export * from './web/lib/integrations/connection-setup.js'; export { mailStatus } from './web/lib/integrations/mail.js'", resolveDir: process.cwd(), sourcefile: 'connection-setup-test.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'fictional-nextcloud-session', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/(router|auth)$/ }, args => ({ path: args.path, namespace: 'fictional' }))
    builder.onLoad({ filter: /.*/, namespace: 'fictional' }, args => ({ contents: args.path.endsWith('/router')
      ? "export const generateUrl = path => '/cloud/index.php' + path; export const generateRemoteUrl = service => 'https://nextcloud.example.invalid/cloud/remote.php/' + service;"
      : "export const getRequestToken = () => 'fictional-session-token'; export const getCurrentUser = () => ({ uid: 'fictional-user', isAdmin: false });" }))
  } }],
})
const setup = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

/** Use fictional same-origin native endpoints, retaining each actual request for assertions. */
function fixture(t, responder) {
  const previous = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  globalThis.window = { location: { origin: 'https://nextcloud.example.invalid', href: 'https://nextcloud.example.invalid/cloud/index.php/apps/vansor_relations/' },
    VANSOR_CONFIG: { mode: 'nextcloud', apiBase: '/cloud/api', requestToken: 'fictional-session-token' } }
  globalThis.document = { head: { dataset: {} } }
  const requests = []
  globalThis.fetch = async (target, options = {}) => {
    const url = new URL(target, window.location.href)
    const request = { url, path: url.pathname, method: options.method || 'GET', options }
    requests.push(request)
    return responder(request, requests)
  }
  t.after(() => { Object.assign(globalThis, previous) })
  return requests
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const writable = (id = 12) => ({ id, title: 'Fictional board', owner: { uid: 'fictional-user' }, permissions: { PERMISSION_EDIT: true, PERMISSION_MANAGE: true } })

test('refresh preserves unsaved fields while adopting clean fields and only saves the chosen connector', () => {
  const previous = connectionSettings('calendar', { calendarKey: 'saved', calendarEnabled: false })
  const draft = { ...previous, calendarKey: 'unsaved-choice', deckBoardId: 99 }
  const refreshed = refreshConnectionDraft('calendar', draft, previous, { calendarKey: 'another-tab', calendarEnabled: true, deckEnabled: true })
  assert.deepEqual(refreshed, { calendarKey: 'unsaved-choice', calendarEnabled: true })
  assert.deepEqual(connectionChanges('calendar', refreshed, { calendarKey: 'another-tab', calendarEnabled: true }), { calendarKey: 'unsaved-choice' })
  assert.deepEqual(connectionSettings('deck'), { deckEnabled: false, deckBoardId: null, deckStackId: null, deckAutoLink: false })
})

test('a configured connector becomes connected only after current access has actually been checked', () => {
  const state = { configured: true, enabled: true, available: true, checked: false, valid: true }
  assert.equal(connectionBadge(state).label, 'Configured · check access')
  assert.equal(connectionBadge({ ...state, checked: true }).label, 'Connected · access checked')
  assert.equal(connectionBadge({ ...state, checked: true, valid: false }).label, 'Selection unavailable')
  assert.equal(connectionBadge({ ...state, checked: true, error: 'Access denied' }).label, 'Needs attention')
  assert.equal(connectionBadge({ ...state, enabled: false }).label, 'Creation paused')
  assert.equal(connectionBadge({ ...state, configured: false }).label, 'Not configured')
})

test('personal Calendar creation uses the signed-in principal, escaped XML, no sharing, and a verified writable key', async t => {
  const attempt = setup.newCalendarAttempt('Fictional <R&D> calendar')
  const rows = []
  const requests = fixture(t, request => {
    if (request.path === '/cloud/api/integrations/calendars') return json({ items: rows })
    assert.equal(request.method, 'MKCALENDAR')
    assert.equal(request.path, `/cloud/remote.php/dav/calendars/fictional-user/${attempt.uri}/`)
    assert.match(request.options.body, /Fictional &lt;R&amp;D&gt; calendar/)
    assert.doesNotMatch(request.options.body, /ATTENDEE|acl|share|invite/i)
    assert.equal(request.options.headers['If-None-Match'], '*')
    assert.equal(request.options.headers.requesttoken, 'fictional-session-token')
    assert.equal(request.options.credentials, 'same-origin')
    assert.equal(request.options.redirect, 'error')
    rows.push({ key: 'calendar-from-native-discovery', uri: attempt.uri, name: attempt.title, writable: true, shared: false })
    return new Response(null, { status: 201 })
  })
  const calendar = await setup.createPersonalCalendar(attempt)
  assert.equal(calendar.key, 'calendar-from-native-discovery')
  assert.equal(requests.filter(request => request.method !== 'GET').length, 1)
})

test('a lost Calendar creation response is recovered by the same URI without issuing another creation', async t => {
  const attempt = setup.newCalendarAttempt('Fictional reminders')
  const rows = []
  const requests = fixture(t, request => {
    if (request.path.endsWith('/integrations/calendars')) return json({ items: rows })
    rows.push({ key: 'recovered', uri: attempt.uri, writable: true, shared: false })
    throw new TypeError('Fictional connection interrupted after native creation')
  })
  await assert.rejects(setup.createPersonalCalendar(attempt), /interrupted/)
  assert.equal((await setup.createPersonalCalendar(attempt)).key, 'recovered')
  assert.equal(requests.filter(request => request.method === 'MKCALENDAR').length, 1)
})

test('invalid creation names and URI identities never issue a native write', async t => {
  const requests = fixture(t, () => { throw new Error('No requests expected') })
  assert.throws(() => setup.newCalendarAttempt('  '), /Enter a name/)
  assert.throws(() => setup.newCalendarAttempt('One\nTwo'), /one line/)
  await assert.rejects(setup.createPersonalCalendar({ title: 'Fictional calendar', uri: '../other-user/calendar' }), /identity is invalid/)
  await assert.rejects(setup.createPersonalDeckBoard(''), /Enter a name/)
  assert.equal(requests.length, 0)
})

test('Deck board creation sends only title and color, then verifies current ownership and permissions', async t => {
  const requests = fixture(t, request => {
    if (request.method === 'POST') {
      assert.equal(request.path, '/cloud/index.php/apps/deck/api/v1.0/boards')
      assert.deepEqual(JSON.parse(request.options.body), { title: 'Fictional workflow', color: '0082c9' })
      return json({ id: 12 })
    }
    assert.equal(request.path, '/cloud/index.php/apps/deck/api/v1.0/boards/12')
    return json(writable())
  })
  assert.equal((await setup.createPersonalDeckBoard('Fictional workflow')).id, 12)
  assert.equal(requests.filter(request => request.method === 'POST').length, 1)
  assert.ok(requests.every(request => !/acl|share|user/i.test(request.path)))
})

test('editing cards does not grant permission to create Deck lists', async t => {
  const requests = fixture(t, request => {
    assert.equal(request.method, 'GET')
    return json({ ...writable(), permissions: { PERMISSION_EDIT: true, PERMISSION_MANAGE: false } })
  })
  await assert.rejects(setup.createDeckList(12, 'Fictional list'), /boards you can manage/)
  assert.equal(requests.length, 1)
})

test('Deck list creation preserves existing lists and verifies the returned identity on the selected board', async t => {
  const stacks = [{ id: 4, title: 'Existing fictional list', order: 4 }]
  const requests = fixture(t, request => {
    if (request.path.endsWith('/boards/12')) return json(writable())
    assert.equal(request.path, '/cloud/index.php/apps/deck/api/v1.0/boards/12/stacks')
    if (request.method === 'POST') {
      assert.deepEqual(JSON.parse(request.options.body), { title: 'Fictional preparation', order: 5 })
      stacks.push({ id: 5, title: 'Fictional preparation', order: 5 })
      return json(stacks[1])
    }
    return json(stacks)
  })
  assert.equal((await setup.createDeckList(12, 'Fictional preparation')).id, 5)
  assert.equal(stacks[0].title, 'Existing fictional list')
  assert.equal(requests.filter(request => request.method !== 'GET').length, 1)
})

test('Deck creation does not silently retry after an ambiguous response', async t => {
  const requests = fixture(t, () => { throw new TypeError('Fictional response lost') })
  await assert.rejects(setup.createPersonalDeckBoard('Fictional board'), /response lost/)
  assert.equal(requests.filter(request => request.method === 'POST').length, 1)
})

test('native Mail repair and setup links remain available when its public account read fails', async t => {
  const plan = { available: true, status: 'public-api-ready', accounts: [], openMailUrl: '/cloud/index.php/apps/mail/', setupMailUrl: '/cloud/index.php/apps/mail/setup',
    publicApi: { accountsUrl: '/cloud/ocs/v2.php/apps/mail/account/list' } }
  let observed = null
  const requests = fixture(t, request => request.path.endsWith('/integrations/mail/status') ? json(plan) : json({}, 503))
  await assert.rejects(setup.mailStatus(undefined, value => { observed = value }), /Open Mail/)
  assert.equal(observed.setupMailUrl, plan.setupMailUrl)
  assert.equal(observed.openMailUrl, plan.openMailUrl)
  assert.equal(requests.length, 2)
  assert.ok(requests.every(request => request.method === 'GET'))
})
