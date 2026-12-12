import { ApiError, requireThat, json } from './errors.js';
import { contextFor, createWorkspace, seedSamples } from './workspaces.js';
import { Repository } from './repository.js';
import { validateRecord, csvCell } from './validation.js';
import { validatePriorityWeights, validateProductPriorityRubric } from './planning-fields.js';
import { VERSION, KINDS, REFERENCE_KEYS, referenceIds } from '../shared/constants.js';
import { mailResponse } from './mail.js';
import { documentWorkspaceResponse } from './document-workspaces.js';
import { resolveProductPriorityRubric } from '../shared/product-priority-rubric.js';
import { normalizeFundingReminders } from '../shared/funding-reminders.js';
import { normalizeBranding } from '../shared/branding.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const REVIEW_LINKS = Object.freeze({
  packageUrl: `/downloads/vansor_relations-${VERSION}-unsigned.tar.gz`,
  sourceUrl: `/downloads/vansor-relations-source-${VERSION}.tar.gz`,
  verificationUrl: '/docs/VERIFICATION.md',
});
const CSV_FIELDS = ['id', 'kind', 'name', 'roles', 'status', 'priority', 'ownerName', 'organizationId', 'personId', 'email', 'phone', 'website', 'country', 'city', 'latitude', 'longitude', 'tags', 'description'];

/** Read a bounded JSON payload and reject cross-origin mutations. */
async function bodyFor(request) {
  requireThat(request.headers.get('Origin') === new URL(request.url).origin, 403, 'cross_origin', 'This change must be made from the application.');
  requireThat((request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json'), 415, 'content_type', 'Send JSON to this endpoint.');
  requireThat(Number(request.headers.get('Content-Length') || 0) <= MAX_BODY_BYTES, 413, 'body_too_large', 'This request exceeds 2 MiB.');
  const reader = request.body?.getReader();
  if (!reader) return {};
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new ApiError(413, 'body_too_large', 'This request exceeds 2 MiB.'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes) || '{}'); }
  catch { throw new ApiError(400, 'invalid_json', 'The request is not valid JSON.'); }
}

/** Bounded pagination, after access filtering, gives truthful totals. */
function page(items, searchParams, defaultLimit = 200) {
  const rawOffset = Number(searchParams.get('offset') || 0), rawLimit = Number(searchParams.get('limit') || defaultLimit);
  requireThat(Number.isInteger(rawOffset) && rawOffset >= 0 && Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 1000, 422, 'pagination', 'Use a non-negative offset and a limit between 1 and 1000.');
  return { items: items.slice(rawOffset, rawOffset + rawLimit), total: items.length, offset: rawOffset, limit: rawLimit };
}

/** Validate every imported record before any row is written. */
async function previewImport(body, repo, context) {
  requireThat(repo.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
  requireThat(Array.isArray(body.records) && body.records.length > 0 && body.records.length <= 1000, 422, 'validation', 'Import between 1 and 1000 records at a time.');
  const available = await repo.visibleRecords();
  const mappedIds = new Map();
  const duplicateIds = new Set();
  for (const input of body.records) {
    if (typeof input?.id === 'string' && input.id) {
      if (mappedIds.has(input.id)) duplicateIds.add(input.id);
      else mappedIds.set(input.id, crypto.randomUUID());
    }
  }
  const normalized = new Array(body.records.length).fill(null);
  const rows = [];
  for (let index = 0; index < body.records.length; index++) {
    try {
      const record = validateRecord(body.records[index], context, null, true);
      requireThat(!duplicateIds.has(body.records[index].id), 422, 'duplicate_import_id', 'This source ID occurs more than once in the import.');
      record.id = mappedIds.get(body.records[index].id) || crypto.randomUUID();
      for (const key of REFERENCE_KEYS) if (mappedIds.has(record.data[key])) record.data[key] = mappedIds.get(record.data[key]);
      if (record.data.relatedIds) record.data.relatedIds = record.data.relatedIds.map(id => mappedIds.get(id) || id);
      if (record.kind === 'funding') for (const assignment of record.data.partnerAssignments || []) {
        assignment.stakeholderId = mappedIds.get(assignment.stakeholderId) || assignment.stakeholderId;
        assignment.taskIds = (assignment.taskIds || []).map(id => mappedIds.get(id) || id);
      }
      requireThat(!referenceIds(record).includes(record.id), 422, 'invalid_reference', 'A record cannot reference itself.');
      normalized[index] = record;
      rows.push({ index, valid: true, errors: [] });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      rows.push({ index, valid: false, errors: [error.message] });
    }
  }
  const graph = [...available, ...normalized.filter(Boolean)];
  for (let index = 0; index < normalized.length; index++) {
    if (!normalized[index]) continue;
    try { await repo.validateReferences(normalized[index], graph); }
    catch (error) {
      if (!(error instanceof ApiError)) throw error;
      rows[index] = { index, valid: false, errors: [error.message] };
    }
  }
  const validCount = rows.filter(row => row.valid).length;
  return { normalized: normalized.filter(Boolean), valid: rows.every(row => row.valid), rows, counts: { valid: validCount, invalid: rows.length - validCount } };
}

/** Serve the same application API contract as the native Nextcloud backend. */
export async function handleApi(request, env, hasAsset = () => false) {
  try {
    requireThat(env.DB, 503, 'database_unavailable', 'The review database is not connected. Please retry after deployment finishes.');
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, '').replace(/\/$/, '') || '/';
    const method = request.method;
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await bodyFor(request) : {};
    const context = await contextFor(env.DB, request, path === '/bootstrap' && method === 'GET');
    const repo = new Repository(env.DB, context);
    const documents = await documentWorkspaceResponse(path, method, repo, url.searchParams);
    if (documents) return json(documents);
    const mail = await mailResponse(path, method, repo);
    if (mail) return json(mail);

    if (path === '/bootstrap' && method === 'GET') return json({
      ...context, mode: 'review', version: VERSION,
      capabilities: { canEdit: repo.canEdit, canManage: repo.canManage, canExport: true, canManageMembers: false, files: false, notifications: false },
      readiness: {
        target: 'Nextcloud 35.0.3 · All-in-One', status: 'Standalone review', appStore: 'Not checked by this review service', productionReady: false,
        nativePackage: hasAsset(REVIEW_LINKS.packageUrl) ? 'Unsigned review package' : null,
        ...Object.fromEntries(Object.entries(REVIEW_LINKS).filter(([, href]) => hasAsset(href))),
      },
    });
    if (path === '/workspaces' && method === 'POST') return json({ workspace: await createWorkspace(env.DB, context.user, body.name) }, 201);
    if (path === '/records' && method === 'GET') {
      const includeDeleted = url.searchParams.get('includeDeleted') === '1';
      requireThat(!includeDeleted || repo.canManage, 403, 'forbidden', 'Only managers can view deleted records.');
      let items = await repo.visibleRecords(includeDeleted);
      for (const key of ['kind', 'status', 'priority', 'ownerId']) {
        const value = url.searchParams.get(key);
        if (value) items = items.filter(record => record[key] === value);
      }
      const role = url.searchParams.get('role');
      if (role) items = items.filter(record => record.roles.includes(role));
      const q = url.searchParams.get('q')?.trim().toLocaleLowerCase();
      if (q) items = items.filter(record => `${record.name} ${record.roles.join(' ')} ${record.tags.join(' ')} ${JSON.stringify(record.data)}`.toLocaleLowerCase().includes(q));
      return json(page(items, url.searchParams));
    }
    if (path === '/records' && method === 'POST') {
      requireThat(repo.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
      const record = validateRecord(body, context);
      await repo.validateReferences(record);
      return json({ record: (await repo.createMany([record]))[0] }, 201);
    }
    const recordPath = path.match(/^\/records\/([a-zA-Z0-9_-]+)(\/restore)?$/);
    if (recordPath) {
      const previous = await repo.get(recordPath[1], Boolean(recordPath[2]));
      if (recordPath[2] && method === 'POST') return json({ record: await repo.restore(previous, body.revision) });
      if (!recordPath[2] && method === 'GET') return json({ record: previous });
      if (!recordPath[2] && method === 'PUT') {
        requireThat(repo.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
        const record = validateRecord(body, context, previous);
        await repo.validateReferences(record);
        return json({ record: await repo.update(previous, record, body.revision) });
      }
      if (!recordPath[2] && method === 'DELETE') { await repo.remove(previous, body.revision); return json({ ok: true }); }
    }
    if (path === '/audit' && method === 'GET') {
      const visible = new Set((await repo.visibleRecords(true)).map(record => record.id));
      const rows = await env.DB.prepare('SELECT * FROM vr_audit WHERE workspace_id=? ORDER BY created_at DESC,id DESC').bind(context.workspace.id).all();
      const items = rows.results.filter(row => row.record_id ? visible.has(row.record_id) : repo.canManage).map(row => ({ id: row.id, recordId: row.record_id, recordName: row.record_name, action: row.action, actorId: row.actor_id, actorName: row.actor_name, createdAt: row.created_at, changes: JSON.parse(row.changes_json) }));
      return json(page(items, url.searchParams, 100));
    }
    if (path === '/export' && method === 'GET') {
      const records = await repo.visibleRecords();
      const format = url.searchParams.get('format') || 'json';
      requireThat(['json', 'csv'].includes(format), 422, 'format', 'Choose JSON or CSV export.');
      if (format === 'json') return json({ schemaVersion: 1, exportedAt: new Date().toISOString(), workspace: context.workspace, records }, 200, { 'Content-Disposition': 'attachment; filename="vansor-relations-export.json"' });
      const rows = records.filter(record => ['organization', 'person', 'site'].includes(record.kind)).map(record => CSV_FIELDS.map(key => {
        const value = key in record ? record[key] : record.data[key];
        return csvCell(Array.isArray(value) ? value.join('; ') : value);
      }).join(','));
      return new Response('\uFEFF' + [CSV_FIELDS.map(csvCell).join(','), ...rows].join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="vansor-relations-directory.csv"', 'X-Content-Type-Options': 'nosniff' } });
    }
    if ((path === '/import/preview' || path === '/import/commit') && method === 'POST') {
      const preview = await previewImport(body, repo, context);
      if (path === '/import/preview') { const { normalized, ...result } = preview; return json(result); }
      requireThat(body.confirmed === true, 422, 'confirmation_required', 'Review the import preview and confirm before importing.');
      requireThat(preview.valid, 422, 'invalid_import', 'Fix all invalid rows before importing.', { rows: preview.rows });
      const records = await repo.createMany(preview.normalized, 'imported', true);
      return json({ created: records.length, ids: records.map(record => record.id) }, 201);
    }
    if (path === '/settings' && method === 'GET') return json({ settings: context.settings });
    if (path === '/settings' && method === 'PUT') {
      requireThat(repo.canManage, 403, 'forbidden', 'Only a workspace manager can change settings.');
      const input = body.settings || body;
      const settings = { ...context.settings };
      if (input.priorityWeights !== undefined && input.productPriorityRubric === undefined && settings.productPriorityRubric == null) {
        settings.productPriorityRubric = resolveProductPriorityRubric(null, settings.priorityWeights);
      }
      if (input.roles !== undefined) {
        requireThat(Array.isArray(input.roles) && input.roles.length > 0 && input.roles.length <= 40 && input.roles.every(role => typeof role === 'string' && role.trim() && role.length <= 80), 422, 'validation', 'Provide up to 40 role labels of at most 80 characters.');
        settings.roles = [...new Set(input.roles.map(role => role.trim()))];
      }
      if (input.staleDays !== undefined) {
        requireThat(Number.isInteger(input.staleDays) && input.staleDays >= 1 && input.staleDays <= 3650, 422, 'validation', 'Stale days must be between 1 and 3650.');
        settings.staleDays = input.staleDays;
      }
      if (input.defaultCurrency !== undefined) { requireThat(/^[A-Z]{3}$/.test(input.defaultCurrency), 422, 'validation', 'Choose a three-letter currency code.'); settings.defaultCurrency = input.defaultCurrency; }
      if (input.priorityWeights !== undefined) settings.priorityWeights = validatePriorityWeights(input.priorityWeights);
      if (input.productPriorityRubric !== undefined) settings.productPriorityRubric = validateProductPriorityRubric(input.productPriorityRubric);
      if (input.fundingReminders !== undefined) {
        try { settings.fundingReminders = normalizeFundingReminders(input.fundingReminders); }
        catch (error) { throw new ApiError(422, 'validation', error.message, { field: 'fundingReminders' }); }
      }
      if (input.branding !== undefined) {
        try { settings.branding = normalizeBranding(input.branding); }
        catch (error) { throw new ApiError(422, 'validation', error.message, { field: 'branding' }); }
      }
      if (input.customFields !== undefined) {
        requireThat(Array.isArray(input.customFields) && input.customFields.length <= 80 && JSON.stringify(input.customFields).length < 32768, 422, 'validation', 'Provide at most 80 custom fields.');
        const keys = new Set();
        for (const field of input.customFields) {
          requireThat(field && typeof field.key === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(field.key) && !keys.has(field.key) && typeof field.label === 'string' && field.label.trim() && field.label.length <= 100 && ['text', 'number', 'date', 'boolean', 'select', 'url', 'email'].includes(field.type || 'text'), 422, 'validation', 'Each custom field needs a unique key, a label and a supported type.');
          if (field.options !== undefined) requireThat(Array.isArray(field.options) && field.options.length <= 100 && field.options.every(value => typeof value === 'string' && value.length <= 100), 422, 'validation', 'Custom field options must be text labels.');
          if (field.required !== undefined) requireThat(typeof field.required === 'boolean', 422, 'validation', 'Required must be true or false.');
          if (field.kinds !== undefined) requireThat(Array.isArray(field.kinds) && field.kinds.length <= KINDS.length && field.kinds.every(kind => KINDS.includes(kind)), 422, 'validation', 'Custom field record types must be supported.');
          keys.add(field.key);
        }
        settings.customFields = input.customFields;
      }
      const token = repo.auditRow(null, 'settings_updated', Object.keys(input));
      await env.DB.batch([env.DB.prepare('UPDATE vr_workspaces SET settings_json=? WHERE id=?').bind(JSON.stringify(settings), context.workspace.id), repo.auditInsert([token])]);
      return json({ settings });
    }
    if (path === '/members' && method === 'GET') return json({ members: context.members });
    if (path.startsWith('/members') && method !== 'GET') throw new ApiError(501, 'native_feature', 'This private review uses your Sites identity. Workspace user management is available in the native Nextcloud app.');
    if (path === '/sample-data' && method === 'POST') return json({ created: await seedSamples(env.DB, context) }, 201);
    if (path.startsWith('/files/')) throw new ApiError(501, 'native_feature', 'Nextcloud file permissions are available when this app runs inside Nextcloud. This review stores document references.');
    throw new ApiError(404, 'not_found', 'This endpoint does not exist.');
  } catch (error) {
    if (error instanceof ApiError) return json({ error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } }, error.status);
    console.error('VANSOR review API error', error?.name, error?.message);
    return json({ error: { code: 'internal_error', message: 'The request could not be completed. Your changes were not confirmed. Please retry.' } }, 500);
  }
}
