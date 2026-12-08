import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const bundle = await build({
  stdin: { contents: "export * from './web/lib/app-updates.js'", resolveDir: process.cwd(), sourcefile: 'app-updates-fixture.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'fixture-session', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/auth$/ }, args => ({ path: args.path, namespace: 'fixture' }))
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: "export const getRequestToken = () => 'fictional-token';" }))
  } }],
})
const updates = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const origin = 'https://cloud.example.invalid'
const location = { origin, href: `${origin}/cloud/index.php/apps/vansor_relations/` }

for (const prefix of ['', '/index.php', '/cloud', '/cloud/index.php']) {
  test(`app update links preserve the native prefix ${prefix || '(root)'}`, () => {
    const config = { mode: 'nextcloud', apiBase: `${prefix}/apps/vansor_relations/api/v1` }
    const urls = updates.appUpdateUrls(config, location)
    assert.equal(urls.manage, `${origin}${prefix}/settings/apps/installed/vansor_relations`)
    assert.equal(urls.catalogue, `${origin}${prefix.replace(/\/index\.php$/, '')}/ocs/v2.php/apps/appstore/api/v1/apps?format=json`)
  })
}

test('update discovery cannot use a foreign origin, embedded credentials or a non-native API path', () => {
  for (const apiBase of ['https://outside.example.invalid/apps/vansor_relations/api/v1', 'https://alice:secret@cloud.example.invalid/apps/vansor_relations/api/v1', '/api/v1']) {
    assert.throws(() => updates.appUpdateUrls({ mode: 'nextcloud', apiBase }, location))
  }
  assert.equal(updates.appUpdateUrls({ mode: 'review', apiBase: '/api/v1' }, location), null)
})

/** Use the real native transport and deterministic public OCS responses. */
function fixture(t, { httpStatus = 200, body } = {}) {
  const previous = { window: globalThis.window, fetch: globalThis.fetch }
  const requests = []
  globalThis.window = { location, VANSOR_CONFIG: { mode: 'nextcloud', apiBase: '/cloud/index.php/apps/vansor_relations/api/v1' } }
  globalThis.fetch = async (target, options) => {
    requests.push({ target: String(target), options })
    return new Response(JSON.stringify(body || { ocs: { meta: { statuscode: 200 }, data: [
      { id: 'some_other_app', installed: true, version: '9.9.9', groups: ['private-group'] },
      { id: 'vansor_relations', installed: true, version: '0.1.3', update: '0.1.4' },
    ] } }), { status: httpStatus, headers: { 'Content-Type': 'application/json' } })
  }
  t.after(() => Object.assign(globalThis, previous))
  return requests
}

test('administrator check is one read-only same-origin OCS request and retains only Relations data', async t => {
  const requests = fixture(t)
  const result = await updates.checkAppUpdate({ isAdmin: true })
  assert.equal(result.installedVersion, '0.1.3')
  assert.equal(result.availableVersion, '0.1.4')
  assert.deepEqual(Object.keys(result).sort(), ['availableVersion', 'checkedAt', 'installedVersion'])
  assert.equal(requests.length, 1)
  assert.equal(requests[0].target, `${origin}/cloud/ocs/v2.php/apps/appstore/api/v1/apps?format=json`)
  assert.equal(requests[0].options.method, 'GET')
  assert.equal(requests[0].options.credentials, 'same-origin')
  assert.equal(requests[0].options.redirect, 'error')
  assert.equal(requests[0].options.headers['OCS-APIRequest'], 'true')
  assert.equal(requests[0].options.body, undefined)
})

test('workspace management does not grant administrator update access', async t => {
  const requests = fixture(t)
  await assert.rejects(updates.checkAppUpdate({ isAdmin: false }), /administrator/)
  await assert.rejects(updates.checkAppUpdate({ isAdmin: 'true' }), /administrator/)
  assert.equal(requests.length, 0)
})

test('failed administrator checks do not claim the app is up to date', async t => {
  fixture(t, { httpStatus: 403 })
  await assert.rejects(updates.checkAppUpdate({ isAdmin: true }), /administrator access is required/)
})

test('OCS failure or a missing installed app cannot become a successful update check', () => {
  for (const body of [
    { ocs: { meta: { statuscode: 997 }, data: [] } },
    { ocs: { meta: { statuscode: 200 }, data: [] } },
    { ocs: { meta: { statuscode: 200 }, data: [{ id: 'vansor_relations', version: '0.1.3' }] } },
    { ocs: { meta: { statuscode: 200 }, data: [{ id: 'vansor_relations', installed: true, version: ['0.1.3'] }] } },
  ]) assert.throws(() => updates.parseAppUpdate(body))
})

test('a successful cached catalogue with no update stays distinct from a network failure', () => {
  const result = updates.parseAppUpdate({ ocs: { meta: { statuscode: 100 }, data: [{ id: 'vansor_relations', installed: true, version: '0.1.4' }] } })
  assert.equal(result.installedVersion, '0.1.4')
  assert.equal(result.availableVersion, null)
})

test('a cancelled check makes no request', async t => {
  const requests = fixture(t)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(updates.checkAppUpdate({ isAdmin: true, signal: controller.signal }), { name: 'AbortError' })
  assert.equal(requests.length, 0)
})

test('cancellation while decoding a late response cannot become a successful update check', async t => {
  fixture(t)
  const controller = new AbortController()
  globalThis.fetch = async () => ({ ok: true, json: async () => {
    controller.abort()
    return { ocs: { meta: { statuscode: 200 }, data: [{ id: 'vansor_relations', installed: true, version: '0.1.3' }] } }
  } })
  await assert.rejects(updates.checkAppUpdate({ isAdmin: true, signal: controller.signal }), { name: 'AbortError' })
})
