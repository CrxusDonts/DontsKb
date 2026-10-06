import { randomUUID } from 'node:crypto';
import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  documentAssetReferences,
  documentLinks,
  documents as documentRows,
  documentSearch,
  documentVersions,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { Document, RevisionConflictError } from '../../../../../src/modules/knowledge/domain/document';
import { rebuildDocumentLinks } from '../../../../../src/modules/knowledge/infrastructure/document-link-projection';
import { DrizzleDocumentLinkRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-link-repository';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const documents = new DrizzleDocumentRepository(client.db);
const links = new DrizzleDocumentLinkRepository(client.db);
const writer = new DrizzleDocumentWriteAdapter(client.db);

afterAll(async () => {
  await client.close();
});

function linkedContent(
  blockId: string,
  targetDocumentId: string,
  text = 'Link',
  targetBlockId: string | null = null,
): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId },
        content: [{ type: 'internalLink', attrs: { targetDocumentId, targetBlockId, label: text } }],
      },
    ],
  };
}

function attachmentContent(assetId: string, blockId: string, filename: string): EditorDocument {
  return {
    type: 'doc',
    content: [{ type: 'attachment', attrs: { assetId, blockId, filename, mimeType: 'application/pdf', size: 10 } }],
  };
}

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
    await seedWorkspaceOwner(client.db, {
      userId,
      workspaceId,
      userName: 'Reference owner',
      workspaceName: 'Reference workspace',
      now,
      emailVerified: true,
    });
    await client.db
      .insert(workspaces)
      .values({ id: otherWorkspaceId, name: 'Foreign workspace', createdAt: now, updatedAt: now });
    await client.db.insert(assets).values([
      {
        id: validAssetId,
        workspaceId,
        uploadedBy: userId,
        filename: 'valid.pdf',
        mimeType: 'application/pdf',
        size: 10,
        sha256: 'a'.repeat(64),
        storageKey: createAssetStorageKey({
          workspaceId,
          assetId: validAssetId,
          createdAt: now,
          mimeType: 'application/pdf',
        }),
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
        storageKey: createAssetStorageKey({
          workspaceId: otherWorkspaceId,
          assetId: foreignAssetId,
          createdAt: now,
          mimeType: 'application/pdf',
        }),
        status: 'active',
        createdAt: now,
      },
    ]);

    const created = Document.create({
      id,
      workspaceId,
      title: 'Original title',
      content: attachmentContent(validAssetId, 'original-block', 'Original projection'),
      now,
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
    });
    const before = (await documents.findById(workspaceId, id))!.snapshot();

    for (const rejectedAssetId of [foreignAssetId, missingAssetId]) {
      const update = Document.hydrate(before);
      update.update({
        title: 'Must roll back',
        content: attachmentContent(rejectedAssetId, 'replacement-block', 'Must not commit'),
        baseRevision: before.revision,
        now: new Date('2026-09-05T00:01:00.000Z'),
      });

      await expect(
        writer.persist({
          document: update,
          expectedRevision: before.revision,
        }),
      ).rejects.toBeInstanceOf(AssetNotFoundError);

      const after = (await documents.findById(workspaceId, id))!.snapshot();
      expect(after.revision).toBe(before.revision);
      expect(after.title).toBe(before.title);
      await expect(
        client.db
          .select({
            assetId: documentAssetReferences.assetId,
            blockId: documentAssetReferences.blockId,
          })
          .from(documentAssetReferences)
          .where(and(eq(documentAssetReferences.documentId, id), eq(documentAssetReferences.workspaceId, workspaceId))),
      ).resolves.toEqual([{ assetId: validAssetId, blockId: 'original-block' }]);
      await expect(
        client.db
          .select({
            bodyText: documentSearch.bodyText,
          })
          .from(documentSearch)
          .where(eq(documentSearch.documentId, id)),
      ).resolves.toEqual([{ bodyText: 'Original projection' }]);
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
      content: linkedContent('source-a', linkA, 'Projected body A'),
      now: new Date('2026-09-05T00:00:00.000Z'),
    });

    await writer.persist({
      document: created,
      expectedRevision: null,
    });

    const updated = Document.hydrate(created.snapshot());
    updated.update({
      title: 'Updated title',
      content: linkedContent('source-b', linkB, 'Projected body B', 'target-b'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:01:00.000Z'),
    });
    await writer.persist({
      document: updated,
      expectedRevision: 1,
    });

    const stale = Document.hydrate(created.snapshot());
    stale.update({
      title: 'Stale title',
      content: linkedContent('source-c', linkC, 'Projected body C'),
      baseRevision: 1,
      now: new Date('2026-09-05T00:02:00.000Z'),
    });
    await expect(
      writer.persist({
        document: stale,
        expectedRevision: 1,
      }),
    ).rejects.toMatchObject({
      constructor: RevisionConflictError,
      expectedRevision: 1,
      actualRevision: 2,
    });

    expect((await documents.findById(workspaceId, id))?.snapshot()).toMatchObject({
      title: 'Updated title',
      content: linkedContent('source-b', linkB, 'Projected body B', 'target-b'),
      revision: 2,
    });
    await expect(links.listBacklinks(workspaceId, linkA)).resolves.toEqual([]);
    await expect(links.listBacklinks(workspaceId, linkB)).resolves.toEqual([
      {
        sourceDocumentId: id,
        sourceTitle: 'Updated title',
        sourceBlockId: 'source-b',
        sourceExcerpt: 'Projected body B',
        targetBlockId: 'target-b',
      },
    ]);
    await expect(links.listBacklinks(workspaceId, linkC)).resolves.toEqual([]);
    await expect(
      client.db
        .select({
          workspaceId: documentSearch.workspaceId,
          title: documentSearch.title,
          bodyText: documentSearch.bodyText,
          blocks: documentSearch.blocks,
          updatedAt: documentSearch.updatedAt,
        })
        .from(documentSearch)
        .where(eq(documentSearch.documentId, id)),
    ).resolves.toEqual([
      {
        workspaceId,
        title: 'Updated title',
        bodyText: 'Projected body B',
        blocks: [{ blockId: 'source-b', text: 'Projected body B' }],
        updatedAt: new Date('2026-09-05T00:01:00.000Z'),
      },
    ]);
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
      content: linkedContent('original-source', originalTargetId),
      now: new Date('2026-09-05T00:10:00.000Z'),
    });
    await writer.persist({
      document: created,
      expectedRevision: null,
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
      content: linkedContent('replacement-source', replacementTargetId),
      baseRevision: 1,
      now: new Date('2026-09-05T00:11:00.000Z'),
    });
    await writer.persist({
      document: updated,
      expectedRevision: 1,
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
    expect(storedLinks).toEqual(
      expect.arrayContaining([
        { workspaceId: dirtyWorkspaceId, sourceBlockId: 'dirty-source', targetDocumentId: dirtyTargetId },
        { workspaceId, sourceBlockId: 'replacement-source', targetDocumentId: replacementTargetId },
      ]),
    );
  });

  it('rolls back a successful CAS update and link replacement when history insertion fails', async () => {
    const id = randomUUID() as DocumentId;
    const workspaceId = randomUUID() as WorkspaceId;
    const originalTargetId = randomUUID() as DocumentId;
    const duplicateTargetId = randomUUID() as DocumentId;
    const originalContent = linkedContent('original-source', originalTargetId);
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
    });

    const updated = Document.hydrate(created.snapshot());
    updated.update({
      title: 'Must roll back',
      content: linkedContent('duplicate-source', duplicateTargetId),
      baseRevision: 1,
      now: new Date('2026-09-05T00:21:00.000Z'),
    });

    await expect(
      writer.persist({
        document: updated,
        expectedRevision: 1,
        history: { actorId: randomUUID() as UserId, source: 'web', reason: 'initial', now: new Date() },
      }),
    ).rejects.toMatchObject({ cause: { code: '23503', constraint: 'document_versions_actor_id_user_id_fk' } });

    expect((await documents.findById(workspaceId, id))?.snapshot()).toMatchObject({
      title: 'Original title',
      content: originalContent,
      revision: 1,
    });
    await expect(links.listBacklinks(workspaceId, originalTargetId)).resolves.toEqual([
      {
        sourceDocumentId: id,
        sourceTitle: 'Original title',
        sourceBlockId: 'original-source',
        sourceExcerpt: 'Link',
        targetBlockId: null,
      },
    ]);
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
      const active = Document.create({
        id,
        workspaceId,
        title,
        content: linkedContent(`source-${id}`, targetDocumentId),
        now,
      });
      const document =
        status === 'active'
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
      });
    }

    const otherWorkspaceSource = Document.create({
      id: otherWorkspaceSourceId,
      workspaceId: otherWorkspaceId,
      title: 'Other workspace',
      content: createEmptyDocument('other-workspace-block'),
      now: newestAt,
    });
    await writer.persist({ document: otherWorkspaceSource, expectedRevision: null });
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
        sourceExcerpt: 'Link',
        targetBlockId: null,
      },
      {
        sourceDocumentId: newestHighId,
        sourceTitle: 'Newest high id',
        sourceBlockId: `source-${newestHighId}`,
        sourceExcerpt: 'Link',
        targetBlockId: null,
      },
      {
        sourceDocumentId: olderId,
        sourceTitle: 'Older',
        sourceBlockId: `source-${olderId}`,
        sourceExcerpt: 'Link',
        targetBlockId: null,
      },
    ]);
  });
});

describe('ordinary link projection and backfill', () => {
  it('indexes plain links atomically, rebuilds legacy indexes without document/history writes and stays idempotent', async () => {
    const origin = 'https://kb.example.com';
    const workspaceId = randomUUID() as WorkspaceId;
    const sourceId = randomUUID() as DocumentId;
    const targetId = randomUUID() as DocumentId;
    const scopedWriter = new DrizzleDocumentWriteAdapter(client.db, origin);
    const content: EditorDocument = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'plain-link-block' },
          content: [
            {
              type: 'text',
              text: 'Read the design',
              marks: [{ type: 'link', attrs: { href: `${origin}/documents/${targetId}?block=target-section` } }],
            },
            {
              type: 'text',
              text: ' outside',
              marks: [{ type: 'link', attrs: { href: `https://external.test/documents/${targetId}` } }],
            },
          ],
        },
      ],
    };
    const source = Document.create({ id: sourceId, workspaceId, title: 'Plain-link source', content, now: new Date() });
    await scopedWriter.persist({ document: source, expectedRevision: null });
    expect(await links.listBacklinks(workspaceId, targetId)).toEqual([
      {
        sourceDocumentId: sourceId,
        sourceTitle: 'Plain-link source',
        sourceBlockId: 'plain-link-block',
        targetBlockId: 'target-section',
        sourceExcerpt: 'Read the design outside',
      },
    ]);
    const before = await client.db.select().from(documentRows).where(eq(documentRows.id, sourceId));
    const historyBefore = await client.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, sourceId));
    await client.db.delete(documentLinks).where(eq(documentLinks.sourceDocumentId, sourceId));
    await rebuildDocumentLinks(client.db, origin);
    await rebuildDocumentLinks(client.db, origin);
    expect(await client.db.select().from(documentRows).where(eq(documentRows.id, sourceId))).toEqual(before);
    expect(await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, sourceId))).toEqual(
      historyBefore,
    );
    expect(await links.listBacklinks(workspaceId, targetId)).toHaveLength(1);
    expect(await links.listBacklinks(randomUUID() as WorkspaceId, targetId)).toEqual([]);
    const updated = Document.hydrate(source.snapshot());
    updated.update({ content: createEmptyDocument('removed-link'), baseRevision: 1, now: new Date() });
    await scopedWriter.persist({ document: updated, expectedRevision: 1 });
    expect(await links.listBacklinks(workspaceId, targetId)).toEqual([]);
  });
});
