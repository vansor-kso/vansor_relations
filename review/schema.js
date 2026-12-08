import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Durable review data. Production Nextcloud owns its own OCP migrations. */
export const workspaces = sqliteTable('vr_workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  settingsJson: text('settings_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
});

export const members = sqliteTable('vr_members', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  userId: text('user_id').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull(),
}, table => [uniqueIndex('vr_member_unique').on(table.workspaceId, table.userId), index('vr_member_user').on(table.userId)]);

export const records = sqliteTable('vr_records', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  status: text('status').notNull(),
  priority: text('priority').notNull(),
  ownerId: text('owner_id').notNull(),
  ownerName: text('owner_name').notNull(),
  visibility: text('visibility').notNull(),
  allowedJson: text('allowed_json').notNull().default('[]'),
  rolesJson: text('roles_json').notNull().default('[]'),
  tagsJson: text('tags_json').notNull().default('[]'),
  dataJson: text('data_json').notNull().default('{}'),
  revision: integer('revision').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  deletedAt: text('deleted_at'),
  writeToken: text('write_token').notNull().default(''),
}, table => [index('vr_record_workspace_kind').on(table.workspaceId, table.kind), index('vr_record_workspace_updated').on(table.workspaceId, table.updatedAt)]);

export const references = sqliteTable('vr_references', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  sourceId: text('source_id').notNull().references(() => records.id),
  targetId: text('target_id').notNull().references(() => records.id),
}, table => [index('vr_reference_target').on(table.workspaceId, table.targetId), uniqueIndex('vr_reference_unique').on(table.sourceId, table.targetId)]);

export const audit = sqliteTable('vr_audit', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  recordId: text('record_id'),
  recordName: text('record_name').notNull(),
  action: text('action').notNull(),
  actorId: text('actor_id').notNull(),
  actorName: text('actor_name').notNull(),
  createdAt: text('created_at').notNull(),
  changesJson: text('changes_json').notNull().default('[]'),
}, table => [index('vr_audit_workspace').on(table.workspaceId, table.createdAt)]);
