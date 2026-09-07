import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { documentTags, documents, tags, workspaces } from '../../../../../src/db/schema';
import { DrizzleWorkspaceExportReader } from '../../../../../src/modules/exports/infrastructure/drizzle-workspace-export-reader';
import { ExportTooLargeError } from '../../../../../src/modules/exports/application/workspace-export-service';

const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl === undefined) throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
const client = createDatabaseClient(databaseUrl);
const reader = new DrizzleWorkspaceExportReader(client.db);

afterAll(() => client.close());

describe('DrizzleWorkspaceExportReader', () => {
  it('reads current documents and tags from only the requested workspace', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const parentId = randomUUID() as DocumentId;
    const childId = randomUUID() as DocumentId;
    const foreignId = randomUUID() as DocumentId;
    const tagId = randomUUID();
    const foreignTagId = randomUUID();
    const now = new Date('2026-09-07T00:00:00.000Z');
    await client.db.insert(workspaces).values([
      { id: workspaceId, name: 'Export', createdAt: now, updatedAt: now },
      { id: otherWorkspaceId, name: 'Private', createdAt: now, updatedAt: now },
    ]);
    await client.db.insert(documents).values([
      { id: parentId, workspaceId, title: 'Parent', sortOrder: 'a0', content: createEmptyDocument('parent'), revision: 2, status: 'active', createdAt: now, updatedAt: now },
      { id: childId, workspaceId, parentId, title: 'Child', sortOrder: 'a1', content: createEmptyDocument('child'), revision: 3, status: 'trashed', trashedAt: now, trashBatchId: randomUUID(), createdAt: now, updatedAt: now },
      { id: foreignId, workspaceId: otherWorkspaceId, title: 'Foreign', content: createEmptyDocument('foreign'), revision: 1, status: 'active', createdAt: now, updatedAt: now },
    ]);
    await client.db.insert(tags).values({ id: tagId, workspaceId, name: '中文标签', normalizedName: '中文标签', createdAt: now });
    await client.db.insert(tags).values({ id: foreignTagId, workspaceId: otherWorkspaceId, name: 'foreign-secret', normalizedName: 'foreign-secret', createdAt: now });
    await client.db.insert(documentTags).values([
      { documentId: childId, tagId },
      { documentId: childId, tagId: foreignTagId },
    ]);

    await expect(reader.readSnapshot(workspaceId)).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: parentId, parentId: null, status: 'active', revision: 2, sortOrder: 'a0', tags: [] }),
      expect.objectContaining({ id: childId, parentId, status: 'trashed', revision: 3, sortOrder: 'a1', tags: ['中文标签'] }),
    ]));
    await expect(reader.readSnapshot(randomUUID() as WorkspaceId)).resolves.toEqual([]);
    expect((await reader.readSnapshot(workspaceId)).some(document => document.id === foreignId)).toBe(false);
  });

  it('bounds the serialized JSON payload before hydrating highly compressible document rows', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const documentId = randomUUID() as DocumentId;
    const now = new Date('2026-09-07T00:00:00.000Z');
    await client.db.insert(workspaces).values({ id: workspaceId, name: 'Bounded export', createdAt: now, updatedAt: now });
    await client.db.insert(documents).values({
      id: documentId,
      workspaceId,
      title: 'Compressible',
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph', attrs: { blockId: 'large-paragraph' }, content: [{ type: 'text', text: 'x'.repeat(32 * 1024) }],
        }],
      },
      revision: 1,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    await expect(new DrizzleWorkspaceExportReader(client.db, 16 * 1024).readSnapshot(workspaceId))
      .rejects.toBeInstanceOf(ExportTooLargeError);
  });
});
