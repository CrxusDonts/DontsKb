import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  PostRecord,
  PreviewRecord,
  PublicationReceipt,
  ResourceBinding,
  SiteRecord,
  VersionRecord,
} from '../modules/publishing/domain/blog';
import { assets, documents, user, workspaces } from './schema';

export const blogSites = pgTable(
  'blog_sites',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .unique(),
    publicSlot: text('public_slot').notNull().default('primary').unique(),
    payload: jsonb('payload').$type<SiteRecord>().notNull(),
  },
  table => [unique('blog_sites_workspace_id_id_unique').on(table.workspaceId, table.id)],
);

export const blogPosts = pgTable(
  'blog_posts',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sourceDocumentId: uuid('source_document_id').references(() => documents.id, { onDelete: 'set null' }),
    sourceIdentity: uuid('source_identity').notNull(),
    slug: text('slug'),
    status: text('status').notNull(),
    currentVersion: integer('current_version').notNull().default(0),
    payload: jsonb('payload').$type<PostRecord>().notNull(),
  },
  table => [
    unique('blog_posts_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('blog_posts_source_unique').on(table.workspaceId, table.sourceIdentity),
    unique('blog_posts_slug_unique').on(table.slug),
    check('blog_posts_status_check', sql`${table.status} IN ('unpublished', 'published', 'withdrawn')`),
    check('blog_posts_current_version_check', sql`${table.currentVersion} >= 0`),
    index('blog_posts_workspace_idx').on(table.workspaceId),
  ],
);

export const blogPreviews = pgTable(
  'blog_publication_previews',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    postId: uuid('post_id'),
    siteId: uuid('site_id'),
    payload: jsonb('payload').$type<PreviewRecord>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  table => [
    unique('blog_previews_workspace_id_id_unique').on(table.workspaceId, table.id),
    foreignKey({
      columns: [table.workspaceId, table.postId],
      foreignColumns: [blogPosts.workspaceId, blogPosts.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.siteId],
      foreignColumns: [blogSites.workspaceId, blogSites.id],
    }).onDelete('cascade'),
    check('blog_previews_owner_check', sql`num_nonnulls(${table.postId}, ${table.siteId}) = 1`),
    index('blog_previews_expiry_idx').on(table.expiresAt),
  ],
);

export const blogVersions = pgTable(
  'blog_post_versions',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    postId: uuid('post_id'),
    siteId: uuid('site_id'),
    number: integer('number').notNull(),
    payload: jsonb('payload').$type<VersionRecord>().notNull(),
  },
  table => [
    unique('blog_versions_workspace_id_id_unique').on(table.workspaceId, table.id),
    unique('blog_versions_owner_number_unique').on(table.ownerId, table.number),
    foreignKey({
      columns: [table.workspaceId, table.postId],
      foreignColumns: [blogPosts.workspaceId, blogPosts.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.siteId],
      foreignColumns: [blogSites.workspaceId, blogSites.id],
    }).onDelete('cascade'),
    check(
      'blog_versions_owner_check',
      sql`num_nonnulls(${table.postId}, ${table.siteId}) = 1 AND ${table.ownerId} = COALESCE(${table.postId}, ${table.siteId})`,
    ),
    check('blog_versions_number_check', sql`${table.number} > 0`),
  ],
);

export const blogAssetReferences = pgTable(
  'blog_asset_references',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    previewId: uuid('preview_id'),
    versionId: uuid('version_id'),
    resourceKey: uuid('resource_key'),
    role: text('role').notNull(),
    metadata: jsonb('metadata').$type<ResourceBinding>().notNull(),
  },
  table => [
    foreignKey({
      columns: [table.workspaceId, table.assetId],
      foreignColumns: [assets.workspaceId, assets.id],
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.workspaceId, table.previewId],
      foreignColumns: [blogPreviews.workspaceId, blogPreviews.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.workspaceId, table.versionId],
      foreignColumns: [blogVersions.workspaceId, blogVersions.id],
    }).onDelete('cascade'),
    check('blog_asset_references_owner_check', sql`num_nonnulls(${table.previewId}, ${table.versionId}) = 1`),
    check(
      'blog_asset_references_role_check',
      sql`${table.role} IN ('retained', 'image', 'download', 'cover', 'avatar')`,
    ),
    check(
      'blog_asset_references_key_check',
      sql`(${table.role} = 'retained' AND ${table.resourceKey} IS NULL) OR (${table.role} <> 'retained' AND ${table.resourceKey} IS NOT NULL)`,
    ),
    index('blog_asset_references_workspace_asset_idx').on(table.workspaceId, table.assetId),
    unique('blog_asset_references_version_key_unique').on(table.versionId, table.resourceKey),
  ],
);

export const blogPostSearch = pgTable('blog_post_search', {
  postId: uuid('post_id')
    .primaryKey()
    .references(() => blogPosts.id, { onDelete: 'cascade' }),
  versionId: uuid('version_id')
    .notNull()
    .references(() => blogVersions.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  body: text('body').notNull(),
});

export const blogOperations = pgTable(
  'blog_publication_operations',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    operationId: uuid('operation_id').notNull(),
    requestHash: text('request_hash').notNull(),
    receipt: jsonb('receipt').$type<PublicationReceipt>().notNull(),
  },
  table => [primaryKey({ columns: [table.workspaceId, table.actorId, table.operationId] })],
);
