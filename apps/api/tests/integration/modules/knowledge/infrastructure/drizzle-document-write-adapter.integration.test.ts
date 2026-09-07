import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { createDatabaseClient } from '../../../../../src/db/client';
import { assets, documentAssetReferences, documentLinks, documentSearch, documents as documentRows, user, workspaces } from '../../../../../src/db/schema';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { Document, RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentLinkRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-link-repository';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { expectPostgresConstraintViolation } from '../../../../support/postgres-constraint';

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
  it('atomically validates and replaces same-workspace asset references after CAS', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const otherWorkspaceId = randomUUID() as WorkspaceId;
    const userId = randomUUID() as UserId;
    const validAssetId = randomUUID();
    const foreignAssetId = randomUUID();
    const missingAssetId = randomUUID();
    const now = new Date('2026-09-05T00:00:00.000Z');
    await client.db.insert(user).values({
      id: userId,
      name: 'Reference owner',
      email: `reference-${userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db.insert(workspaces).values([
      { id: workspaceId, name: 'Reference workspace', createdAt: now, updatedAt: now },
      { id: otherWorkspaceId, name: 'Foreign workspace', createdAt: now, updatedAt: now },
    ]);
    await client.db.insert(assets).values([
      {
        id: validAssetId,
        workspaceId,
        uploadedBy: userId,
        filename: 'valid.pdf',
        mimeType: 'application/pdf',
        size: 10,
        sha256: 'a'.repeat(64),
        storageKey: `workspaces/${workspaceId}/assets/2026/09/05/${validAssetId}/original.pdf`,
        status: 'active',
        createdAt: now,
      },
      {
        id: foreignAssetId,
        workspaceId: otherWorkspaceId,
        uploadedBy: userId,
        filename: 'foreign.pdf',
        mimeType: 'application/pdf',
        size: 10,
        sha256: 'b'.repeat(64),
        storageKey: `workspaces/${otherWorkspaceId}/assets/2026/09/05/${foreignAssetId}/original.pdf`,
        status: 'active',
        createdAt: now,
      },
    ]);

    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: createEmptyDocument('original-block'),
      now,
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
      links: [],
      assetReferences: [{ assetId: validAssetId, blockId: 'original-block' }],
      searchBlocks: [{ blockId: 'original-block', text: 'Original projection' }],
    });
    const before = (await documents.findById(workspaceId, id))!.snapshot();

    for (const rejectedAssetId of [foreignAssetId, missingAssetId]) {
      const update = Document.hydrate(before);
      update.update({
        title: 'Must roll back',
        baseRevision: before.revision,
        now: new Date('2026-09-05T00:01:00.000Z'),
      });

      await expect(writer.persist({
        document: update,
        expectedRevision: before.revision,
        links: [],
        assetReferences: [{ assetId: rejectedAssetId, blockId: 'replacement-block' }],
        searchBlocks: [{ blockId: 'replacement-block', text: 'Must not commit' }],
      })).rejects.toBeInstanceOf(AssetNotFoundError);

      const after = (await documents.findById(workspaceId, id))!.snapshot();
      expect(after.revision).toBe(before.revision);
      expect(after.title).toBe(before.title);
      await expect(client.db.select({
        assetId: documentAssetReferences.assetId,
        blockId: documentAssetReferences.blockId,
      }).from(documentAssetReferences).where(and(
        eq(documentAssetReferences.documentId, id),
        eq(documentAssetReferences.workspaceId, workspaceId),
      ))).resolves.toEqual([{ assetId: validAssetId, blockId: 'original-block' }]);
      await expect(client.db.select({
        bodyText: documentSearch.bodyText,
      }).from(documentSearch).where(eq(documentSearch.documentId, id)))
        .resolves.toEqual([{ bodyText: 'Original projection' }]);
    }

    await client.db.delete(documentRows).where(eq(documentRows.id, id));
    await client.db.delete(assets).where(eq(assets.uploadedBy, userId));
    await client.db.delete(workspaces).where(eq(workspaces.id, otherWorkspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, workspaceId));
    await client.db.delete(user).where(eq(user.id, userId));
  });

  it('rejects a stale CAS before replacing the committed links', async () => {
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
      searchBlocks: [{ blockId: 'search-a', text: 'Projected body A' }],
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
      searchBlocks: [{ blockId: 'search-b', text: 'Projected body B' }],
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
      searchBlocks: [{ blockId: 'search-c', text: 'Projected body C' }],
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
    await expect(client.db
      .select({
        workspaceId: documentSearch.workspaceId,
        title: documentSearch.title,
        bodyText: documentSearch.bodyText,
        blocks: documentSearch.blocks,
        updatedAt: documentSearch.updatedAt,
      })
      .from(documentSearch)
      .where(eq(documentSearch.documentId, id)))
      .resolves.toEqual([{
        workspaceId,
        title: 'Updated title',
        bodyText: 'Projected body B',
        blocks: [{ blockId: 'search-b', text: 'Projected body B' }],
        updatedAt: new Date('2026-09-05T00:01:00.000Z'),
      }]);
  });

  it('keeps a differently scoped dirty projection when replacing links for a source document', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const dirtyWorkspaceId = randomUUID() as WorkspaceId;
    const originalTargetId = randomUUID() as DocumentId;
    const dirtyTargetId = randomUUID() as DocumentId;
    const replacementTargetId = randomUUID() as DocumentId;
    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: createEmptyDocument('original-block'),
      now: new Date('2026-09-05T00:10:00.000Z'),
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
      links: [{ sourceBlockId: 'original-source', targetDocumentId: originalTargetId, targetBlockId: null }],
      searchBlocks: [],
    });
    await client.db.insert(documentLinks).values({
      workspaceId: dirtyWorkspaceId,
      sourceDocumentId: id,
      sourceBlockId: 'dirty-source',
      targetDocumentId: dirtyTargetId,
      targetBlockId: null,
      createdAt: new Date('2026-09-05T00:10:30.000Z'),
    });

    const updated = Document.hydrate(created.snapshot());
    updated.update({
      title: 'Updated title',
      baseRevision: 1,
      now: new Date('2026-09-05T00:11:00.000Z'),
    });
    await writer.persist({
      document: updated,
      expectedRevision: 1,
      links: [{ sourceBlockId: 'replacement-source', targetDocumentId: replacementTargetId, targetBlockId: null }],
      searchBlocks: [],
    });

    const storedLinks = await client.db
      .select({
        workspaceId: documentLinks.workspaceId,
        sourceBlockId: documentLinks.sourceBlockId,
        targetDocumentId: documentLinks.targetDocumentId,
      })
      .from(documentLinks)
      .where(eq(documentLinks.sourceDocumentId, id));
    expect(storedLinks).toHaveLength(2);
    expect(storedLinks).toEqual(expect.arrayContaining([
      { workspaceId: dirtyWorkspaceId, sourceBlockId: 'dirty-source', targetDocumentId: dirtyTargetId },
      { workspaceId, sourceBlockId: 'replacement-source', targetDocumentId: replacementTargetId },
    ]));
  });

  it('rolls back a successful CAS update and link delete when the replacement insert violates uniqueness', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const originalTargetId = randomUUID() as DocumentId;
    const duplicateTargetId = randomUUID() as DocumentId;
    const originalContent = createEmptyDocument('original-block');
    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: originalContent,
      now: new Date('2026-09-05T00:20:00.000Z'),
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
      links: [{ sourceBlockId: 'original-source', targetDocumentId: originalTargetId, targetBlockId: null }],
      searchBlocks: [],
    });

    const updated = Document.hydrate(created.snapshot());
    updated.update({
      title: 'Must roll back',
      content: createEmptyDocument('updated-block'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:21:00.000Z'),
    });
    const duplicateLink = {
      sourceBlockId: 'duplicate-source',
      targetDocumentId: duplicateTargetId,
      targetBlockId: null,
    };

    await expectPostgresConstraintViolation(writer.persist({
      document: updated,
      expectedRevision: 1,
      links: [duplicateLink, duplicateLink],
      searchBlocks: [],
    }), 'document_links_unique_source_target_block');

    expect((await documents.findById(workspaceId, id))?.snapshot()).toMatchObject({
      title: 'Original title',
      content: originalContent,
      revision: 1,
    });
    await expect(links.listBacklinks(workspaceId, originalTargetId)).resolves.toEqual([{
      sourceDocumentId: id,
      sourceTitle: 'Original title',
      sourceBlockId: 'original-source',
      targetBlockId: null,
    }]);
    await expect(links.listBacklinks(workspaceId, duplicateTargetId)).resolves.toEqual([]);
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
        : Document.hydrate({
          ...active.snapshot(),
          status: 'trashed',
          trashedAt: now,
          trashBatchId: randomUUID(),
        });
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
