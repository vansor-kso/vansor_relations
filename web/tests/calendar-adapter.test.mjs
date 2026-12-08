import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

// Keep the real Calendar adapter and transport; substitute only session helpers
// and deterministic HTTP responses, including proxy-altered response headers.
const bundle = await build({
  stdin: { contents: "export * from './web/lib/integrations/calendar.js'", resolveDir: process.cwd(), sourcefile: 'calendar-adapter-test.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'fixture-session', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/(router|auth)$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ contents: args.path.endsWith('/router')
      ? "export const generateUrl = path => '/index.php' + path; export const generateRemoteUrl = path => '/remote.php/' + path;"
      : "export const getRequestToken = () => 'fictional-token';" }))
  } }],
})
const source = bundle.outputFiles[0].text + '\n//# sourceURL=calendar-adapter-fixture.mjs'
const adapter = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

const eventUrl = '/remote.php/dav/calendars/alice/fictional/event.ics'
const initialIcs = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:fixture@example.invalid\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270111\r\nSUMMARY:Fictional task\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
const desiredIcs = initialIcs.replace('20270110', '20270112').replace('20270111', '20270113').replace('SUMMARY:Fictional task', 'SUMMARY:Updated fictional task')

/** Model a conditional CalDAV server and restore browser globals after each test. */
function fixture(t, { canonical = true, ordinary = 'weak', omitPutTag = false } = {}) {
  const original = { window: globalThis.window, fetch: globalThis.fetch }
  globalThis.window = { location: { origin: 'https://nextcloud.example.invalid', href: 'https://nextcloud.example.invalid/index.php/apps/vansor_relations/' },
    VANSOR_CONFIG: { mode: 'nextcloud', apiBase: '/api/v1', requestToken: 'fictional-token' } }
  t.after(() => { Object.assign(globalThis, original) })
  const data = { ics: initialIcs, etag: '"fixture-1"', requests: [], acknowledgements: [], reconciled: null, replaceBeforePut: null }
  const json = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })

  /** OC-ETag keeps the origin validator even when a proxy rewrites ordinary ETag. */
  function responseTags() {
    const headers = {}
    if (canonical) headers['OC-ETag'] = data.etag
    if (ordinary !== 'none') headers.ETag = ordinary === 'weak' ? 'W/' + data.etag
      : ordinary === 'compressed' ? data.etag.slice(0, -1) + '-gzip"' : data.etag
    return headers
  }

  globalThis.fetch = async (target, options = {}) => {
    const path = new URL(target, window.location.href).pathname
    const method = options.method || 'GET'
    const headers = new Headers(options.headers)
    data.requests.push({ path, method, ifMatch: headers.get('If-Match'), ifNoneMatch: headers.get('If-None-Match') })
    if (path === eventUrl) {
      if (method === 'GET') return new Response(data.ics, { headers: { 'Content-Type': 'text/calendar', ...responseTags() } })
      if (method === 'PUT') {
        if (data.replaceBeforePut !== null) {
          data.ics = data.replaceBeforePut; data.etag = '"fixture-concurrent"'; data.replaceBeforePut = null
        }
        if (headers.get('If-Match') !== data.etag) return new Response('Precondition failed', { status: 412 })
        data.ics = options.body; data.etag = '"fixture-2"'
        return new Response(null, { status: 204, headers: omitPutTag ? {} : responseTags() })
      }
    }
    const prefix = '/api/v1/integrations/records/task/calendar'
    const body = options.body ? JSON.parse(options.body) : null
    if (path === prefix + '/exchange') return json({ events: [{ url: eventUrl }], status: 'pending' })
    if (path === prefix + '/reconcile') {
      data.reconciled = body.events[0]
      return json({ status: 'synced', changed: false })
    }
    if (path === prefix + '/plan') return json({ status: 'pending', operations: [{
      id: 'fixture-operation', method: 'PUT', url: eventUrl, ics: desiredIcs,
      previousIcs: data.reconciled.ics, etag: data.reconciled.etag,
    }] })
    if (path === prefix + '/result') {
      data.acknowledgements.push(body)
      return json({ calendar: { status: body.status } })
    }
    throw new Error(`Unexpected fixture request ${method} ${path}`)
  }
  return data
}

for (const ordinary of ['weak', 'compressed']) {
  test(`unchanged all-day events update using canonical OC-ETag despite ${ordinary} HTTP ETag`, async t => {
    const data = fixture(t, { ordinary })
    const result = await adapter.syncCalendarConnection('task')
    assert.equal(result.status, 'synced')
    assert.equal(data.reconciled.etag, '"fixture-1"')
    assert.equal(data.ics, desiredIcs)
    assert.deepEqual(data.requests.filter(request => request.method === 'PUT').map(request => request.ifMatch), ['"fixture-1"'])
    assert.equal(data.acknowledgements[0].etag, '"fixture-2"', 'PUT acknowledgment must retain the canonical validator too')
  })
}

test('ordinary ETag remains supported when OC-ETag is unavailable', async t => {
  const data = fixture(t, { canonical: false, ordinary: 'unchanged' })
  assert.equal((await adapter.syncCalendarConnection('task')).status, 'synced')
  assert.equal(data.reconciled.etag, '"fixture-1"')
  assert.equal(data.acknowledgements[0].etag, '"fixture-2"')
  assert.equal(data.ics, desiredIcs)
})

test('OC-ETag alone supports reads and writes when ordinary ETag is stripped', async t => {
  const data = fixture(t, { ordinary: 'none' })
  assert.equal((await adapter.syncCalendarConnection('task')).status, 'synced')
  assert.equal(data.reconciled.etag, '"fixture-1"')
  assert.equal(data.acknowledgements[0].etag, '"fixture-2"')
})

test('a successful PUT without validators reads back the canonical event version', async t => {
  const data = fixture(t, { omitPutTag: true })
  assert.equal((await adapter.syncCalendarConnection('task')).status, 'synced')
  assert.equal(data.requests.filter(request => request.path === eventUrl && request.method === 'GET').length, 2)
  assert.equal(data.acknowledgements[0].etag, '"fixture-2"')
})

test('a genuine concurrent Calendar edit still rejects the stale conditional PUT', async t => {
  const data = fixture(t)
  const concurrentIcs = initialIcs.replace('SUMMARY:Fictional task', 'SUMMARY:Separate Calendar edit')
  data.replaceBeforePut = concurrentIcs
  await assert.rejects(adapter.syncCalendarConnection('task'), /This Calendar event changed outside Relations/)
  assert.equal(data.ics, concurrentIcs)
  assert.equal(data.requests.filter(request => request.method === 'PUT').length, 1, 'Never retry by removing the precondition')
  assert.equal(data.acknowledgements[0].status, 'error')
  assert.equal(data.acknowledgements.some(result => result.status === 'synced'), false)
})

test('a weak ordinary ETag without a canonical alternative is not guessed or stripped', async t => {
  const data = fixture(t, { canonical: false })
  await assert.rejects(adapter.syncCalendarConnection('task'), /This Calendar event changed outside Relations/)
  assert.equal(data.ics, initialIcs)
  assert.deepEqual(data.requests.filter(request => request.method === 'PUT').map(request => request.ifMatch), ['W/"fixture-1"'])
})

test('an identical already-saved event recovers its canonical validator after HTTP 412', async t => {
  const data = fixture(t)
  data.replaceBeforePut = desiredIcs
  assert.equal((await adapter.syncCalendarConnection('task')).status, 'synced')
  assert.equal(data.ics, desiredIcs)
  assert.equal(data.requests.filter(request => request.method === 'PUT').length, 1)
  assert.equal(data.acknowledgements[0].etag, '"fixture-concurrent"')
})
