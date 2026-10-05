import { randomUUID } from 'node:crypto';
import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  documentCreationOperations,
  documentVersions,
  documents,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';
import { DrizzleDocumentRepository } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const writer = new DrizzleDocumentWriteAdapter(client.db);
const service = new DocumentService(new DrizzleDocumentRepository(client.db), writer);
afterAll(() => client.close());

it('atomically creates one HTML page for concurrent operation retries and never records a failed create', async () => {
  const actor = await seedWorkspaceOwner(client.db);
  const foreign = await seedWorkspaceOwner(client.db);
  const assetId = randomUUID();
  const operationId = randomUUID();
  const now = new Date();
  try {
    await client.db.insert(assets).values({
      id: assetId,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      filename: 'source.html',
      mimeType: 'text/html',
      size: 123,
      sha256: 'a'.repeat(64),
      storageKey: createAssetStorageKey({
        workspaceId: actor.workspaceId,
        assetId,
        createdAt: now,
        mimeType: 'text/html',
      }),
      createdAt: now,
    });
    const input = {
      title: 'HTML page',
      operationId,
      content: {
        type: 'doc' as const,
        content: [
          {
            type: 'htmlEmbed',
            attrs: {
              blockId: 'html-source',
              assetId,
              filename: 'source.html',
              mimeType: 'text/html',
              size: 123,
              title: '报告',
              caption: null,
              height: 420,
              externalResources: true,
            },
          },
        ],
      },
      now,
    };
    const results = await Promise.all(
      Array.from({ length: 3 }, () => service.create(actor, { ...input, id: randomUUID() as DocumentId })),
    );
    expect(new Set(results.map(result => result.id)).size).toBe(1);
    const original = results[0]!;
    expect(await client.db.select().from(documents).where(eq(documents.workspaceId, actor.workspaceId))).toHaveLength(
      1,
    );
    expect(
      await client.db.select().from(documentVersions).where(eq(documentVersions.documentId, original.id)),
    ).toHaveLength(1);
    expect(
      await client.db
        .select()
        .from(documentCreationOperations)
        .where(eq(documentCreationOperations.workspaceId, actor.workspaceId)),
    ).toHaveLength(1);
    await expect(
      service.create(actor, { ...input, id: randomUUID() as DocumentId, title: 'Different' }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);

    await service.update(actor, original.id, { title: 'Edited', baseRevision: 1, now });
    await service.trash(actor, original.id, { baseRevision: 2, now });
    const replay = await service.create(actor, { ...input, id: randomUUID() as DocumentId });
    expect(replay).toMatchObject({ id: original.id, title: 'Edited', status: 'trashed', revision: 3 });

    const failedOperationId = randomUUID();
    const failed = {
      ...input,
      operationId: failedOperationId,
      id: randomUUID() as DocumentId,
      content: {
        ...input.content,
        content: [
          { ...input.content.content[0]!, attrs: { ...input.content.content[0]!.attrs, assetId: randomUUID() } },
        ],
      },
    };
    await expect(service.create(actor, failed)).rejects.toBeInstanceOf(AssetNotFoundError);
    expect(
      await client.db
        .select()
        .from(documentCreationOperations)
        .where(eq(documentCreationOperations.operationId, failedOperationId)),
    ).toEqual([]);
    await service.create(actor, { ...input, operationId: failedOperationId, id: randomUUID() as DocumentId });
    expect(await client.db.select().from(documents).where(eq(documents.workspaceId, actor.workspaceId))).toHaveLength(
      2,
    );
    // Another workspace owns an independent operation namespace.
    await service.create(foreign, {
      ...input,
      id: randomUUID() as DocumentId,
      content: createEmptyDocument('foreign'),
    });
    expect(
      await client.db
        .select()
        .from(documentCreationOperations)
        .where(eq(documentCreationOperations.workspaceId, foreign.workspaceId)),
    ).toHaveLength(1);
  } finally {
    await client.db.delete(documents).where(eq(documents.workspaceId, actor.workspaceId));
    await client.db.delete(documents).where(eq(documents.workspaceId, foreign.workspaceId));
    await client.db.delete(assets).where(eq(assets.id, assetId));
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, foreign.workspaceId));
    await client.db.delete(user).where(eq(user.id, actor.userId));
    await client.db.delete(user).where(eq(user.id, foreign.userId));
  }
});
