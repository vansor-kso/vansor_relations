import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, createReadStream, lstatSync } from 'node:fs';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { LocalDatabase } from '../review/local-database.js';
import { handleApi, REVIEW_LINKS } from '../review/api.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argument = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const port = Number(argument('--port', process.env.PORT || 4173));
const host = argument('--host', '0.0.0.0');
const database = new LocalDatabase(path.join(root, '.sites-runtime/review.sqlite'));
database.migrate(path.join(root, 'drizzle'));
const vite = await createServer({
  configFile: false, root: path.join(root, 'web'), plugins: [vue()],
  define: { appName: JSON.stringify('vansor_relations'), appVersion: JSON.stringify(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version) },
  server: { middlewareMode: true, hmr: false, allowedHosts: true, fs: { allow: [root] } },
});

// Only serve named review assets. Missing downloads must never fall back to the HTML shell.
const reviewFiles = new Map([
  [REVIEW_LINKS.packageUrl, ['build/releases/' + path.basename(REVIEW_LINKS.packageUrl), 'application/gzip']],
  [REVIEW_LINKS.sourceUrl, ['build/releases/' + path.basename(REVIEW_LINKS.sourceUrl), 'application/gzip']],
  [REVIEW_LINKS.verificationUrl, ['docs/VERIFICATION.md', 'text/plain; charset=utf-8']],
  ['/release-status.json', ['docs/release-status.json', 'application/json']],
  ['/downloads/relations-workspace-skill.zip', ['nextcloud/vansor_relations/docs/relations-workspace-skill.zip', 'application/zip']],
]);

/** A fresh build can add downloads while the development server is running. */
function hasAsset(href) {
  const entry = reviewFiles.get(href);
  return Boolean(entry && lstatSync(path.join(root, entry[0]), { throwIfNoEntry: false })?.isFile());
}

/** Serve regular files for browser requests and release checks without buffering archives. */
function sendAsset(href, req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
  if (!hasAsset(href)) { res.writeHead(404); res.end('Not found'); return; }
  const [file, type] = reviewFiles.get(href);
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  if (href.startsWith('/downloads/')) res.setHeader('Content-Disposition', `attachment; filename="${path.basename(file)}"`);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = createReadStream(path.join(root, file));
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/** The managed Sites daemon owns this process; local identity is injected only here. */
const server = http.createServer(async (req, res) => {
  if (req.url?.startsWith('/api/v1/')) {
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) { res.writeHead(413); res.end('Request too large'); return; }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      headers.set('oai-authenticated-user-id', 'managed-local-review');
      headers.set('oai-authenticated-user-name', 'Review owner');
      const url = new URL(req.url, `http://${req.headers.host}`);
      // The managed preview may terminate HTTPS outside this local HTTP process.
      // Permit only an Origin that matches the exact forwarded preview host.
      const origin = headers.get('Origin');
      if (origin && new URL(origin).host === url.host) url.protocol = new URL(origin).protocol;
      const request = new Request(url, { method: req.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
      const response = await handleApi(request, { DB: database }, hasAsset);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { console.error(error); res.writeHead(500); res.end('Review request failed'); }
    return;
  }
  const href = req.url.split('?', 1)[0];
  if (reviewFiles.has(href) || href.startsWith('/downloads/')) return sendAsset(href, req, res);
  vite.middlewares(req, res);
});
server.listen(port, host, () => console.log(`VANSOR review listening at http://${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { server.close(); await vite.close(); database.close(); process.exit(0); });
