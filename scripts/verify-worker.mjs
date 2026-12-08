import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { LocalDatabase } from '../review/local-database.js';
import worker from '../dist/server/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const database = new LocalDatabase();
database.migrate(path.join(root, 'drizzle'));
const origin = 'https://review-artifact.example.test';

/** Exercise the exact bundled deployment module, including its embedded download bytes. */
async function get(url, authenticated = false) {
  return worker.fetch(new Request(origin + url, { headers: authenticated ? { 'oai-authenticated-user-id': 'artifact-check', 'oai-authenticated-user-name': 'Artifact check' } : {} }), { DB: database });
}
try {
  const shell = await get('/');
  assert.equal(shell.status, 200);
  const html = await shell.text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(match => match[1]);
  assert.equal(assets.length, 2);
  for (const asset of assets) assert.equal((await get(asset)).status, 200);
  assert.equal((await get('/api/v1/bootstrap')).status, 401);
  assert.equal((await get('/api/v1/bootstrap', true)).status, 200);
  assert.equal((await (await get('/api/v1/records', true)).json()).total, 102);
  const skill = 'nextcloud/vansor_relations/docs/relations-workspace-skill.zip';
  const expectedSkill = readFileSync(path.join(root, skill));
  const downloaded = Buffer.from(await (await get('/downloads/relations-workspace-skill.zip')).arrayBuffer());
  assert.equal(createHash('sha256').update(downloaded).digest('hex'), createHash('sha256').update(expectedSkill).digest('hex'));
  assert.equal((await get('/docs/VERIFICATION.md')).status, 200);
  const policy = shell.headers.get('Content-Security-Policy');
  assert.match(policy, /script-src 'self'/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-inline'/);
  assert.equal((await get('/missing-file.js')).status, 404);
  console.log('Bundled Worker passed shell/assets, authenticated API, migrations, sample graph, exact public skill download hash, documentation and CSP checks.');
} finally { database.close(); }
