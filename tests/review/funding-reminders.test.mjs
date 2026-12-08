import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { LocalDatabase } from '../../review/local-database.js'
import { handleApi } from '../../review/api.js'

/** Use real review SQLite and request authorization for reminder setting parity. */
test('review reminder policy defaults, partial writes, validation and manager permissions match native', async t => {
  const db = new LocalDatabase(':memory:'); t.after(() => db.close())
  db.migrate(fileURLToPath(new URL('../../drizzle', import.meta.url)))
  let workspace
  const call = async (endpoint, body, user = 'owner') => {
    const response = await handleApi(new Request(`https://review.example.test/api/v1${endpoint}`, {
      method: body === undefined ? 'GET' : 'PUT',
      headers: { Origin: 'https://review.example.test', 'oai-authenticated-user-id': user, 'oai-authenticated-user-name': user,
        ...(workspace ? { 'X-Vansor-Workspace': workspace } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), { DB: db })
    return { status: response.status, value: await response.json() }
  }
  const initial = await call('/bootstrap'); workspace = initial.value.workspace.id
  assert.deepEqual(initial.value.settings.fundingReminders, { enabled: true, daysBefore: 7 })
  const originalWeights = initial.value.settings.priorityWeights
  const update = await call('/settings', { fundingReminders: { enabled: false, daysBefore: 21 } })
  assert.equal(update.status, 200)
  assert.deepEqual(update.value.settings.fundingReminders, { enabled: false, daysBefore: 21 })
  assert.deepEqual(update.value.settings.priorityWeights, originalWeights)
  for (const invalid of [{ enabled: true, daysBefore: 0 }, { enabled: true, daysBefore: 366 }, { enabled: true, daysBefore: '7' }, { enabled: true, daysBefore: 7, channel: 'email' }, null]) {
    assert.equal((await call('/settings', { fundingReminders: invalid })).status, 422)
  }
  await db.prepare('INSERT INTO vr_members (id,workspace_id,user_id,display_name,role) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), workspace, 'viewer', 'Viewer', 'viewer').run()
  assert.deepEqual((await call('/settings', undefined, 'viewer')).value.settings.fundingReminders, { enabled: false, daysBefore: 21 })
  assert.equal((await call('/settings', { fundingReminders: { enabled: true, daysBefore: 7 } }, 'viewer')).status, 403)
  assert.deepEqual((await call('/settings')).value.settings.fundingReminders, { enabled: false, daysBefore: 21 })
})
