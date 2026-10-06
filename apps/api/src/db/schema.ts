import type { EditorDocument, SearchBlock } from '@dontskb/editor';

export * from './blog-schema';

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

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
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const userPreferences = pgTable(
  'user_preferences',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    theme: text('theme', { enum: ['system', 'light', 'dark'] })
      .default('system')
      .notNull(),
    readingFont: text('reading_font', { enum: ['sans', 'serif'] })
      .default('sans')
      .notNull(),
    readingWidth: text('reading_width', { enum: ['standard', 'wide'] })
      .default('standard')
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  table => [
    check('user_preferences_theme_check', sql`${table.theme} IN ('system', 'light', 'dark')`),
    check('user_preferences_font_check', sql`${table.readingFont} IN ('sans', 'serif')`),
    check('user_preferences_width_check', sql`${table.readingWidth} IN ('standard', 'wide')`),
  ],
);

export const session = pgTable(
  'session',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  table => [index('session_user_id_idx').on(table.userId)],
);

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    clientKind: text('client_kind', { enum: ['web', 'cli'] })
      .default('web')
      .notNull(),
    clientName: text('client_name'),
  },
  table => [index('auth_sessions_user_id_idx').on(table.userId)],
);

export const authRefreshTokens = pgTable(
  'auth_refresh_tokens',
  {
    id: uuid('id').primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => authSessions.id, { onDelete: 'cascade' }),
    digest: text('digest').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  table => [index('auth_refresh_tokens_session_id_idx').on(table.sessionId)],
);

export const authDeviceAuthorizations = pgTable(
  'auth_device_authorizations',
  {
    id: uuid('id').primaryKey(),
    deviceCodeDigest: text('device_code_digest').notNull().unique(),
    userCodeDigest: text('user_code_digest').notNull().unique(),
    displayName: text('display_name').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'denied', 'consumed'] })
      .default('pending')
      .notNull(),
    userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
    workspaceId: uuid('workspace_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    lastPolledAt: timestamp('last_polled_at', { withTimezone: true }),
    pollIntervalMs: integer('poll_interval_ms').default(5000).notNull(),
  },
  table => [index('auth_device_authorizations_expires_at_idx').on(table.expiresAt)],
);

export const account = pgTable(
  'account',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    issuer: text('issuer').notNull(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => new Date())
      .notNull(),
  },
  table => [
    index('account_user_id_idx').on(table.userId),
    uniqueIndex('account_issuer_account_id_uidx').on(table.issuer, table.accountId),
  ],
);

export const verification = pgTable(
  'verification',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  table => [index('verification_identifier_idx').on(table.identifier)],
);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    uniqueIndex('workspace_members_user_id_uidx').on(table.userId),
  ],
);

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    assetReferencesProjected: boolean('asset_references_projected').notNull().default(false),
    title: text('title').notNull(),
    parentId: uuid('parent_id'),
    sortOrder: text('sort_order').notNull().default('a0'),
    manualSortOrder: boolean('manual_sort_order').notNull().default(false),
    content: jsonb('content').$type<EditorDocument>().notNull(),
    // No default: the current version lives only in packages/editor, and a silent
    // fallback would label v7 content as whatever number was last hardcoded here.
    contentSchemaVersion: integer('content_schema_version').notNull(),
    revision: integer('revision').notNull(),
    status: text('status').notNull().default('active'),
    trashedAt: timestamp('trashed_at', { withTimezone: true }),
    trashBatchId: uuid('trash_batch_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    index('documents_unprojected_assets_idx')
      .on(table.workspaceId)
      .where(sql`${table.assetReferencesProjected} = false`),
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
    check(
      'documents_lifecycle_check',
      sql`(
    (${table.status} = 'active' AND ${table.trashedAt} IS NULL AND ${table.trashBatchId} IS NULL)
    OR (${table.status} = 'trashed' AND ${table.trashedAt} IS NOT NULL AND ${table.trashBatchId} IS NOT NULL)
  )`,
    ),
  ],
);

export const documentLinks = pgTable(
  'document_links',
  {
    workspaceId: uuid('workspace_id').notNull(),
    sourceDocumentId: uuid('source_document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    sourceBlockId: text('source_block_id').notNull(),
    targetDocumentId: uuid('target_document_id').notNull(),
    targetBlockId: text('target_block_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('document_links_unique_source_target_block')
      .on(table.sourceDocumentId, table.sourceBlockId, table.targetDocumentId, table.targetBlockId)
      .nullsNotDistinct(),
    index('document_links_workspace_target_idx').on(table.workspaceId, table.targetDocumentId),
  ],
);

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [unique('tags_workspace_id_normalized_name_unique').on(table.workspaceId, table.normalizedName)],
);

export const documentTags = pgTable(
  'document_tags',
  {
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  table => [
    primaryKey({ columns: [table.documentId, table.tagId] }),
    index('document_tags_tag_id_idx').on(table.tagId),
  ],
);

export const documentSearch = pgTable(
  'document_search',
  {
    documentId: uuid('document_id')
      .primaryKey()
      .references(() => documents.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').notNull(),
    title: text('title').notNull(),
    bodyText: text('body_text').notNull(),
    blocks: jsonb('blocks').$type<readonly SearchBlock[]>().notNull().default(sql`'[]'::jsonb`),
    searchVector: tsvector('search_vector').generatedAlwaysAs(sql`
    setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("body_text", '')), 'B')
  `),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    index('document_search_vector_idx').using('gin', table.searchVector),
    index('document_search_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
    index('document_search_body_trgm_idx').using('gin', table.bodyText.op('gin_trgm_ops')),
  ],
);

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('assets_workspace_id_id_unique').on(table.workspaceId, table.id),
    index('assets_workspace_created_at_idx').on(table.workspaceId, table.createdAt),
  ],
);

export const captures = pgTable(
  'captures',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    clientOperationId: uuid('client_operation_id').notNull(),
    requestHash: text('request_hash').notNull(),
    createResponse: jsonb('create_response')
      .$type<{
        captureId: string;
        revision: number;
        previewStatus: 'pending' | 'ready' | 'unavailable';
        duplicateUrl: boolean;
        webPath: string;
      }>()
      .notNull(),
    kind: text('kind').notNull(),
    source: text('source').notNull(),
    rawText: text('raw_text').notNull(),
    sourceUrl: text('source_url'),
    sourceHostname: text('source_hostname'),
    userTitle: text('user_title'),
    note: text('note'),
    previewTitle: text('preview_title'),
    previewDescription: text('preview_description'),
    previewSiteName: text('preview_site_name'),
    previewImageAssetId: uuid('preview_image_asset_id'),
    previewStatus: text('preview_status').notNull(),
    previewSourceRevision: integer('preview_source_revision'),
    organizationState: text('organization_state')
      .$type<'pending' | 'organized' | 'archived'>()
      .notNull()
      .default('pending'),
    archivedFrom: text('archived_from').$type<'pending' | 'organized'>(),
    revision: integer('revision').notNull(),
    trashedAt: timestamp('trashed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('captures_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('captures_workspace_actor_client_operation_id_unique').on(
      table.workspaceId,
      table.actorId,
      table.clientOperationId,
    ),
    foreignKey({
      columns: [table.workspaceId, table.previewImageAssetId],
      foreignColumns: [assets.workspaceId, assets.id],
      name: 'captures_preview_image_asset_workspace_fk',
    }).onDelete('set null'),
    check('captures_kind_check', sql`${table.kind} IN ('note', 'link', 'quote', 'image')`),
    check('captures_source_check', sql`${table.source} IN ('web', 'cli', 'extension')`),
    check('captures_preview_status_check', sql`${table.previewStatus} IN ('pending', 'ready', 'unavailable')`),
    check('captures_organization_state_check', sql`${table.organizationState} IN ('pending', 'organized', 'archived')`),
    check(
      'captures_archived_from_check',
      sql`(${table.organizationState} = 'archived' AND ${table.archivedFrom} IS NOT NULL AND ${table.archivedFrom} IN ('pending', 'organized')) OR (${table.organizationState} <> 'archived' AND ${table.archivedFrom} IS NULL)`,
    ),
    index('captures_organization_listing_idx').on(
      table.workspaceId,
      table.actorId,
      table.organizationState,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    check('captures_revision_check', sql`${table.revision} > 0`),
    index('captures_workspace_actor_trashed_created_id_idx').on(
      table.workspaceId,
      table.actorId,
      table.trashedAt,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('captures_missing_source_hostname_idx')
      .on(table.workspaceId, table.id)
      .where(sql`${table.sourceUrl} IS NOT NULL AND ${table.sourceHostname} IS NULL`),
    index('captures_workspace_source_url_hash_idx')
      .using('btree', table.workspaceId, sql`md5(${table.sourceUrl})`)
      .where(sql`${table.sourceUrl} IS NOT NULL`),
  ],
);

export const captureAssetReferences = pgTable(
  'capture_asset_references',
  {
    captureId: uuid('capture_id').notNull(),
    workspaceId: uuid('workspace_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.captureId, table.assetId, table.role] }),
    foreignKey({
      columns: [table.workspaceId, table.captureId],
      foreignColumns: [captures.workspaceId, captures.id],
      name: 'capture_asset_references_capture_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.assetId],
      foreignColumns: [assets.workspaceId, assets.id],
      name: 'capture_asset_references_asset_workspace_fk',
    }).onDelete('restrict'),
    check('capture_asset_references_role_check', sql`${table.role} IN ('content', 'preview')`),
    index('capture_asset_references_workspace_asset_idx').on(table.workspaceId, table.assetId),
  ],
);

export const captureDocumentLinks = pgTable(
  'capture_document_links',
  {
    captureId: uuid('capture_id').notNull(),
    workspaceId: uuid('workspace_id').notNull(),
    documentId: uuid('document_id').notNull(),
    generated: boolean('generated').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.captureId, table.documentId] }),
    foreignKey({
      columns: [table.workspaceId, table.captureId],
      foreignColumns: [captures.workspaceId, captures.id],
      name: 'capture_document_links_capture_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.documentId],
      foreignColumns: [documents.workspaceId, documents.id],
      name: 'capture_document_links_document_workspace_fk',
    }).onDelete('restrict'),
    index('capture_document_links_workspace_document_idx').on(table.workspaceId, table.documentId),
  ],
);

export const capturePreviewJobs = pgTable(
  'capture_preview_jobs',
  {
    captureId: uuid('capture_id').notNull(),
    workspaceId: uuid('workspace_id').notNull(),
    sourceRevision: integer('source_revision').notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at', { withTimezone: true }).notNull(),
    leaseOwner: uuid('lease_owner'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    lastErrorCode: text('last_error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.captureId, table.sourceRevision] }),
    foreignKey({
      columns: [table.workspaceId, table.captureId],
      foreignColumns: [captures.workspaceId, captures.id],
      name: 'capture_preview_jobs_capture_workspace_fk',
    }).onDelete('cascade'),
    check(
      'capture_preview_jobs_status_check',
      sql`${table.status} IN ('pending', 'processing', 'completed', 'failed')`,
    ),
    check('capture_preview_jobs_attempts_check', sql`${table.attempts} >= 0`),
    index('capture_preview_jobs_status_available_at_idx').on(table.status, table.availableAt),
  ],
);

export const assetUploads = pgTable(
  'asset_uploads',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    storageKey: text('storage_key').notNull().unique(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    expectedSize: integer('expected_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('pending'),
  },
  table => [
    check('asset_uploads_size_check', sql`${table.expectedSize} > 0 AND ${table.expectedSize} <= 20971520`),
    check('asset_uploads_status_check', sql`${table.status} IN ('pending', 'completed')`),
    index('asset_uploads_pending_expiry_idx').on(table.expiresAt).where(sql`${table.status} = 'pending'`),
  ],
);

export const documentAssetReferences = pgTable(
  'document_asset_references',
  {
    workspaceId: uuid('workspace_id').notNull(),
    documentId: uuid('document_id').notNull(),
    blockId: text('block_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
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
  ],
);

export const documentVersions = pgTable(
  'document_versions',
  {
    id: uuid('id').default(sql`pg_catalog.gen_random_uuid()`).primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    assetReferencesProjected: boolean('asset_references_projected').notNull().default(false),
    documentId: uuid('document_id').notNull(),
    revision: integer('revision').notNull(),
    contentSchemaVersion: integer('content_schema_version').notNull(),
    title: text('title').notNull(),
    content: jsonb('content').$type<EditorDocument>().notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    source: text('source').notNull(),
    reason: text('reason').notNull(),
    summary: text('summary').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('document_versions_workspace_id_id_unique').on(table.workspaceId, table.id),
    index('document_versions_unprojected_assets_idx')
      .on(table.workspaceId)
      .where(sql`${table.assetReferencesProjected} = false`),
    foreignKey({
      columns: [table.workspaceId, table.documentId],
      foreignColumns: [documents.workspaceId, documents.id],
      name: 'document_versions_document_workspace_fk',
    }).onDelete('cascade'),
    check('document_versions_source_check', sql`${table.source} in ('web', 'api')`),
    check(
      'document_versions_reason_check',
      sql`${table.reason} in ('initial', 'interval', 'checkpoint', 'before-restore', 'restore', 'before-change', 'change')`,
    ),
    index('document_versions_workspace_document_created_id_idx').on(
      table.workspaceId,
      table.documentId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
  ],
);

// Immutable successful command receipts; the result supports safe lost-response retries.
export const documentChanges = pgTable(
  'document_changes',
  {
    workspaceId: uuid('workspace_id').notNull(),
    assetReferencesProjected: boolean('asset_references_projected').notNull().default(false),
    documentId: uuid('document_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    idempotencyKey: uuid('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    source: text('source').notNull(),
    baseRevision: integer('base_revision').notNull(),
    resultingRevision: integer('resulting_revision').notNull(),
    response: jsonb('response').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    index('document_changes_unprojected_assets_idx')
      .on(table.workspaceId)
      .where(sql`${table.assetReferencesProjected} = false`),
    primaryKey({ columns: [table.workspaceId, table.documentId, table.actorId, table.idempotencyKey] }),
    foreignKey({
      columns: [table.workspaceId, table.documentId],
      foreignColumns: [documents.workspaceId, documents.id],
      name: 'document_changes_document_workspace_fk',
    }).onDelete('cascade'),
    check('document_changes_source_check', sql`${table.source} = 'api'`),
    check(
      'document_changes_revision_check',
      sql`${table.baseRevision} > 0 AND ${table.resultingRevision} = ${table.baseRevision} + 1`,
    ),
  ],
);

/** Only operation identity and request hash are stored; source content remains in documents/history. */
export const documentCreationOperations = pgTable(
  'document_creation_operations',
  {
    workspaceId: uuid('workspace_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    operationId: uuid('operation_id').notNull(),
    documentId: uuid('document_id').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.workspaceId, table.actorId, table.operationId] }),
    foreignKey({
      columns: [table.workspaceId, table.documentId],
      foreignColumns: [documents.workspaceId, documents.id],
      name: 'document_creation_operations_document_workspace_fk',
    }).onDelete('cascade'),
  ],
);

export const documentVersionAssetReferences = pgTable(
  'document_version_asset_references',
  {
    workspaceId: uuid('workspace_id').notNull(),
    versionId: uuid('version_id').notNull(),
    assetId: uuid('asset_id').notNull(),
  },
  table => [
    primaryKey({ columns: [table.versionId, table.assetId] }),
    foreignKey({
      columns: [table.workspaceId, table.versionId],
      foreignColumns: [documentVersions.workspaceId, documentVersions.id],
      name: 'version_asset_refs_version_workspace_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.assetId],
      foreignColumns: [assets.workspaceId, assets.id],
      name: 'version_asset_refs_asset_workspace_fk',
    }).onDelete('restrict'),
    index('version_asset_refs_workspace_asset_idx').on(table.workspaceId, table.assetId),
  ],
);

export const documentChangeAssetReferences = pgTable(
  'document_change_asset_references',
  {
    workspaceId: uuid('workspace_id').notNull(),
    documentId: uuid('document_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    assetId: uuid('asset_id').notNull(),
  },
  table => [
    primaryKey({ columns: [table.workspaceId, table.documentId, table.actorId, table.idempotencyKey, table.assetId] }),
    foreignKey({
      columns: [table.workspaceId, table.documentId, table.actorId, table.idempotencyKey],
      foreignColumns: [
        documentChanges.workspaceId,
        documentChanges.documentId,
        documentChanges.actorId,
        documentChanges.idempotencyKey,
      ],
      name: 'change_asset_refs_receipt_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.assetId],
      foreignColumns: [assets.workspaceId, assets.id],
      name: 'change_asset_refs_asset_workspace_fk',
    }).onDelete('restrict'),
    index('change_asset_refs_workspace_asset_idx').on(table.workspaceId, table.assetId),
  ],
);

export const documentNavigation = pgTable(
  'document_navigation',
  {
    workspaceId: uuid('workspace_id').notNull(),
    userId: uuid('user_id').notNull(),
    documentId: uuid('document_id').notNull(),
    favoritedAt: timestamp('favorited_at', { withTimezone: true }),
    visitedAt: timestamp('visited_at', { withTimezone: true }),
  },
  table => [
    primaryKey({ columns: [table.workspaceId, table.userId, table.documentId] }),
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.documentId],
      foreignColumns: [documents.workspaceId, documents.id],
    }).onDelete('cascade'),
    index('document_navigation_recent_idx').on(table.workspaceId, table.userId, table.visitedAt.desc()),
  ],
);

export const workspaceSettings = pgTable('workspace_settings', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

// Relational conversation state; JSONB is limited to individual variable payloads.
export const agentConversations = pgTable(
  'agent_conversations',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    archived: boolean('archived').notNull().default(false),
    sequence: integer('sequence').notNull().default(0),
    messageSequence: integer('message_sequence').notNull().default(0),
    runSequence: integer('run_sequence').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    index('agent_conversations_owner_updated_idx').on(
      table.workspaceId,
      table.userId,
      table.updatedAt.desc(),
      table.id,
    ),
    unique('agent_conversations_workspace_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [workspaceMembers.workspaceId, workspaceMembers.userId],
    }).onDelete('cascade'),
  ],
);
export const agentRuns = pgTable(
  'agent_runs',
  {
    id: uuid('id').primaryKey(),
    taskId: uuid('task_id').notNull(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentConversations.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    clientOperationId: uuid('client_operation_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    status: text('status').$type<import('../modules/agent/domain/agent-state').RunStatus>().notNull(),
    modelId: text('model_id').notNull(),
    modelBinding: jsonb('model_binding').$type<import('../modules/agent/domain/agent-state').AgentModelBinding>(),
    networkEnabled: boolean('network_enabled').notNull(),
    traceId: text('trace_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    errorCode: text('error_code'),
    leaseOwner: text('lease_owner').notNull(),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }).notNull(),
    fencingToken: integer('fencing_token').notNull(),
    resumedFrom: uuid('resumed_from'),
    usage: jsonb('usage').$type<NonNullable<import('../modules/agent/domain/agent-state').AgentRun['usage']>>(),
    modelRequests: integer('model_requests').notNull(),
    toolCalls: integer('tool_calls').notNull(),
  },
  table => [
    unique('agent_runs_conversation_id_unique').on(table.conversationId, table.id),
    unique('agent_runs_operation_unique').on(table.conversationId, table.clientOperationId),
    unique('agent_runs_sequence_unique').on(table.conversationId, table.sequence),
    foreignKey({
      columns: [table.conversationId, table.resumedFrom],
      foreignColumns: [table.conversationId, table.id],
      name: 'agent_runs_resumed_from_fk',
    }).onDelete('cascade'),
    index('agent_runs_status_lease_idx').on(table.status, table.leaseExpiresAt),
  ],
);
export const agentMessages = pgTable(
  'agent_messages',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentConversations.id, { onDelete: 'cascade' }),
    runId: uuid('run_id').notNull(),
    sequence: integer('sequence').notNull(),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('agent_messages_conversation_id_unique').on(table.conversationId, table.id),
    unique('agent_messages_sequence_unique').on(table.conversationId, table.sequence),
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
    index('agent_messages_run_idx').on(table.conversationId, table.runId),
  ],
);
export const agentMessageContexts = pgTable(
  'agent_message_contexts',
  {
    conversationId: uuid('conversation_id').notNull(),
    messageId: uuid('message_id').notNull(),
    sequence: integer('sequence').notNull(),
    payload: jsonb('payload').$type<import('../modules/agent/domain/agent-state').AgentContext>().notNull(),
  },
  table => [
    primaryKey({ columns: [table.messageId, table.sequence] }),
    foreignKey({
      columns: [table.conversationId, table.messageId],
      foreignColumns: [agentMessages.conversationId, agentMessages.id],
    }).onDelete('cascade'),
    index('agent_message_contexts_conversation_idx').on(table.conversationId),
  ],
);
export const agentTasks = pgTable(
  'agent_tasks',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id').notNull(),
    runId: uuid('run_id').notNull(),
    requestMessageId: uuid('request_message_id').notNull(),
    goal: text('goal').notNull(),
    goalRevision: integer('goal_revision').notNull(),
    delivery: text('delivery').$type<import('../modules/agent/domain/agent-state').AgentTask['delivery']>().notNull(),
    structured: boolean('structured').notNull(),
    criteria: jsonb('criteria').$type<string[]>().notNull(),
    progress: jsonb('progress').$type<import('../modules/agent/domain/agent-state').AgentTask['progress']>().notNull(),
    status: text('status').$type<import('../modules/agent/domain/agent-state').AgentTaskStatus>().notNull(),
    result: jsonb('result').$type<NonNullable<import('../modules/agent/domain/agent-state').AgentTask['result']>>(),
    check: jsonb('check').$type<NonNullable<import('../modules/agent/domain/agent-state').AgentTask['check']>>(),
    modelRequests: integer('model_requests').notNull(),
    toolCalls: integer('tool_calls').notNull(),
    repairCount: integer('repair_count').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('agent_tasks_conversation_run_unique').on(table.conversationId, table.runId),
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.conversationId, table.requestMessageId],
      foreignColumns: [agentMessages.conversationId, agentMessages.id],
    }).onDelete('cascade'),
    index('agent_tasks_status_idx').on(table.conversationId, table.status),
  ],
);
export const agentTaskArtifacts = pgTable(
  'agent_task_artifacts',
  {
    id: uuid('id').notNull(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => agentTasks.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    kind: text('kind').$type<import('../modules/agent/domain/agent-state').AgentTaskArtifact['kind']>().notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    source:
      jsonb('source').$type<NonNullable<import('../modules/agent/domain/agent-state').AgentTaskArtifact['source']>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.taskId, table.id, table.revision] }),
    index('agent_task_artifacts_task_idx').on(table.taskId, table.createdAt),
  ],
);
export const agentRunSteps = pgTable(
  'agent_run_steps',
  {
    conversationId: uuid('conversation_id').notNull(),
    runId: uuid('run_id').notNull(),
    spanId: text('span_id').notNull(),
    sequence: integer('sequence').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  },
  table => [
    primaryKey({ columns: [table.runId, table.spanId] }),
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
    index('agent_run_steps_order_idx').on(table.conversationId, table.runId, table.sequence),
  ],
);
export const agentProposals = pgTable(
  'agent_proposals',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id').notNull(),
    runId: uuid('run_id').notNull(),
    sequence: integer('sequence').notNull(),
    action: text('action').$type<NonNullable<import('../modules/agent/domain/agent-state').AgentProposal['action']>>(),
    documentId: uuid('document_id').notNull(),
    baseRevision: integer('base_revision').notNull(),
    digest: text('digest').notNull(),
    summary: text('summary').notNull(),
    request: jsonb('request').$type<unknown>().notNull(),
    preview: jsonb('preview').$type<unknown>().notNull(),
    status: text('status').$type<import('../modules/agent/domain/agent-state').AgentProposal['status']>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    receipt: jsonb('receipt').$type<unknown>(),
    decisionOperationId: uuid('decision_operation_id'),
    decisionHash: text('decision_hash'),
  },
  table => [
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
    index('agent_proposals_conversation_idx').on(table.conversationId, table.sequence),
    index('agent_proposals_run_idx').on(table.conversationId, table.runId),
  ],
);
export const agentCheckpointEntries = pgTable(
  'agent_checkpoint_entries',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentConversations.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    depth: integer('depth').notNull(),
    messageHash: text('message_hash').notNull(),
    message: jsonb('message').$type<unknown>().notNull(),
  },
  table => [
    unique('agent_checkpoint_entries_conversation_id_unique').on(table.conversationId, table.id),
    foreignKey({
      columns: [table.conversationId, table.parentId],
      foreignColumns: [table.conversationId, table.id],
      name: 'agent_checkpoint_entries_parent_fk',
    }).onDelete('cascade'),
    index('agent_checkpoint_entries_parent_idx').on(table.conversationId, table.parentId),
  ],
);
export const agentCheckpoints = pgTable(
  'agent_checkpoints',
  {
    conversationId: uuid('conversation_id').notNull(),
    runId: uuid('run_id').primaryKey(),
    leafId: uuid('leaf_id'),
  },
  table => [
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.conversationId, table.leafId],
      foreignColumns: [agentCheckpointEntries.conversationId, agentCheckpointEntries.id],
    }).onDelete('cascade'),
    index('agent_checkpoints_conversation_idx').on(table.conversationId),
  ],
);
export const agentEvents = pgTable(
  'agent_events',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentConversations.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    runId: uuid('run_id'),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.sequence] }),
    index('agent_events_created_idx').on(table.createdAt),
    foreignKey({
      columns: [table.conversationId, table.runId],
      foreignColumns: [agentRuns.conversationId, agentRuns.id],
    }).onDelete('cascade'),
  ],
);

export const agentAssetReferences = pgTable(
  'agent_asset_references',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentConversations.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id').notNull(),
    assetId: uuid('asset_id').notNull(),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.assetId] }),
    foreignKey({
      columns: [table.workspaceId, table.assetId],
      foreignColumns: [assets.workspaceId, assets.id],
      name: 'agent_asset_references_asset_workspace_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.workspaceId, table.conversationId],
      foreignColumns: [agentConversations.workspaceId, agentConversations.id],
    }).onDelete('cascade'),
    index('agent_asset_references_workspace_asset_idx').on(table.workspaceId, table.assetId),
  ],
);

// Retained independently of conversation deletion for lost-response verification.
export const agentOperations = pgTable(
  'agent_operations',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    operationKey: uuid('operation_key').notNull(),
    requestHash: text('request_hash').notNull(),
    response: jsonb('response').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [primaryKey({ columns: [table.workspaceId, table.actorId, table.operationKey] })],
);

// Pi owns the meaning of committed writes. DontsKb stores each atomic Session
// commit verbatim so a released Pi version can rebuild its own indexed state.
export const agentPiSessions = pgTable('agent_pi_sessions', {
  conversationId: uuid('conversation_id')
    .primaryKey()
    .references(() => agentConversations.id, { onDelete: 'cascade' }),
  piVersion: text('pi_version').notNull(),
  storageVersion: integer('storage_version').notNull(),
  nextSeq: integer('next_seq').notNull().default(1),
  stats: jsonb('stats').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

export const agentPiEntries = pgTable(
  'agent_pi_entries',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentPiSessions.conversationId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    parentId: text('parent_id'),
    seq: integer('seq').notNull(),
    timestamp: bigint('timestamp', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    customType: text('custom_type'),
    payload: jsonb('payload').notNull(),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.id] }),
    unique('agent_pi_entries_sequence_unique').on(table.conversationId, table.seq),
    index('agent_pi_entries_parent_idx').on(table.conversationId, table.parentId),
    index('agent_pi_entries_type_sequence_idx').on(table.conversationId, table.type, table.customType, table.seq),
  ],
);

export const agentPiValues = pgTable(
  'agent_pi_values',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentPiSessions.conversationId, { onDelete: 'cascade' }),
    namespace: text('namespace').notNull(),
    key: text('key').notNull(),
    seq: integer('seq').notNull(),
    value: jsonb('value'),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.namespace, table.key] }),
    index('agent_pi_values_prefix_idx').on(table.conversationId, table.namespace, table.key),
  ],
);

export const agentPiListElements = pgTable(
  'agent_pi_list_elements',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentPiSessions.conversationId, { onDelete: 'cascade' }),
    namespace: text('namespace').notNull(),
    key: text('key').notNull(),
    seq: integer('seq').notNull(),
    value: jsonb('value'),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.namespace, table.key, table.seq] }),
    index('agent_pi_list_elements_read_idx').on(table.conversationId, table.namespace, table.key, table.seq),
  ],
);

export const agentPiUsage = pgTable(
  'agent_pi_usage',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => agentPiSessions.conversationId, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    seq: integer('seq').notNull(),
    usage: jsonb('usage').notNull(),
    entryId: text('entry_id'),
    adjustment: boolean('adjustment').notNull(),
    details: jsonb('details'),
  },
  table => [
    primaryKey({ columns: [table.conversationId, table.id] }),
    unique('agent_pi_usage_sequence_unique').on(table.conversationId, table.seq),
  ],
);

// A reviewed payload and its original commit receipt survive later capture/page edits.
export const captureDocumentPreviews = pgTable(
  'capture_document_previews',
  {
    clientOperationId: uuid('client_operation_id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    captureId: uuid('capture_id').notNull(),
    digest: text('digest').notNull(),
    payload: jsonb('payload').notNull(),
    assetIds: jsonb('asset_ids').$type<string[]>().notNull(),
    requestHash: text('request_hash'),
    receipt: jsonb('receipt'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [
    foreignKey({
      columns: [table.workspaceId, table.captureId],
      foreignColumns: [captures.workspaceId, captures.id],
      name: 'capture_document_previews_capture_workspace_fk',
    }).onDelete('cascade'),
    index('capture_document_previews_capture_idx').on(table.workspaceId, table.captureId),
    index('capture_document_previews_unsubmitted_expiry_idx')
      .on(table.workspaceId, table.actorId, table.createdAt, table.clientOperationId)
      .where(sql`${table.receipt} IS NULL`),
  ],
);

// Frozen reviewed batches and immutable receipts make unknown outcomes recoverable.
export const captureWorkflowOperations = pgTable(
  'capture_workflow_operations',
  {
    clientOperationId: uuid('client_operation_id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    digest: text('digest').notNull(),
    payload: jsonb('payload').notNull(),
    receipt: jsonb('receipt'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  table => [index('capture_workflow_operations_owner_idx').on(table.workspaceId, table.actorId, table.createdAt)],
);
