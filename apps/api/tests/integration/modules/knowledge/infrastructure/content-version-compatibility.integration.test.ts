import { CURRENT_CONTENT_SCHEMA_VERSION, createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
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
  it('restores immutable version 1 content through the transaction boundary as the current version', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const actorId = randomUUID() as UserId;
    const documentId = randomUUID() as DocumentId;
    const oldVersionId = randomUUID();
    const now = new Date('2026-09-05T08:00:00.000Z');
    const currentContent = createEmptyDocument('current-block');
    const version1Content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          attrs: { blockId: 'legacy-list' },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'legacy-item' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'legacy-paragraph' },
                  content: [{ type: 'text', text: 'Legacy body' }],
                },
              ],
            },
          ],
        },
      ],
    };
    await client.db.insert(user).values({
      id: actorId,
      name: 'Compatibility owner',
      email: `${actorId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db
      .insert(workspaces)
      .values({ id: workspaceId, name: 'Compatibility', createdAt: now, updatedAt: now });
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
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      revision: 4,
      title: 'Legacy title',
    });
    expect(originalHistory?.snapshot()).toMatchObject({
      content: version1Content,
      contentSchemaVersion: 1,
    });
    expect(history.items.map(({ reason, contentSchemaVersion }) => ({ reason, contentSchemaVersion }))).toEqual(
      expect.arrayContaining([
        { reason: 'restore', contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION },
        { reason: 'before-restore', contentSchemaVersion: 1 },
        { reason: 'initial', contentSchemaVersion: 1 },
      ]),
    );
  });
});
