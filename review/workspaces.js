import { DEFAULT_SETTINGS, REFERENCE_KEYS } from '../shared/constants.js';
import sampleRecords from '../shared/sample-records.json' with { type: 'json' };
import { requireThat } from './errors.js';
import { Repository } from './repository.js';

/** Derive stable per-workspace sample IDs without sharing business records across users. */
async function stableId(value) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const hex = [...hash.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Trust only the authenticated identity supplied by the Sites ingress. */
export function authenticatedUser(request) {
  const id = request.headers.get('oai-authenticated-user-id');
  requireThat(id && id.length <= 255, 401, 'authentication_required', 'Sign in to open this private review.');
  let name = request.headers.get('oai-authenticated-user-full-name') || request.headers.get('oai-authenticated-user-name') || '';
  if (name && request.headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf-8') {
    try { name = decodeURIComponent(name); } catch { name = ''; }
  }
  if (!name) name = request.headers.get('oai-authenticated-user-email')?.split('@')[0] || 'Workspace owner';
  return { id, displayName: name.replace(/[\x00-\x1F\x7F]/g, '').slice(0, 120), isAdmin: false };
}

/** Read the user's accessible workspaces, never a global directory of users. */
export async function listWorkspaces(db, userId) {
  const rows = await db.prepare('SELECT w.id,w.name,m.role FROM vr_workspaces w JOIN vr_members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created_at,w.id').bind(userId).all();
  return rows.results;
}

/** Create a workspace and its first administrator in one transaction. */
export async function createWorkspace(db, user, name, id = crypto.randomUUID(), reviewSeed = false) {
  requireThat(typeof name === 'string' && name.trim().length > 0 && name.length <= 120, 422, 'validation', 'Workspace name is required and must be at most 120 characters.');
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO vr_workspaces (id,name,settings_json,created_at) VALUES (?,?,?,?)').bind(id, name.trim(), JSON.stringify({ ...DEFAULT_SETTINGS, sampleData: reviewSeed }), now),
    db.prepare('INSERT OR IGNORE INTO vr_members (id,workspace_id,user_id,display_name,role) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), id, user.id, user.displayName, 'admin'),
  ]);
  return { id, name: name.trim(), role: 'admin' };
}

/** Resolve one membership for every API request; a caller cannot choose another user's workspace. */
export async function contextFor(db, request, createFirst = false) {
  const user = authenticatedUser(request);
  let workspaces = await listWorkspaces(db, user.id);
  if (!workspaces.length && createFirst) {
    const id = await stableId(`vansor-review-workspace:${user.id}`);
    await createWorkspace(db, user, 'VANSOR · Review', id, true);
    workspaces = await listWorkspaces(db, user.id);
  }
  requireThat(workspaces.length, 404, 'no_workspace', 'Open the application to create your workspace first.');
  const selected = request.headers.get('X-Vansor-Workspace') || workspaces[0].id;
  const workspace = workspaces.find(item => item.id === selected);
  requireThat(workspace, 403, 'workspace_forbidden', 'You do not have access to this workspace.');
  const memberRows = await db.prepare('SELECT user_id,display_name,role FROM vr_members WHERE workspace_id=? ORDER BY display_name').bind(selected).all();
  const members = memberRows.results.map(row => ({ userId: row.user_id, displayName: row.display_name, role: row.role }));
  const row = await db.prepare('SELECT settings_json FROM vr_workspaces WHERE id=?').bind(selected).first();
  const context = { user: { ...user, isAdmin: workspace.role === 'admin' }, workspace: { id: workspace.id, name: workspace.name }, workspaces, members, role: workspace.role, settings: { ...DEFAULT_SETTINGS, ...JSON.parse(row.settings_json) } };
  if (createFirst && context.settings.sampleData) {
    const count = await db.prepare('SELECT COUNT(*) AS n FROM vr_records WHERE workspace_id=?').bind(selected).first();
    if (!count.n) await seedSamples(db, context);
  }
  return context;
}

/** Insert only fictional demonstration data, remapping every canonical relationship. */
export async function seedSamples(db, context) {
  const repo = new Repository(db, context);
  requireThat(repo.canManage, 403, 'forbidden', 'Only a workspace manager can load examples.');
  const count = await db.prepare('SELECT COUNT(*) AS n FROM vr_records WHERE workspace_id=?').bind(context.workspace.id).first();
  requireThat(!count.n, 409, 'workspace_not_empty', 'Examples can only be loaded into an empty workspace.');
  const ids = new Map(await Promise.all(sampleRecords.map(async record => [record.id, await stableId(`${context.workspace.id}:${record.id}`)])));
  const now = new Date().toISOString();
  const records = sampleRecords.map(sample => {
    const record = structuredClone(sample);
    const data = record.data;
    for (const key of REFERENCE_KEYS) if (data[key]) data[key] = ids.get(data[key]);
    if (data.relatedIds) data.relatedIds = data.relatedIds.map(id => ids.get(id));
    return { ...record, id: ids.get(sample.id), workspaceId: context.workspace.id, ownerId: context.user.id, ownerName: context.user.displayName, createdAt: now, updatedAt: now, revision: 1, deletedAt: null, writeToken: crypto.randomUUID() };
  });
  try { await repo.insertPrepared(records, 'sample_loaded'); }
  catch (error) {
    // Two first-load requests may race. The stable IDs and atomic batch make the second harmless.
    const current = await db.prepare('SELECT COUNT(*) AS n FROM vr_records WHERE workspace_id=?').bind(context.workspace.id).first();
    if (current.n !== records.length) throw error;
  }
  await db.prepare('UPDATE vr_workspaces SET settings_json=? WHERE id=?').bind(JSON.stringify({ ...context.settings, sampleData: true }), context.workspace.id).run();
  return records.length;
}
