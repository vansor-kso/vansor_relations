/** Run the real Calendar browser adapter with an ephemeral native test session. */
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

const input = JSON.parse(readFileSync(0, 'utf8'))
if (input.timezone) process.env.TZ = input.timezone
const originalFetch = globalThis.fetch
globalThis.window = {
  location: { origin: input.base, href: `${input.base}/index.php/apps/vansor_relations/` },
  VANSOR_CONFIG: { mode: 'nextcloud', apiBase: `${input.base}/index.php/apps/vansor_relations/api/v1`, requestToken: input.token },
}
let injected = false
globalThis.fetch = (url, options = {}) => {
  const target = new URL(url, input.base)
  if (input.failCalendarPut && !injected && options.method === 'PUT' && target.pathname.includes('/dav/calendars/')) {
    injected = true
    return Promise.resolve(new Response('Calendar temporarily unavailable', { status: 503 }))
  }
  return originalFetch(target, { ...options, headers: { ...options.headers, Cookie: input.cookie, Origin: input.base } })
}
const result = await build({
  stdin: { contents: "export * from './web/lib/integrations/calendar.js'; export {setWorkspace} from './web/lib/api.js'", resolveDir: process.cwd(), sourcefile: 'calendar-test-entry.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'nextcloud-session-test', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/(router|auth)$/ }, args => ({ path: args.path, namespace: 'test-session' }))
    builder.onLoad({ filter: /.*/, namespace: 'test-session' }, args => ({ contents: args.path.endsWith('/router')
      ? "export const generateUrl = path => '/index.php' + path; export const generateRemoteUrl = path => '/remote.php/' + path;"
      : 'export const getRequestToken = () => window.VANSOR_CONFIG.requestToken;' }))
  } }],
})
const adapter = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
adapter.setWorkspace(input.workspace)
try {
  let output
  if (input.action === 'sync') output = await adapter.syncCalendarConnection(input.recordId, undefined, input.direction || 'auto')
  else if (input.action === 'import') output = await adapter.importCalendarEvent(input.event, input.options || {})
  else if (input.action === 'browse') output = await adapter.browseCalendarEvents(input.calendarKey, input.from, input.to)
  else throw new Error('Unsupported integration-test action.')
  process.stdout.write(JSON.stringify({ ok: true, result: output, injected }))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: error.message, status: error.status || null }))
  process.exitCode = 1
}
