import type { EditorDocument } from '@dontskb/editor';
import { integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const documents = pgTable('documents', {
  id: uuid('id').primaryKey(),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  parentId: uuid('parent_id'),
  sortOrder: text('sort_order').notNull().default('a0'),
  content: jsonb('content').$type<EditorDocument>().notNull(),
  contentSchemaVersion: integer('content_schema_version').notNull().default(1),
  revision: integer('revision').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});
