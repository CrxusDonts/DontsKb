import { randomUUID } from 'node:crypto';
import { createEmptyDocument, type EditorBlock } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  documentAssetReferences,
  documentChangeAssetReferences,
  documentVersionAssetReferences,
  documentVersions,
  documents,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { ContentProtocolError } from '../../../../../src/modules/knowledge/application/content-protocol-errors';
import { Document } from '../../../../../src/modules/knowledge/domain/document';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const writer = new DrizzleDocumentWriteAdapter(client.db);
const repository = new DrizzleDocumentRepository(client.db);
afterAll(() => client.close());

it('validates HTML metadata transactionally and retains original assets through history, receipts, and restore', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const foreign = await seedWorkspaceOwner(client.db);
  const documentId = randomUUID() as DocumentId;
  const assetId = randomUUID();
  const foreignId = randomUUID();
  const inactiveId = randomUUID();
  const now = new Date('2026-10-05T00:00:00Z');
  try {
    await client.db.insert(assets).values(
      [assetId, foreignId, inactiveId].map(id => ({
        id,
        workspaceId: id === foreignId ? foreign.workspaceId : actor.workspaceId,
        uploadedBy: id === foreignId ? foreign.userId : actor.userId,
        filename: 'source.html',
        mimeType: 'text/html',
        size: 123,
        sha256: 'a'.repeat(64),
        storageKey: createAssetStorageKey({
          workspaceId: id === foreignId ? foreign.workspaceId : actor.workspaceId,
          assetId: id,
          createdAt: now,
          mimeType: 'text/html',
        }),
        status: id === inactiveId ? 'deleted' : 'active',
        createdAt: now,
      })),
    );
    const document = Document.create({
      id: documentId,
      workspaceId: actor.workspaceId,
      title: 'HTML',
      content: createEmptyDocument('start'),
      now,
    });
    await writer.persist({ document, expectedRevision: null });
    const block = (attrs: Record<string, unknown> = {}): EditorBlock => ({
      type: 'htmlEmbed',
      attrs: {
        blockId: 'html-source',
        assetId,
        filename: 'source.html',
        mimeType: 'text/html',
        size: 123,
        title: '原始 HTML',
        caption: null,
        height: 420,
        externalResources: true,
        ...attrs,
      },
    });
    const insert = (node: EditorBlock, idempotencyKey = randomUUID()) => ({
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      documentId,
      now,
      preview: false,
      request: {
        baseRevision: 1,
        idempotencyKey,
        operations: [{ type: 'insertBlocks' as const, parentBlockId: null, beforeBlockId: null, blocks: [node] }],
      },
    });
    for (const attrs of [{ filename: 'forged.html' }, { size: 124 }]) {
      await expect(writer.change(insert(block(attrs)))).rejects.toBeInstanceOf(ContentProtocolError);
      expect((await repository.findById(actor.workspaceId, documentId))!.snapshot().revision).toBe(1);
    }
    for (const rejectedId of [foreignId, inactiveId, randomUUID()]) {
      await expect(writer.change(insert(block({ assetId: rejectedId })))).rejects.toBeInstanceOf(AssetNotFoundError);
      expect((await repository.findById(actor.workspaceId, documentId))!.snapshot().revision).toBe(1);
    }
    expect(
      await client.db.select().from(documentAssetReferences).where(eq(documentAssetReferences.documentId, documentId)),
    ).toEqual([]);
    const command = insert(block());
    const committed = await writer.change(command);
    expect(committed.document.contentSchemaVersion).toBe(8);
    expect((await writer.change(command)).replayed).toBe(true);
    expect(
      await client.db
        .select({ assetId: documentAssetReferences.assetId })
        .from(documentAssetReferences)
        .where(eq(documentAssetReferences.documentId, documentId)),
    ).toEqual([{ assetId }]);
    const [savedVersion] = await client.db
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.revision, 2)));
    expect(savedVersion).toBeDefined();
    await writer.change({
      ...command,
      request: {
        baseRevision: 2,
        idempotencyKey: randomUUID(),
        operations: [{ type: 'deleteBlocks', blockIds: ['html-source'] }],
      },
    });
    expect(
      await client.db.select().from(documentAssetReferences).where(eq(documentAssetReferences.documentId, documentId)),
    ).toEqual([]);
    expect(
      await client.db
        .select({ assetId: documentVersionAssetReferences.assetId })
        .from(documentVersionAssetReferences)
        .where(eq(documentVersionAssetReferences.versionId, savedVersion!.id)),
    ).toEqual([{ assetId }]);
    expect(
      await client.db
        .select({ assetId: documentChangeAssetReferences.assetId })
        .from(documentChangeAssetReferences)
        .where(
          and(
            eq(documentChangeAssetReferences.documentId, documentId),
            eq(documentChangeAssetReferences.idempotencyKey, command.request.idempotencyKey),
          ),
        ),
    ).toEqual([{ assetId }]);
    const restored = await writer.restore({
      workspaceId: actor.workspaceId,
      documentId,
      versionId: savedVersion!.id as never,
      actorId: actor.userId,
      baseRevision: 3,
      now,
    });
    expect(restored.content.content!.find(node => node.type === 'htmlEmbed')).toEqual(
      committed.document.content.content!.find(node => node.type === 'htmlEmbed'),
    );
    expect(
      await client.db
        .select({ assetId: documentAssetReferences.assetId })
        .from(documentAssetReferences)
        .where(eq(documentAssetReferences.documentId, documentId)),
    ).toEqual([{ assetId }]);
  } finally {
    await client.db.delete(documents).where(eq(documents.id, documentId));
    await client.db.delete(assets).where(eq(assets.uploadedBy, actor.userId));
    await client.db.delete(assets).where(eq(assets.uploadedBy, foreign.userId));
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, foreign.workspaceId));
    await client.db.delete(user).where(eq(user.id, actor.userId));
    await client.db.delete(user).where(eq(user.id, foreign.userId));
  }
});
