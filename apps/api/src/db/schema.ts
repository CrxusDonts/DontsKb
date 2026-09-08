import type { EditorDocument, SearchBlock } from '@dontskb/editor';
import { sql } from 'drizzle-orm';
import { boolean, check, customType, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

export const user = pgTable('user', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const session = pgTable('session', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').$onUpdate(() => new Date()).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, (table) => [
  index('session_user_id_idx').on(table.userId),
]);

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [index('auth_sessions_user_id_idx').on(table.userId)]);

export const authRefreshTokens = pgTable('auth_refresh_tokens', {
  id: uuid('id').primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => authSessions.id, { onDelete: 'cascade' }),
  digest: text('digest').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
}, (table) => [index('auth_refresh_tokens_session_id_idx').on(table.sessionId)]);

export const account = pgTable('account', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  issuer: text('issuer').notNull(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').$onUpdate(() => new Date()).notNull(),
}, (table) => [
  index('account_user_id_idx').on(table.userId),
  uniqueIndex('account_issuer_account_id_uidx').on(table.issuer, table.accountId),
]);

export const verification = pgTable('verification', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [
  index('verification_identifier_idx').on(table.identifier),
]);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

export const workspaceMembers = pgTable('workspace_members', {
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.userId] }),
  uniqueIndex('workspace_members_user_id_uidx').on(table.userId),
]);

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey(),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  parentId: uuid('parent_id'),
  sortOrder: text('sort_order').notNull().default('a0'),
  content: jsonb('content').$type<EditorDocument>().notNull(),
  contentSchemaVersion: integer('content_schema_version').notNull().default(2),
  revision: integer('revision').notNull(),
  status: text('status').notNull().default('active'),
  trashedAt: timestamp('trashed_at', { withTimezone: true }),
  trashBatchId: uuid('trash_batch_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (table) => [
  unique('documents_workspace_id_id_unique').on(table.workspaceId, table.id),
  foreignKey({
    columns: [table.workspaceId, table.parentId],
    foreignColumns: [table.workspaceId, table.id],
    name: 'documents_parent_workspace_fk',
  }).onDelete('restrict'),
  index('documents_workspace_parent_sort_idx')
    .on(table.workspaceId, table.parentId, table.sortOrder)
    .where(sql`${table.status} = 'active'`),
  index('documents_workspace_trashed_at_idx')
    .on(table.workspaceId, table.trashedAt.desc(), table.id)
    .where(sql`${table.status} = 'trashed'`),
  check('documents_lifecycle_check', sql`(
    (${table.status} = 'active' AND ${table.trashedAt} IS NULL AND ${table.trashBatchId} IS NULL)
    OR (${table.status} = 'trashed' AND ${table.trashedAt} IS NOT NULL AND ${table.trashBatchId} IS NOT NULL)
  )`),
]);

export const documentLinks = pgTable('document_links', {
  workspaceId: uuid('workspace_id').notNull(),
  sourceDocumentId: uuid('source_document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  sourceBlockId: text('source_block_id').notNull(),
  targetDocumentId: uuid('target_document_id').notNull(),
  targetBlockId: text('target_block_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  unique('document_links_unique_source_target_block')
    .on(table.sourceDocumentId, table.sourceBlockId, table.targetDocumentId, table.targetBlockId)
    .nullsNotDistinct(),
  index('document_links_workspace_target_idx').on(table.workspaceId, table.targetDocumentId),
]);

export const tags = pgTable('tags', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  normalizedName: text('normalized_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  unique('tags_workspace_id_normalized_name_unique').on(table.workspaceId, table.normalizedName),
]);

export const documentTags = pgTable('document_tags', {
  documentId: uuid('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
  tagId: uuid('tag_id').notNull().references(() => tags.id, { onDelete: 'cascade' }),
}, (table) => [
  primaryKey({ columns: [table.documentId, table.tagId] }),
  index('document_tags_tag_id_idx').on(table.tagId),
]);

export const documentSearch = pgTable('document_search', {
  documentId: uuid('document_id').primaryKey().references(() => documents.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  bodyText: text('body_text').notNull(),
  blocks: jsonb('blocks').$type<readonly SearchBlock[]>().notNull().default(sql`'[]'::jsonb`),
  searchVector: tsvector('search_vector').generatedAlwaysAs(sql`
    setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("body_text", '')), 'B')
  `),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
}, (table) => [
  index('document_search_vector_idx').using('gin', table.searchVector),
  index('document_search_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
  index('document_search_body_trgm_idx').using('gin', table.bodyText.op('gin_trgm_ops')),
]);

export const assets = pgTable('assets', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  uploadedBy: uuid('uploaded_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull().unique(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  unique('assets_workspace_id_id_unique').on(table.workspaceId, table.id),
  index('assets_workspace_created_at_idx').on(table.workspaceId, table.createdAt),
]);

export const assetUploads = pgTable('asset_uploads', {
  id: uuid('id').primaryKey(),
  workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  uploadedBy: uuid('uploaded_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  storageKey: text('storage_key').notNull().unique(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  expectedSize: integer('expected_size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pending'),
}, (table) => [
  check('asset_uploads_size_check', sql`${table.expectedSize} > 0 AND ${table.expectedSize} <= 20971520`),
  check('asset_uploads_status_check', sql`${table.status} IN ('pending', 'completed')`),
  index('asset_uploads_pending_expiry_idx').on(table.expiresAt).where(sql`${table.status} = 'pending'`),
]);

export const documentAssetReferences = pgTable('document_asset_references', {
  workspaceId: uuid('workspace_id').notNull(),
  documentId: uuid('document_id').notNull(),
  blockId: text('block_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.documentId, table.blockId, table.assetId] }),
  foreignKey({
    columns: [table.workspaceId, table.documentId],
    foreignColumns: [documents.workspaceId, documents.id],
    name: 'document_asset_references_document_workspace_fk',
  }).onDelete('cascade'),
  foreignKey({
    columns: [table.workspaceId, table.assetId],
    foreignColumns: [assets.workspaceId, assets.id],
    name: 'document_asset_references_asset_workspace_fk',
  }).onDelete('restrict'),
  index('document_asset_references_workspace_asset_idx').on(table.workspaceId, table.assetId),
]);

export const documentVersions = pgTable('document_versions', {
  id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
  workspaceId: uuid('workspace_id').notNull(),
  documentId: uuid('document_id').notNull(),
  revision: integer('revision').notNull(),
  contentSchemaVersion: integer('content_schema_version').notNull(),
  title: text('title').notNull(),
  content: jsonb('content').$type<EditorDocument>().notNull(),
  actorId: uuid('actor_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  source: text('source').notNull(),
  reason: text('reason').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, (table) => [
  foreignKey({
    columns: [table.workspaceId, table.documentId],
    foreignColumns: [documents.workspaceId, documents.id],
    name: 'document_versions_document_workspace_fk',
  }).onDelete('cascade'),
  check('document_versions_source_check', sql`${table.source} in ('web', 'api')`),
  check('document_versions_reason_check', sql`${table.reason} in ('initial', 'interval', 'checkpoint', 'before-restore', 'restore', 'before-change', 'change')`),
  index('document_versions_workspace_document_created_id_idx').on(
    table.workspaceId,
    table.documentId,
    table.createdAt.desc(),
    table.id.desc(),
  ),
]);


// Immutable successful command receipts; the result supports safe lost-response retries.
export const documentChanges = pgTable('document_changes', {
  workspaceId: uuid('workspace_id').notNull(),
  documentId: uuid('document_id').notNull(),
  actorId: uuid('actor_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  idempotencyKey: uuid('idempotency_key').notNull(),
  requestHash: text('request_hash').notNull(),
  source: text('source').notNull(),
  baseRevision: integer('base_revision').notNull(),
  resultingRevision: integer('resulting_revision').notNull(),
  response: jsonb('response').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.documentId, table.actorId, table.idempotencyKey] }),
  foreignKey({ columns: [table.workspaceId, table.documentId], foreignColumns: [documents.workspaceId, documents.id], name: 'document_changes_document_workspace_fk' }).onDelete('cascade'),
  check('document_changes_source_check', sql`${table.source} = 'api'`),
  check('document_changes_revision_check', sql`${table.baseRevision} > 0 AND ${table.resultingRevision} = ${table.baseRevision} + 1`),
]);

export const documentNavigation = pgTable('document_navigation', {
  workspaceId: uuid('workspace_id').notNull(),
  userId: uuid('user_id').notNull(),
  documentId: uuid('document_id').notNull(),
  favoritedAt: timestamp('favorited_at', { withTimezone: true }),
  visitedAt: timestamp('visited_at', { withTimezone: true }),
}, (table) => [
  primaryKey({ columns: [table.workspaceId, table.userId, table.documentId] }),
  foreignKey({ columns: [table.workspaceId, table.userId], foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId] }).onDelete('cascade'),
  foreignKey({ columns: [table.workspaceId, table.documentId], foreignColumns: [documents.workspaceId, documents.id] }).onDelete('cascade'),
  index('document_navigation_recent_idx').on(table.workspaceId, table.userId, table.visitedAt.desc()),
]);
