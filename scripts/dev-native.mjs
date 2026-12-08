/** Run the real Nextcloud development fixture behind the managed preview port. */
import http from 'node:http'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const configPath = path.join(root, '.sites-runtime/nextcloud-preview.json')
const args = process.argv.slice(2)
const argument = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback
const port = Number(argument('--port', process.env.PORT || 4173))
const host = argument('--host', '0.0.0.0')

if (!existsSync(configPath)) {
  console.error('Configure the disposable Nextcloud runtime first. See docs/NATIVE_PREVIEW.md.')
  process.exit(1)
}
const config = JSON.parse(readFileSync(configPath, 'utf8'))
const upstream = new URL(config.upstreamUrl || `http://127.0.0.1:${config.upstreamPort || 8765}`)
if (upstream.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(upstream.hostname)) {
  throw new Error('The review proxy accepts only an explicit local Nextcloud HTTP runtime.')
}
let php
let stopping = false

/** Terminate only child processes owned by this preview session. */
function stop(code = 0) {
  if (stopping) return
  stopping = true
  server?.close()
  if (php?.pid) {
    try { process.kill(-php.pid, 'SIGTERM') } catch { php.kill('SIGTERM') }
  }
  process.exit(code)
}

if (config.phpBinary && config.serverRoot) {
  if (!existsSync(path.join(config.serverRoot, 'version.php'))) throw new Error('Nextcloud server root is missing.')
  php = spawn(config.phpBinary, ['-S', `${upstream.hostname}:${upstream.port}`, '-t', config.serverRoot], {
    cwd: config.serverRoot, detached: true, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4' },
  })
  php.once('error', (error) => { console.error(`Nextcloud PHP startup failed: ${error.message}`); stop(1) })
  php.once('exit', (code) => { if (!stopping) { console.error('Nextcloud PHP process exited.'); stop(code || 1) } })
}

/** Preserve Nextcloud's own sessions, redirects, CSRF, CSP and response bodies. */
const server = http.createServer((request, response) => {
  const headers = { ...request.headers }
  for (const name of ['connection', 'proxy-connection', 'keep-alive', 'upgrade', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-for']) delete headers[name]
  if (!request.url?.startsWith('/')) {
    response.writeHead(400); response.end('Invalid request path.'); return
  }
  const backend = http.request({
    hostname: upstream.hostname, port: upstream.port, path: request.url,
    method: request.method, headers, timeout: 60000,
  }, (reply) => {
    response.writeHead(reply.statusCode || 502, reply.headers)
    reply.pipe(response)
  })
  backend.on('timeout', () => backend.destroy(new Error('Nextcloud response timed out.')))
  backend.on('error', () => {
    if (!response.headersSent) response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('The local Nextcloud review server is not ready. Check its runtime log.')
  })
  request.on('aborted', () => backend.destroy())
  request.pipe(backend)
})
server.listen(port, host, () => console.log(`Real Nextcloud review proxy listening on port ${port}; runtime=${php ? 'PHP development server (not Docker)' : 'configured local upstream'}.`))
server.on('error', (error) => { console.error(`Nextcloud review proxy failed: ${error.message}`); stop(1) })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop())
