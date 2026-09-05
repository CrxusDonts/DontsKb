import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../db/client';
import { documentLinks } from '../../../db/schema';
import { Document, RevisionConflictError } from '../domain/document';
import { DrizzleDocumentLinkRepository } from './drizzle-document-link-repository';
import { DrizzleDocumentRepository } from './drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from './drizzle-document-write-adapter';

const databaseUrl = process.env.DATABASE_URL;

if (databaseUrl === undefined) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

const client = createDatabaseClient(databaseUrl);
const documents = new DrizzleDocumentRepository(client.db);
const links = new DrizzleDocumentLinkRepository(client.db);
const writer = new DrizzleDocumentWriteAdapter(client.db);

afterAll(async () => {
  await client.close();
});

describe('DrizzleDocumentWriteAdapter', () => {
  it('rolls back both the document CAS and link replacement when a stale save loses the race', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const linkA = randomUUID() as DocumentId;
    const linkB = randomUUID() as DocumentId;
    const linkC = randomUUID() as DocumentId;
    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: createEmptyDocument('original-block'),
      now: new Date('2026-09-05T00:00:00.000Z'),
    });

    await writer.persist({
      document: created,
      expectedRevision: null,
      links: [{ sourceBlockId: 'source-a', targetDocumentId: linkA, targetBlockId: null }],
      searchBlocks: [],
    });

    const updated = Document.hydrate(created.snapshot());
    updated.update({
      title: 'Updated title',
      content: createEmptyDocument('updated-block'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00.000Z'),
    });
    await writer.persist({
      document: updated,
      expectedRevision: 1,
      links: [{ sourceBlockId: 'source-b', targetDocumentId: linkB, targetBlockId: 'target-b' }],
      searchBlocks: [],
    });

    const stale = Document.hydrate(created.snapshot());
    stale.update({
      title: 'Stale title',
      content: createEmptyDocument('stale-block'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:02:00.000Z'),
    });
    await expect(writer.persist({
      document: stale,
      expectedRevision: 1,
      links: [{ sourceBlockId: 'source-c', targetDocumentId: linkC, targetBlockId: null }],
      searchBlocks: [],
    })).rejects.toMatchObject({
      constructor: RevisionConflictError,
      expectedRevision: 1,
      actualRevision: 2,
    });

    expect((await documents.findById(workspaceId, id))?.snapshot()).toMatchObject({
      title: 'Updated title',
      content: createEmptyDocument('updated-block'),
      revision: 2,
    });
    await expect(links.listBacklinks(workspaceId, linkA)).resolves.toEqual([]);
    await expect(links.listBacklinks(workspaceId, linkB)).resolves.toEqual([{
      sourceDocumentId: id,
      sourceTitle: 'Updated title',
      sourceBlockId: 'source-b',
      targetBlockId: 'target-b',
    }]);
    await expect(links.listBacklinks(workspaceId, linkC)).resolves.toEqual([]);
  });

  it('returns active same-workspace sources in updatedAt descending and id ascending order', async () => {
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const targetDocumentId = randomUUID() as DocumentId;
    const randomLow = randomUUID();
    const randomHigh = randomUUID();
    const newestLowId = `0${randomLow.slice(1)}` as DocumentId;
    const newestHighId = `f${randomHigh.slice(1)}` as DocumentId;
    const olderId = randomUUID() as DocumentId;
    const trashedId = randomUUID() as DocumentId;
    const otherWorkspaceSourceId = randomUUID() as DocumentId;
    const newestAt = new Date('2026-09-05T01:01:00.000Z');
    const olderAt = new Date('2026-09-05T01:00:00.000Z');

    for (const [id, title, now, status] of [
      [newestHighId, 'Newest high id', newestAt, 'active'],
      [olderId, 'Older', olderAt, 'active'],
      [newestLowId, 'Newest low id', newestAt, 'active'],
      [trashedId, 'Trashed', newestAt, 'trashed'],
    ] as const) {
      const active = Document.create({ id, workspaceId, title, content: createEmptyDocument(`block-${id}`), now });
      const document = status === 'active'
        ? active
        : Document.hydrate({ ...active.snapshot(), status: 'trashed' });
      await writer.persist({
        document,
        expectedRevision: null,
        links: [{ sourceBlockId: `source-${id}`, targetDocumentId, targetBlockId: null }],
        searchBlocks: [],
      });
    }

    const otherWorkspaceSource = Document.create({
      id: otherWorkspaceSourceId,
      workspaceId: otherWorkspaceId,
      title: 'Other workspace',
      content: createEmptyDocument('other-workspace-block'),
      now: newestAt,
    });
    await writer.persist({ document: otherWorkspaceSource, expectedRevision: null, links: [], searchBlocks: [] });
    await client.db.insert(documentLinks).values({
      workspaceId,
      sourceDocumentId: otherWorkspaceSourceId,
      sourceBlockId: 'malformed-cross-workspace-source',
      targetDocumentId,
      targetBlockId: null,
      createdAt: newestAt,
    });

    await expect(links.listBacklinks(workspaceId, targetDocumentId)).resolves.toEqual([
      {
        sourceDocumentId: newestLowId,
        sourceTitle: 'Newest low id',
        sourceBlockId: `source-${newestLowId}`,
        targetBlockId: null,
      },
      {
        sourceDocumentId: newestHighId,
        sourceTitle: 'Newest high id',
        sourceBlockId: `source-${newestHighId}`,
        targetBlockId: null,
      },
      {
        sourceDocumentId: olderId,
        sourceTitle: 'Older',
        sourceBlockId: `source-${olderId}`,
        targetBlockId: null,
      },
    ]);
  });
});
