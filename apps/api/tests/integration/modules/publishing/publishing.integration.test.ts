import { randomUUID } from 'node:crypto';
import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { assets, blogAssetReferences, documents, workspaces } from '../../../../src/db/schema';
import { DocumentService } from '../../../../src/modules/knowledge/application/document-service';
import { DrizzleDocumentRepository } from '../../../../src/modules/knowledge/infrastructure/drizzle-document-repository';
import { DrizzleDocumentWriteAdapter } from '../../../../src/modules/knowledge/infrastructure/drizzle-document-write-adapter';
import { PublishingService } from '../../../../src/modules/publishing/application/publishing-service';
import { DrizzlePublishingStore } from '../../../../src/modules/publishing/infrastructure/drizzle-publishing-store';
import { requireIntegrationDatabaseUrl } from '../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const ownedWorkspaces: string[] = [];
async function owner() {
  const actor = await seedWorkspaceOwner(client.db);
  ownedWorkspaces.push(actor.workspaceId);
  return actor;
}
afterAll(async () => {
  try {
    if (ownedWorkspaces.length) {
      await client.db.delete(blogAssetReferences).where(inArray(blogAssetReferences.workspaceId, ownedWorkspaces));
      await client.db.delete(documents).where(inArray(documents.workspaceId, ownedWorkspaces));
      await client.db.delete(workspaces).where(inArray(workspaces.id, ownedWorkspaces));
      await client.db.delete(assets).where(inArray(assets.workspaceId, ownedWorkspaces));
    }
  } finally {
    await client.close();
  }
});
it('keeps public snapshots independent of source edits and permanent deletion, and revokes public reads on withdrawal', async () => {
  const actor = await owner();
  const writer = new DocumentService(
    new DrizzleDocumentRepository(client.db),
    new DrizzleDocumentWriteAdapter(client.db),
  );
  const source = await writer.create(actor, {
    id: randomUUID() as DocumentId,
    title: '私人页面标题',
    content: createEmptyDocument('private-block'),
    now: new Date(),
  });
  const store = new DrizzlePublishingStore(client.db);
  const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
  const draft = await service.savePostDraft(actor, {
    sourceDocumentId: source.id,
    baseRevision: 0,
    metadata: {
      title: '公开标题',
      slug: 'manual-publication',
      summary: '公开摘要',
      tags: [{ name: '写作', slug: 'writing' }],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
  });
  const preview = await service.preparePost(actor, {
    postId: draft.id,
    baseRevision: draft.revision,
    sourceRevision: source.revision,
  });
  expect(await store.publicPost('manual-publication')).toBeNull();
  const request = { previewId: preview.id, operationId: randomUUID() };
  const receipt = await service.publish(actor, request);
  const publicPost = await store.publicPost('manual-publication');
  expect(publicPost).toMatchObject({ title: '公开标题', summary: '公开摘要' });
  expect(JSON.stringify(publicPost)).not.toContain(source.id);
  expect(JSON.stringify(publicPost)).not.toContain('private-block');
  await writer.update(actor, source.id, { baseRevision: 1, title: '新私有标题', now: new Date() });
  expect(await store.publicPost('manual-publication')).toEqual(publicPost);
  expect(await service.publish(actor, request)).toEqual(receipt);
  await client.db.delete(documents).where(eq(documents.id, source.id));
  expect(await store.publicPost('manual-publication')).toEqual(publicPost);
  await service.withdraw(actor, draft.id, { baseRevision: receipt.revision, operationId: randomUUID() });
  expect(await store.publicPost('manual-publication')).toBeNull();
  expect((await store.publicPosts({ page: 1 })).items.some(post => post.id === draft.id)).toBe(false);
});
it('rejects conflicting slugs atomically and retains published assets after private source deletion', async () => {
  const actor = await owner();
  const writer = new DocumentService(
    new DrizzleDocumentRepository(client.db),
    new DrizzleDocumentWriteAdapter(client.db),
  );
  const store = new DrizzlePublishingStore(client.db);
  const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
  const assetId = randomUUID();
  const now = new Date();
  await client.db.insert(assets).values({
    id: assetId,
    workspaceId: actor.workspaceId,
    uploadedBy: actor.userId,
    filename: 'image.png',
    mimeType: 'image/png',
    size: 10,
    storageKey: `workspaces/${actor.workspaceId}/assets/2026/10/06/${assetId}/original.png`,
    sha256: 'a'.repeat(64),
    createdAt: now,
  });
  const source = await writer.create(actor, {
    id: randomUUID() as DocumentId,
    title: 'Image',
    content: {
      type: 'doc',
      content: [
        {
          type: 'assetImage',
          attrs: { blockId: 'image', assetId, filename: 'image.png', mimeType: 'image/png', size: 10 },
        },
      ],
    },
    now,
  });
  const metadata = {
    title: '图片文章',
    slug: 'unique-images',
    summary: '',
    tags: [],
    pinned: false,
    coverAssetId: null,
    downloadAssetIds: [],
  };
  const draft = await service.savePostDraft(actor, { sourceDocumentId: source.id, baseRevision: 0, metadata });
  const preview = await service.preparePost(actor, {
    postId: draft.id,
    baseRevision: draft.revision,
    sourceRevision: 1,
  });
  const resource = preview.resources.find(value => value.key)!;
  expect(await store.publicMedia(draft.id, 1, resource.key!)).toBeNull();
  const receipt = await service.publish(actor, { previewId: preview.id, operationId: randomUUID() });
  await client.db.delete(documents).where(eq(documents.id, source.id));
  expect(await store.publicMedia(draft.id, 1, resource.key!)).toMatchObject({ assetId });
  await expect(client.db.delete(assets).where(eq(assets.id, assetId))).rejects.toThrow();
  const other = await writer.create(actor, {
    id: randomUUID() as DocumentId,
    title: 'Other',
    content: createEmptyDocument('p'),
    now,
  });
  const second = await service.savePostDraft(actor, { sourceDocumentId: other.id, baseRevision: 0, metadata });
  const secondPreview = await service.preparePost(actor, {
    postId: second.id,
    baseRevision: second.revision,
    sourceRevision: 1,
  });
  await expect(
    service.publish(actor, { previewId: secondPreview.id, operationId: randomUUID() }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect((await store.publicPost('unique-images'))?.id).toBe(draft.id);
  await service.withdraw(actor, draft.id, { baseRevision: receipt.revision, operationId: randomUUID() });
  expect(await store.publicMedia(draft.id, 1, resource.key!)).toBeNull();
});
