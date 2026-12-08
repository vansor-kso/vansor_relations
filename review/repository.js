import { ApiError, requireThat } from './errors.js';
import { referenceIds } from '../shared/constants.js';

/** Convert database storage fields into the shared client record contract. */
export function decodeRecord(row) {
  return {
    id: row.id, workspaceId: row.workspace_id, kind: row.kind, name: row.name,
    status: row.status, priority: row.priority, ownerId: row.owner_id, ownerName: row.owner_name,
    visibility: row.visibility, allowedUserIds: JSON.parse(row.allowed_json),
    roles: JSON.parse(row.roles_json), tags: JSON.parse(row.tags_json), data: JSON.parse(row.data_json),
    revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at,
  };
}

/** Parameterized persistence and effective record permissions for one request. */
export class Repository {
  constructor(db, context) {
    this.db = db;
    this.context = context;
    this.workspaceId = context.workspace.id;
  }

  /** Managers can administer all records in their workspace. */
  get canManage() { return ['admin', 'manager'].includes(this.context.role); }
  get canEdit() { return this.canManage || this.context.role === 'editor'; }

  /** Read the ACL graph before any counts, searches, exports or details. */
  async visibleRecords(includeDeleted = false) {
    const result = await this.db.prepare('SELECT * FROM vr_records WHERE workspace_id = ? ORDER BY name COLLATE NOCASE, id').bind(this.workspaceId).all();
    const records = result.results.map(decodeRecord);
    const userId = this.context.user.id;
    const allowed = new Set(records.filter(record =>
      (includeDeleted || !record.deletedAt) && (this.canManage || record.visibility === 'workspace' || record.ownerId === userId || record.allowedUserIds.includes(userId)),
    ).map(record => record.id));
    const dependents = new Map();
    for (const record of records) for (const target of referenceIds(record)) {
      if (!dependents.has(target)) dependents.set(target, []);
      dependents.get(target).push(record.id);
    }
    // Breadth-first revocation is linear in records + links, including cycles.
    const removed = records.filter(record => !allowed.has(record.id)).map(record => record.id);
    for (const record of records) for (const target of referenceIds(record)) {
      if (!allowed.has(target) && allowed.delete(record.id)) removed.push(record.id);
    }
    for (let index = 0; index < removed.length; index++) {
      for (const dependent of dependents.get(removed[index]) || []) if (allowed.delete(dependent)) removed.push(dependent);
    }
    return records.filter(record => allowed.has(record.id));
  }

  /** Conceal the existence of inaccessible records. */
  async get(id, includeDeleted = false) {
    const row = (await this.visibleRecords(includeDeleted)).find(record => record.id === id);
    requireThat(row, 404, 'not_found', 'This record is unavailable or you no longer have access.');
    return row;
  }

  /** References cannot cross workspaces, bypass permissions or point at deleted rows. */
  async validateReferences(record, available = null) {
    const rows = available || await this.visibleRecords();
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const id of referenceIds(record)) requireThat(byId.has(id), 422, 'invalid_reference', 'A linked record is unavailable. Select a current record in this workspace.');
    for (const [field, kind] of [['organizationId', 'organization'], ['personId', 'person'], ['documentId', 'document']]) {
      const id = record.data[field];
      if (id) requireThat(byId.get(id)?.kind === kind, 422, 'invalid_reference', `${field} must reference a ${kind} record.`);
    }
    for (const assignment of record.kind === 'funding' ? (record.data.partnerAssignments || []) : []) {
      requireThat(['organization', 'person'].includes(byId.get(assignment.stakeholderId)?.kind), 422, 'invalid_reference', 'A funding partner must reference an accessible organisation or person.');
      for (const taskId of assignment.taskIds || []) requireThat(byId.get(taskId)?.kind === 'task', 422, 'invalid_reference', 'A partner work item must reference an accessible task.');
    }
  }

  /** Build a mutation audit entry without retaining private field values. */
  auditRow(record, action, changes = []) {
    return { id: crypto.randomUUID(), workspaceId: this.workspaceId, recordId: record?.id || null, recordName: record?.name || this.context.workspace.name, action, actorId: this.context.user.id, actorName: this.context.user.displayName, createdAt: new Date().toISOString(), changes };
  }

  /** Insert a validated batch atomically, using JSON to keep SQL parameter counts bounded. */
  async createMany(inputs, action = 'created', useGeneratedIds = false) {
    requireThat(this.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
    const time = new Date().toISOString();
    const records = inputs.map(input => ({ ...input, id: useGeneratedIds ? input.id : crypto.randomUUID(), workspaceId: this.workspaceId, revision: 1, createdAt: time, updatedAt: time, deletedAt: null, writeToken: crypto.randomUUID() }));
    return this.insertPrepared(records, action);
  }

  /** Insert preassigned IDs only for trusted, remapped fictional sample records. */
  async insertPrepared(records, action = 'created') {
    if (!records.length) return [];
    const references = records.flatMap(record => referenceIds(record).map(targetId => ({ id: crypto.randomUUID(), workspaceId: this.workspaceId, sourceId: record.id, targetId })));
    const audits = records.map(record => this.auditRow(record, action, Object.keys(record.data)));
    const statements = [this.db.prepare(`INSERT INTO vr_records
      (id,workspace_id,kind,name,status,priority,owner_id,owner_name,visibility,allowed_json,roles_json,tags_json,data_json,revision,created_at,updated_at,deleted_at,write_token)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.workspaceId'),json_extract(value,'$.kind'),json_extract(value,'$.name'),
      json_extract(value,'$.status'),json_extract(value,'$.priority'),json_extract(value,'$.ownerId'),json_extract(value,'$.ownerName'),
      json_extract(value,'$.visibility'),json_extract(value,'$.allowedUserIds'),json_extract(value,'$.roles'),json_extract(value,'$.tags'),
      json_extract(value,'$.data'),1,json_extract(value,'$.createdAt'),json_extract(value,'$.updatedAt'),NULL,json_extract(value,'$.writeToken')
      FROM json_each(?)`).bind(JSON.stringify(records))];
    if (references.length) statements.push(this.referenceInsert(references));
    statements.push(this.auditInsert(audits));
    try { await this.db.batch(statements); }
    catch (error) {
      if (/constraint|foreign key/i.test(error.message || '')) throw new ApiError(409, 'changed_reference', 'A linked record changed while saving. Refresh and try again.');
      throw error;
    }
    return records.map(({ writeToken, ...record }) => record);
  }

  /** Check targets again within the atomic batch to reject concurrent deletions. */
  referenceInsert(references, token = null) {
    return this.db.prepare(`INSERT INTO vr_references (id,workspace_id,source_id,target_id)
      SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.workspaceId'),json_extract(j.value,'$.sourceId'),
      CASE WHEN EXISTS (SELECT 1 FROM vr_records t WHERE t.id = json_extract(j.value,'$.targetId') AND t.workspace_id = json_extract(j.value,'$.workspaceId') AND t.deleted_at IS NULL)
      THEN json_extract(j.value,'$.targetId') ELSE NULL END
      FROM json_each(?) j
      WHERE ? IS NULL OR EXISTS (SELECT 1 FROM vr_records s WHERE s.id = json_extract(j.value,'$.sourceId') AND s.write_token = ?)`)
      .bind(JSON.stringify(references), token, token);
  }

  /** Conditionally insert audit rows only for the mutation that acquired its revision. */
  auditInsert(audits, token = null) {
    return this.db.prepare(`INSERT INTO vr_audit (id,workspace_id,record_id,record_name,action,actor_id,actor_name,created_at,changes_json)
      SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.workspaceId'),json_extract(j.value,'$.recordId'),json_extract(j.value,'$.recordName'),
      json_extract(j.value,'$.action'),json_extract(j.value,'$.actorId'),json_extract(j.value,'$.actorName'),json_extract(j.value,'$.createdAt'),json_extract(j.value,'$.changes')
      FROM json_each(?) j
      WHERE ? IS NULL OR EXISTS (SELECT 1 FROM vr_records r WHERE r.id = json_extract(j.value,'$.recordId') AND r.write_token = ?)`)
      .bind(JSON.stringify(audits), token, token);
  }

  /** Compare-and-swap updates prevent lost edits; related writes share one transaction. */
  async update(previous, input, revision) {
    this.checkRevision(previous, revision);
    requireThat(this.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
    if (!this.canManage && previous.ownerId !== this.context.user.id) {
      requireThat(['ownerId', 'visibility', 'allowedUserIds'].every(key => JSON.stringify(previous[key]) === JSON.stringify(input[key])), 403, 'owner_required', 'Only the record owner or a workspace manager can change record access.');
    }
    const token = crypto.randomUUID(), time = new Date().toISOString();
    const next = { ...input, id: previous.id, workspaceId: this.workspaceId, revision: previous.revision + 1, createdAt: previous.createdAt, updatedAt: time, deletedAt: null };
    const changes = ['name', 'roles', 'status', 'priority', 'ownerId', 'visibility', 'allowedUserIds', 'tags', 'data'].filter(key => JSON.stringify(previous[key]) !== JSON.stringify(next[key]));
    const statements = [this.db.prepare(`UPDATE vr_records SET name=?,status=?,priority=?,owner_id=?,owner_name=?,visibility=?,allowed_json=?,roles_json=?,tags_json=?,data_json=?,revision=revision+1,updated_at=?,write_token=?
      WHERE id=? AND workspace_id=? AND revision=? AND deleted_at IS NULL`).bind(next.name, next.status, next.priority, next.ownerId, next.ownerName, next.visibility, JSON.stringify(next.allowedUserIds), JSON.stringify(next.roles), JSON.stringify(next.tags), JSON.stringify(next.data), time, token, next.id, this.workspaceId, revision),
    this.db.prepare('DELETE FROM vr_references WHERE source_id=? AND EXISTS (SELECT 1 FROM vr_records WHERE id=? AND write_token=?)').bind(next.id, next.id, token)];
    const references = referenceIds(next).map(targetId => ({ id: crypto.randomUUID(), workspaceId: this.workspaceId, sourceId: next.id, targetId }));
    if (references.length) statements.push(this.referenceInsert(references, token));
    statements.push(this.auditInsert([this.auditRow(next, 'updated', changes)], token));
    let result;
    try { result = await this.db.batch(statements); }
    catch (error) {
      if (/constraint|foreign key/i.test(error.message || '')) throw new ApiError(409, 'changed_reference', 'A linked record changed while saving. Refresh and try again.');
      throw error;
    }
    requireThat(result[0].meta.changes === 1, 409, 'revision_conflict', 'Someone changed this record. Reload the current version before saving.');
    return next;
  }

  /** Soft delete only unreferenced records; no hidden cascade is performed. */
  async remove(previous, revision) {
    this.checkRevision(previous, revision);
    requireThat(this.canEdit, 403, 'forbidden', 'You have read-only access to this workspace.');
    const token = crypto.randomUUID(), time = new Date().toISOString();
    const result = await this.db.batch([
      this.db.prepare(`UPDATE vr_records SET deleted_at=?,updated_at=?,revision=revision+1,write_token=? WHERE id=? AND workspace_id=? AND revision=? AND deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM vr_references l JOIN vr_records s ON s.id=l.source_id WHERE l.target_id=vr_records.id AND s.deleted_at IS NULL)`)
        .bind(time, time, token, previous.id, this.workspaceId, revision),
      this.auditInsert([this.auditRow(previous, 'deleted', ['deletedAt'])], token),
    ]);
    requireThat(result[0].meta.changes === 1, 409, 'record_in_use', 'The record changed or is still linked from another record. Archive it, or remove those links before deletion.');
  }

  /** Restoring a deleted record is an explicit manager action. */
  async restore(previous, revision) {
    this.checkRevision(previous, revision);
    requireThat(this.canManage, 403, 'forbidden', 'Only a workspace manager can restore deleted records.');
    requireThat(previous.deletedAt, 409, 'not_deleted', 'This record is not deleted.');
    await this.validateReferences(previous);
    const token = crypto.randomUUID(), time = new Date().toISOString();
    const result = await this.db.batch([
      this.db.prepare('UPDATE vr_records SET deleted_at=NULL,updated_at=?,revision=revision+1,write_token=? WHERE id=? AND workspace_id=? AND revision=? AND deleted_at IS NOT NULL').bind(time, token, previous.id, this.workspaceId, revision),
      this.auditInsert([this.auditRow(previous, 'restored', ['deletedAt'])], token),
    ]);
    requireThat(result[0].meta.changes === 1, 409, 'revision_conflict', 'The record changed. Reload before restoring it.');
    return { ...previous, deletedAt: null, revision: previous.revision + 1, updatedAt: time };
  }

  /** A missing revision must never become an unconditional overwrite. */
  checkRevision(previous, revision) {
    requireThat(Number.isInteger(revision), 428, 'revision_required', 'The current record revision is required.');
    requireThat(previous.revision === revision, 409, 'revision_conflict', 'Someone changed this record. Reload the current version before saving.');
  }
}
