import { randomUUID } from 'node:crypto';
import { createEmptyDocument } from '@dontskb/editor';
import type { DocumentId } from '@dontskb/shared';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../src/db/client';
import { assets, blogAssetReferences, documents, workspaces } from '../../../../src/db/schema';
import { DrizzleAssetCleanupRepository } from '../../../../src/modules/assets/infrastructure/drizzle-asset-cleanup-repository';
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
it('serializes concurrent confirmations, isolates inline/download roles, and protects snapshots from cleanup', async () => {
  const actor = await owner();
  const stranger = await owner();
  const writer = new DocumentService(
    new DrizzleDocumentRepository(client.db),
    new DrizzleDocumentWriteAdapter(client.db),
  );
  const store = new DrizzlePublishingStore(client.db);
  const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
  const assetId = randomUUID();
  const storageKey = `workspaces/${actor.workspaceId}/assets/2000/01/01/${assetId}/original.png`;
  await client.db.insert(assets).values({
    id: assetId,
    workspaceId: actor.workspaceId,
    uploadedBy: actor.userId,
    filename: 'both.png',
    mimeType: 'image/png',
    size: 10,
    storageKey,
    sha256: 'b'.repeat(64),
    createdAt: new Date('2000-01-01'),
  });
  const attrs = { assetId, filename: 'both.png', mimeType: 'image/png', size: 10 };
  const source = await writer.create(actor, {
    id: randomUUID() as DocumentId,
    title: 'Both',
    content: {
      type: 'doc',
      content: [
        { type: 'assetImage', attrs: { ...attrs, blockId: 'image' } },
        { type: 'attachment', attrs: { ...attrs, blockId: 'file' } },
      ],
    },
    now: new Date(),
  });
  const metadata = {
    title: '正文与下载',
    slug: `roles-${randomUUID()}`,
    summary: '公开摘要',
    tags: [{ name: '可检索', slug: 'searchable' }],
    pinned: false,
    coverAssetId: null,
    downloadAssetIds: [assetId],
  };
  const draft = await service.savePostDraft(actor, { sourceDocumentId: source.id, baseRevision: 0, metadata });
  await expect(service.postForSource(stranger, source.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const preview = await service.preparePost(actor, {
    postId: draft.id,
    baseRevision: draft.revision,
    sourceRevision: 1,
  });
  const request = { previewId: preview.id, operationId: randomUUID() };
  const receipts = await Promise.all([service.publish(actor, request), service.publish(actor, request)]);
  expect(receipts[0]).toEqual(receipts[1]);
  const image = preview.resources.find(value => value.role === 'image')!;
  const download = preview.resources.find(value => value.role === 'download')!;
  expect(image.key).not.toBe(download.key);
  expect((await store.publicMedia(draft.id, 1, image.key!))?.download).toBe(false);
  expect((await store.publicMedia(draft.id, 1, download.key!))?.download).toBe(true);
  const changed = await service.savePostDraft(actor, {
    sourceDocumentId: source.id,
    baseRevision: receipts[0]!.revision,
    metadata: { ...metadata, title: '私有草稿不进入搜索' },
  });
  expect((await store.publicPosts({ page: 1, query: '私有草稿' })).items).toHaveLength(0);
  expect((await store.publicPosts({ page: 1, query: '公开摘要' })).items.some(post => post.id === draft.id)).toBe(true);
  await client.db.delete(documents).where(eq(documents.id, source.id));
  const removed: string[] = [];
  await new DrizzleAssetCleanupRepository(client.db).run(new Date(), 1000, true, async key => {
    removed.push(key);
  });
  expect(removed).not.toContain(storageKey);
  expect(await store.publicMedia(draft.id, 1, image.key!)).not.toBeNull();
  await service.withdraw(actor, draft.id, { baseRevision: changed.revision, operationId: randomUUID() });
  expect((await store.publicTags()).some(tag => tag.slug === 'searchable')).toBe(false);
});
it('publishes site profile only on confirmation and expires temporary image retention atomically', async () => {
  const actor = await owner();
  const store = new DrizzlePublishingStore(client.db);
  const service = new PublishingService(store, 'https://blog.example', 'https://private.example');
  const assetId = randomUUID();
  await client.db.insert(assets).values({
    id: assetId,
    workspaceId: actor.workspaceId,
    uploadedBy: actor.userId,
    filename: 'avatar.png',
    mimeType: 'image/png',
    size: 10,
    storageKey: `workspaces/${actor.workspaceId}/assets/2000/01/01/${assetId}/original.png`,
    sha256: 'c'.repeat(64),
    createdAt: new Date('2000-01-01'),
  });
  const draft = {
    name: '站点一',
    tagline: '',
    role: '',
    introduction: '首页 About',
    about: createEmptyDocument('about'),
    avatarAssetId: assetId,
    links: [],
  };
  const site = await service.saveSiteDraft(actor, { baseRevision: 0, draft });
  const preview = await service.prepareSite(actor, { baseRevision: site.revision });
  await client.db
    .delete(assets)
    .where(eq(assets.id, assetId))
    .then(
      () => {
        throw new Error('retention missing');
      },
      () => {},
    );
  await store.expirePreviews(new Date(Date.now() + 2 * 86_400_000));
  await expect(service.getPreview(actor, preview.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const current = await service.prepareSite(actor, { baseRevision: site.revision });
  const receipt = await service.publish(actor, { previewId: current.id, operationId: randomUUID() });
  expect((await store.publicSite())?.name).toBe('站点一');
  await service.saveSiteDraft(actor, { baseRevision: receipt.revision, draft: { ...draft, name: '尚未发布的站点二' } });
  expect((await store.publicSite())?.name).toBe('站点一');
});
