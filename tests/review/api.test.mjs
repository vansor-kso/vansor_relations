import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { LocalDatabase } from '../../review/local-database.js';
import { handleApi } from '../../review/api.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const origin = 'https://review.example.test';

/** Use the production handler with real SQLite transactions, never a mocked store. */
function fixture(filename = ':memory:') {
  const db = new LocalDatabase(filename);
  db.migrate(path.join(root, 'drizzle'));
  const call = async (endpoint, { user = 'owner', method = 'GET', body, workspace, extra = {} } = {}) => {
    const headers = { Origin: origin, ...extra };
    if (user) { headers['oai-authenticated-user-id'] = user; headers['oai-authenticated-user-name'] = user; }
    if (workspace) headers['X-Vansor-Workspace'] = workspace;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await handleApi(new Request(`${origin}/api/v1${endpoint}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), { DB: db });
    const value = response.headers.get('Content-Type')?.includes('json') ? await response.json() : await response.text();
    return { status: response.status, value, headers: response.headers };
  };
  return { db, call };
}

async function addMember(db, workspace, user, role) {
  await db.prepare('INSERT INTO vr_members (id,workspace_id,user_id,display_name,role) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), workspace, user, user, role).run();
}

test('requires authenticated identity, exact origin, and workspace membership', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  assert.equal((await call('/bootstrap', { user: null })).status, 401);
  assert.equal((await call('/bootstrap')).status, 200);
  assert.equal((await call('/records', { workspace: 'someone-else' })).status, 403);
  assert.equal((await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Blocked' }, extra: { Origin: 'https://attacker.example' } })).status, 403);
});

test('bootstrap seeds 102 canonical fictional records once and keeps users isolated', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const a = await call('/bootstrap');
  assert.equal(a.value.user.id, 'owner');
  assert.equal(a.value.capabilities.canManage, true);
  assert.equal((await call('/records')).value.total, 102);
  await call('/bootstrap');
  assert.equal((await call('/records?kind=organization')).value.total, 15);
  assert.equal((await call('/records?kind=site')).value.total, 15);
  const b = await call('/bootstrap', { user: 'another-owner' });
  assert.notEqual(a.value.workspace.id, b.value.workspace.id);
  assert.equal((await call('/records', { user: 'another-owner', workspace: a.value.workspace.id })).status, 403);
  assert.equal((await call('/sample-data', { method: 'POST', body: {} })).status, 409);
});

test('CRUD persists revisions and rejects missing and stale versions without spurious audit events', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const created = await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Created in test', roles: ['Customer'], data: { email: 'person@example.test' } } });
  assert.equal(created.status, 201);
  const record = created.value.record;
  assert.equal(record.revision, 1);
  const missing = { ...record, name: 'Missing revision' }; delete missing.revision;
  assert.equal((await call(`/records/${record.id}`, { method: 'PUT', body: missing })).status, 428);
  const edits = await Promise.all(['Edit one', 'Edit two'].map(name => call(`/records/${record.id}`, { method: 'PUT', body: { ...record, name } })));
  assert.deepEqual(edits.map(result => result.status).sort(), [200, 409]);
  assert.equal((await call(`/records/${record.id}`)).value.record.revision, 2);
  const audit = (await call('/audit?limit=1000')).value.items.filter(item => item.recordId === record.id);
  assert.equal(audit.length, 2);
  assert.ok(audit.every(item => !JSON.stringify(item.changes).includes('person@example.test')));
});

test('record ACL propagates through references before list, search, counts, export and audit', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const workspace = (await call('/bootstrap')).value.workspace.id;
  await addMember(db, workspace, 'viewer', 'viewer');
  const parent = (await call('/records', { method: 'POST', body: { kind: 'organization', name: 'CONFIDENTIAL INVESTOR', visibility: 'restricted' } })).value.record;
  const child = (await call('/records', { method: 'POST', body: { kind: 'task', name: 'CONFIDENTIAL INVESTOR follow-up', data: { relatedId: parent.id } } })).value.record;
  const grandchild = (await call('/records', { method: 'POST', body: { kind: 'document', name: 'CONFIDENTIAL INVESTOR paper', data: { relatedIds: [child.id] } } })).value.record;
  for (const id of [parent.id, child.id, grandchild.id]) assert.equal((await call(`/records/${id}`, { user: 'viewer', workspace })).status, 404);
  assert.equal((await call('/records?q=CONFIDENTIAL', { user: 'viewer', workspace })).value.total, 0);
  for (const endpoint of ['/export?format=json', '/export?format=csv', '/audit?limit=1000']) assert.ok(!JSON.stringify((await call(endpoint, { user: 'viewer', workspace })).value).includes('CONFIDENTIAL'));
  assert.equal((await call('/records', { user: 'viewer', workspace, method: 'POST', body: { kind: 'organization', name: 'Forbidden' } })).status, 403);
  await call(`/records/${parent.id}`, { method: 'PUT', body: { ...parent, visibility: 'workspace' } });
  assert.equal((await call(`/records/${grandchild.id}`, { user: 'viewer', workspace })).status, 200);
});

test('changing parent access immediately revokes dependent reads', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const workspace = (await call('/bootstrap')).value.workspace.id;
  await addMember(db, workspace, 'editor', 'editor');
  const parent = (await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Will be restricted' } })).value.record;
  const child = (await call('/records', { method: 'POST', body: { kind: 'person', name: 'Related contact', data: { organizationId: parent.id } } })).value.record;
  assert.equal((await call(`/records/${child.id}`, { user: 'editor', workspace })).status, 200);
  await call(`/records/${parent.id}`, { method: 'PUT', body: { ...parent, visibility: 'restricted' } });
  assert.equal((await call(`/records/${child.id}`, { user: 'editor', workspace })).status, 404);
  assert.equal((await call('/settings', { user: 'editor', workspace, method: 'PUT', body: { staleDays: 99 } })).status, 403);
});

test('validates coordinates, unsafe links, typed references, owners, and numeric amounts', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const org = (await call('/records?kind=organization')).value.items[0];
  const invalid = [
    { kind: 'site', name: 'Bad latitude', data: { organizationId: org.id, latitude: 91, longitude: 10 } },
    { kind: 'site', name: 'Unpaired coordinate', data: { organizationId: org.id, latitude: 50 } },
    { kind: 'document', name: 'Unsafe', data: { url: 'javascript:alert(1)' } },
    { kind: 'task', name: 'Wrong link', data: { relatedId: 'missing' } },
    { kind: 'organization', name: 'Wrong owner', ownerId: 'not-a-member' },
    { kind: 'opportunity', name: 'Bad forecast', data: { amount: -1 } },
    { kind: 'opportunity', name: 'Bad probability', data: { probability: 101 } },
  ];
  for (const body of invalid) assert.equal((await call('/records', { method: 'POST', body })).status, 422, body.name);
});

test('import preview makes no writes; a mixed invalid batch commits nothing; valid batch is atomic', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const before = (await call('/records')).value.total;
  const records = [{ kind: 'organization', name: 'Valid imported row', id: 'attacker-id', visibility: 'restricted', ownerId: 'attacker' }, { kind: 'unsupported', name: 'Invalid imported row' }];
  const preview = await call('/import/preview', { method: 'POST', body: { records } });
  assert.equal(preview.value.valid, false);
  assert.deepEqual(preview.value.counts, { valid: 1, invalid: 1 });
  assert.equal((await call('/import/commit', { method: 'POST', body: { records, confirmed: true } })).status, 422);
  assert.equal((await call('/records')).value.total, before);
  const success = await call('/import/commit', { method: 'POST', body: { records: records.slice(0, 1), confirmed: true } });
  assert.equal(success.status, 201);
  const inserted = (await call(`/records/${success.value.ids[0]}`)).value.record;
  assert.equal(inserted.ownerId, 'owner');
  assert.equal(inserted.visibility, 'restricted');
  assert.notEqual(inserted.id, 'attacker-id');
});

test('CSV export neutralizes formula cells and retains quotes and Unicode', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  await call('/records', { method: 'POST', body: { kind: 'organization', name: '=HYPERLINK("bad")', data: { description: 'Århus, "quoted"' } } });
  const result = await call('/export?format=csv');
  assert.equal(result.status, 200);
  assert.ok(result.value.includes('"\'=HYPERLINK(""bad"")"'));
  assert.ok(result.value.includes('Århus, ""quoted""'));
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
});

test('complete JSON business graphs round-trip into an empty workspace with fresh IDs and intact links', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const exported = (await call('/export?format=json')).value;
  const workspace = (await call('/workspaces', { method: 'POST', body: { name: 'Portable graph test' } })).value.workspace.id;
  const preview = await call('/import/preview', { workspace, method: 'POST', body: { records: exported.records } });
  assert.equal(preview.value.valid, true);
  const imported = await call('/import/commit', { workspace, method: 'POST', body: { records: exported.records, confirmed: true } });
  assert.equal(imported.status, 201);
  assert.equal(imported.value.created, 102);
  const rows = (await call('/records?limit=1000', { workspace })).value.items;
  const ids = new Set(rows.map(record => record.id));
  assert.ok(exported.records.every(record => !ids.has(record.id)));
  for (const record of rows) {
    for (const key of ['organizationId', 'personId', 'relatedId', 'sourceId', 'targetId', 'documentId']) if (record.data[key]) assert.ok(ids.has(record.data[key]), `${record.name}: ${key}`);
    for (const id of record.data.relatedIds || []) assert.ok(ids.has(id));
  }
  const duplicate = await call('/import/preview', { workspace, method: 'POST', body: { records: [exported.records[0], exported.records[0]] } });
  assert.equal(duplicate.value.valid, false);
  assert.equal(duplicate.value.counts.invalid, 2);
});

test('an allowed editor can change content but cannot take ownership or broaden record access', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const workspace = (await call('/bootstrap')).value.workspace.id;
  await addMember(db, workspace, 'editor', 'editor');
  const record = (await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Shared restricted record', visibility: 'restricted', allowedUserIds: ['editor'] } })).value.record;
  assert.equal((await call(`/records/${record.id}`, { workspace, user: 'editor', method: 'PUT', body: { ...record, visibility: 'workspace' } })).status, 403);
  assert.equal((await call(`/records/${record.id}`, { workspace, user: 'editor', method: 'PUT', body: { ...record, ownerId: 'editor' } })).status, 403);
  assert.equal((await call(`/records/${record.id}`, { workspace, user: 'editor', method: 'PUT', body: { ...record, name: 'Edited content only' } })).status, 200);
});

test('linked deletion is refused; deliberate unlink, soft delete and restore preserve history', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const parent = (await call('/records', { method: 'POST', body: { kind: 'organization', name: 'Delete test' } })).value.record;
  const child = (await call('/records', { method: 'POST', body: { kind: 'task', name: 'Linked test', data: { relatedId: parent.id } } })).value.record;
  assert.equal((await call(`/records/${parent.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 409);
  assert.equal((await call(`/records/${child.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 200);
  assert.equal((await call(`/records/${parent.id}`, { method: 'DELETE', body: { revision: 1 } })).status, 200);
  assert.equal((await call(`/records/${parent.id}`)).status, 404);
  const restored = await call(`/records/${parent.id}/restore`, { method: 'POST', body: { revision: 2 } });
  assert.equal(restored.status, 200);
  assert.equal(restored.value.record.revision, 3);
});

test('task completion timestamps are real state transitions, and internal notes are not contacts', async t => {
  const { db, call } = fixture(); t.after(() => db.close()); await call('/bootstrap');
  const task = (await call('/records', { method: 'POST', body: { kind: 'task', name: 'Complete me' } })).value.record;
  const done = (await call(`/records/${task.id}`, { method: 'PUT', body: { ...task, status: 'done' } })).value.record;
  assert.ok(done.data.completedAt);
  const reopened = (await call(`/records/${task.id}`, { method: 'PUT', body: { ...done, status: 'open' } })).value.record;
  assert.equal(reopened.data.completedAt, null);
  const note = (await call('/records', { method: 'POST', body: { kind: 'interaction', name: 'Internal note', data: { channel: 'note', completed: true } } })).value.record;
  assert.equal(note.data.completed, false);
});

test('durable storage survives a server restart and schema migrations are idempotent', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'vansor-review-test-'));
  const filename = path.join(directory, 'review.sqlite');
  try {
    const first = fixture(filename); await first.call('/bootstrap');
    const record = (await first.call('/records', { method: 'POST', body: { kind: 'feedback', name: 'Persistent review feedback', data: { screen: 'map', severity: 'idea', description: 'Test persisted data' } } })).value.record;
    first.db.close();
    const second = fixture(filename);
    assert.equal((await second.call(`/records/${record.id}`)).value.record.name, record.name);
    assert.equal((await second.call('/records')).value.total, 103);
    second.db.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('funding partner and task links enforce kind, ACL, deletion protection and import remapping', async t => {
  const { db, call } = fixture(); t.after(() => db.close());
  const workspace = (await call('/bootstrap')).value.workspace.id;
  await addMember(db, workspace, 'partner-viewer', 'viewer');
  const create = async body => (await call('/records', { method: 'POST', body })).value.record;
  const partner = await create({ kind: 'organization', name: 'Private partner capability', visibility: 'restricted', data: { expertiseTags: ['Radar'], capacityNotes: 'Unconfirmed' } });
  const task = await create({ kind: 'task', name: 'Draft validation work plan' });
  const body = { kind: 'funding', name: 'Private partner funding', data: {
    partnerNeeds: [{ id: 'testing', title: 'Test partner' }], partnerAssignments: [{ id: 'candidate', needId: 'testing', stakeholderId: partner.id, taskIds: [task.id] }],
  } };
  const fund = await create(body);
  assert.ok(fund, 'Canonical partner record should be created.');
  assert.equal((await call(`/records/${fund.id}`, { user: 'partner-viewer', workspace })).status, 404);
  assert.ok(!JSON.stringify((await call('/export?format=json', { user: 'partner-viewer', workspace })).value).includes('Private partner'));
  assert.equal((await call(`/records/${partner.id}`, { method: 'DELETE', body: { revision: partner.revision } })).status, 409);
  assert.equal((await call(`/records/${task.id}`, { method: 'DELETE', body: { revision: task.revision } })).status, 409);
  const wrongPartner = structuredClone(body); wrongPartner.data.partnerAssignments[0].stakeholderId = task.id;
  assert.equal((await call('/records', { method: 'POST', body: wrongPartner })).status, 422);
  const wrongTask = structuredClone(body); wrongTask.data.partnerAssignments[0].taskIds = [partner.id];
  assert.equal((await call('/records', { method: 'POST', body: wrongTask })).status, 422);
  const batch = [partner, task, fund].map(record => ({ ...record, name: record.name + ' transferred' }));
  const imported = await call('/import/commit', { method: 'POST', body: { records: batch, confirmed: true } });
  assert.equal(imported.status, 201);
  const all = (await call('/records?limit=1000')).value.items;
  const importedFund = all.find(record => record.name === fund.name + ' transferred');
  const importedPartner = all.find(record => record.name === partner.name + ' transferred');
  const importedTask = all.find(record => record.name === task.name + ' transferred');
  assert.equal(importedFund.data.partnerAssignments[0].stakeholderId, importedPartner.id);
  assert.deepEqual(importedFund.data.partnerAssignments[0].taskIds, [importedTask.id]);
  assert.notEqual(importedPartner.id, partner.id);
  assert.equal(importedFund.data.partnerAssignments[0].needId, 'testing');
});
