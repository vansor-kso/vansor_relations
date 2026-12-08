/** Run the real exchange adapter against disposable API sessions, without a browser. */
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

const input = JSON.parse(readFileSync(0, 'utf8'))
const originalFetch = globalThis.fetch
globalThis.window = {
  location: { origin: input.base, href: `${input.base}/index.php/apps/vansor_relations/` },
  VANSOR_CONFIG: { mode: 'nextcloud', apiBase: `${input.base}/index.php/apps/vansor_relations/api/v1`, requestToken: input.token },
}
globalThis.fetch = (url, options = {}) => originalFetch(new URL(url, input.base), {
  ...options, headers: { ...options.headers, Cookie: input.cookie, Origin: input.base },
})
const result = await build({
  stdin: { contents: "export * from './web/lib/integrations/deck-sync.js'; export {setWorkspace} from './web/lib/api.js'", resolveDir: process.cwd(), sourcefile: 'deck-test-entry.js' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  plugins: [{ name: 'nextcloud-session-test', setup(builder) {
    builder.onResolve({ filter: /^@nextcloud\/(router|auth)$/ }, args => ({ path: args.path, namespace: 'test-session' }))
    builder.onLoad({ filter: /.*/, namespace: 'test-session' }, args => ({ contents: args.path.endsWith('/router')
      ? "export const generateUrl = path => '/index.php' + path;"
      : 'export const getRequestToken = () => window.VANSOR_CONFIG.requestToken;' }))
  } }],
})
const adapter = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
adapter.setWorkspace(input.workspace)
let output
try {
  if (input.action === 'connect') output = await adapter.connectDeckTask(input.recordId, input.boardId, input.stackId, input.options || {})
  else if (input.action === 'sync') output = await adapter.syncDeckLinked(input.recordId)
  else if (input.action === 'inspect') output = await adapter.inspectDeckRecord(input.recordId)
  else if (input.action === 'apply') { const current = await adapter.inspectDeckRecord(input.recordId); output = await adapter.applyDeckDirection(input.recordId, input.direction, current) }
  else if (input.action === 'import') output = await adapter.importDeckCard(input.boardId, input.stackId, input.cardId, input.options || {})
  else throw new Error('Unsupported integration-test action.')
  process.stdout.write(JSON.stringify({ ok: true, result: output }))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: error.message, status: error.status || null }))
  process.exitCode = 1
}
