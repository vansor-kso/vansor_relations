import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalDatabase } from '../../review/local-database.js';
import { handleApi } from '../../review/api.js';

/** Review uses its real repository and ACL checks, but has no simulated mailbox. */
function fixture() {
  const db = new LocalDatabase(':memory:');
  db.migrate(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../drizzle'));
  const call = async (endpoint, { user = 'owner', workspace, method = 'GET', body } = {}) => {
    const headers = { Origin: 'https://review.example.test', 'Content-Type': 'application/json' };
    if (user) { headers['oai-authenticated-user-id'] = user; headers['oai-authenticated-user-name'] = user; }
    if (workspace) headers['X-Vansor-Workspace'] = workspace;
    const response = await handleApi(new Request('https://review.example.test/api/v1' + endpoint,
      { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), { DB: db });
    return { status: response.status, headers: response.headers, value: await response.json() };
  };
  return { db, call };
}

test('review reports native Mail requirement and preserves exact rule fields without fake messages', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const created = await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Fictional Mail rules', data: {
    email: 'contact@example.invalid', mailAddresses: ['GRANTS@example.invalid', 'grants@example.invalid'],
    mailDomains: ['*@Funder.Example.Invalid'], mailIncludeContactAddresses: true, mailTrackingEnabled: true,
  } } });
  assert.equal(created.status, 201);
  assert.deepEqual(created.value.record.data.mailAddresses, ['grants@example.invalid']);
  assert.deepEqual(created.value.record.data.mailDomains, ['funder.example.invalid']);
  const result = await call(`/integrations/records/${created.value.record.id}/mail`);
  assert.equal(result.status, 200);
  assert.equal(result.value.status, 'nextcloud-required');
  assert.equal(result.value.available, false);
  assert.deepEqual(result.value.items, []);
  assert.deepEqual(result.value.accounts, []);
  assert.deepEqual(result.value.effectiveRules, { addresses: ['grants@example.invalid', 'contact@example.invalid'], domains: ['funder.example.invalid'] });
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  for (const data of [{ mailAddresses: ['*@example.invalid'] }, { mailDomains: ['*.example.invalid'] }, { mailDomains: 'example.invalid' }]) {
    assert.equal((await call('/records', { method: 'POST', body: { kind: 'funding', name: 'Invalid mail rule', data } })).status, 422);
  }
});

test('review Mail endpoints require session, workspace membership and readable records', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const workspace = (await call('/bootstrap')).value.workspace.id;
  await db.prepare('INSERT INTO vr_members (id,workspace_id,user_id,display_name,role) VALUES (?,?,?,?,?)')
    .bind(crypto.randomUUID(), workspace, 'viewer', 'Viewer', 'viewer').run();
  const record = (await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Private contact', visibility: 'restricted', data: { email: 'private@example.invalid' } } })).value.record;
  assert.equal((await call('/integrations/mail/status', { user: null })).status, 401);
  assert.equal((await call(`/integrations/records/${record.id}/mail`, { user: 'viewer', workspace })).status, 404);
  assert.ok([403, 404].includes((await call('/integrations/mail/status', { user: 'outsider', workspace })).status));
});
