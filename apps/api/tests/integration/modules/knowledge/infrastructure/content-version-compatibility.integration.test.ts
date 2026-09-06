import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { documentVersions, documents, user, workspaces } from '../../../../../src/db/schema';
import { DrizzleDocumentVersionRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-version-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
const client = createDatabaseClient(databaseUrl);
const writer = new DrizzleDocumentWriteAdapter(client.db);
const versions = new DrizzleDocumentVersionRepository(client.db);

afterAll(() => client.close());

describe('content schema version compatibility', () => {
  it('restores immutable version 1 content through the transaction boundary as current version 2', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actorId = randomUUID() as UserId;
    const documentId = randomUUID() as DocumentId;
    const oldVersionId = randomUUID();
    const now = new Date('2026-09-05T08:00:00.000Z');
    const currentContent = createEmptyDocument('current-block');
    const version1Content: EditorDocument = {
      type: 'doc',
      content: [{
        type: 'bulletList',
        attrs: { blockId: 'legacy-list' },
        content: [{
          type: 'listItem',
          attrs: { blockId: 'legacy-item' },
          content: [{
            type: 'paragraph',
            attrs: { blockId: 'legacy-paragraph' },
            content: [{ type: 'text', text: 'Legacy body' }],
          }],
        }],
      }],
    };
    await client.db.insert(user).values({
      id: actorId,
      name: 'Compatibility owner',
      email: `${actorId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db.insert(workspaces).values({ id: workspaceId, name: 'Compatibility', createdAt: now, updatedAt: now });
    await client.db.insert(documents).values({
      id: documentId,
      workspaceId,
      title: 'Current title',
      content: currentContent,
      contentSchemaVersion: 1,
      revision: 3,
      createdAt: now,
      updatedAt: now,
    });
    await client.db.insert(documentVersions).values({
      id: oldVersionId,
      workspaceId,
      documentId,
      revision: 1,
      contentSchemaVersion: 1,
      title: 'Legacy title',
      content: version1Content,
      actorId,
      source: 'web',
      reason: 'initial',
      summary: 'Legacy title',
      createdAt: new Date('2026-09-05T07:00:00.000Z'),
    });

    const restored = await writer.restore({
      workspaceId,
      documentId,
      versionId: oldVersionId as never,
      actorId,
      baseRevision: 3,
      now: new Date('2026-09-05T08:01:00.000Z'),
    });
    const originalHistory = await versions.findVersion(workspaceId, documentId, oldVersionId as never);
    const history = await versions.list(workspaceId, documentId, { limit: 20 });

    expect(restored).toMatchObject({
      content: version1Content,
      contentSchemaVersion: 2,
      revision: 4,
      title: 'Legacy title',
    });
    expect(originalHistory?.snapshot()).toMatchObject({
      content: version1Content,
      contentSchemaVersion: 1,
    });
    expect(history.items.map(({ reason, contentSchemaVersion }) => ({ reason, contentSchemaVersion })))
      .toEqual(expect.arrayContaining([
        { reason: 'restore', contentSchemaVersion: 2 },
        { reason: 'before-restore', contentSchemaVersion: 1 },
        { reason: 'initial', contentSchemaVersion: 1 },
      ]));
  });

  it('changes only the default to schema version 2 without rewriting existing rows', async () => {
    const result = await client.db.execute(sql<{ column_default: string }>`
      select column_default
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'documents'
        and column_name = 'content_schema_version'
    `);

    expect(result.rows[0]?.column_default).toBe('2');
    await client.db.transaction(async (transaction) => {
      await transaction.execute(sql`create temporary table migration_documents (
        id integer primary key,
        content_schema_version integer not null default 1
      ) on commit drop`);
      await transaction.execute(sql`insert into migration_documents (id) values (1)`);
      const migration = readFileSync(
        new URL('../../../../../src/db/migrations/0008_content_schema_version_default.sql', import.meta.url),
        'utf8',
      ).replace('"documents"', 'migration_documents');
      await transaction.execute(sql.raw(migration));
      await transaction.execute(sql`insert into migration_documents (id) values (2)`);
      const rows = await transaction.execute(sql<{ id: number; content_schema_version: number }>`
        select id, content_schema_version from migration_documents order by id
      `);
      expect(rows.rows).toEqual([
        { id: 1, content_schema_version: 1 },
        { id: 2, content_schema_version: 2 },
      ]);
    });
  });
});
