import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';
import { eq, sql } from 'drizzle-orm';
import { afterAll, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  assetUploads,
  documents,
  documentVersions,
  documentChanges,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { DrizzleAssetCleanupRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-cleanup-repository';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const client = createDatabaseClient(requireIntegrationDatabaseUrl());
const repository = new DrizzleAssetCleanupRepository(client.db);
const old = new Date('2020-01-01');
const cutoff = new Date('2020-01-02');
const empty: EditorDocument = { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'p' } }] };
const image = (id: string): EditorDocument => ({
  type: 'doc',
  content: [
    { type: 'assetImage', attrs: { blockId: 'i', assetId: id, filename: 'a.png', mimeType: 'image/png', size: 1 } },
  ],
});
const owned: { workspaceId: string; userId: string }[] = [];
afterAll(async () => {
  for (const fixture of owned) {
    await client.db.delete(documents).where(eq(documents.workspaceId, fixture.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, fixture.workspaceId));
    await client.db.delete(user).where(eq(user.id, fixture.userId));
  }
  await client.close();
});
async function fixture() {
  const workspaceId = randomUUID(),
    userId = randomUUID(),
    id = randomUUID(),
    documentId = randomUUID();
  owned.push({ workspaceId, userId });
  await seedWorkspaceOwner(client.db, { userId, workspaceId, userName: 'cleanup', workspaceName: 'cleanup', now: old });
  const asset = {
    id,
    workspaceId,
    uploadedBy: userId,
    filename: 'a.png',
    mimeType: 'image/png',
    size: 1,
    sha256: 'a'.repeat(64),
    storageKey: createAssetStorageKey({ workspaceId, assetId: id, createdAt: old, mimeType: 'image/png' }),
    createdAt: old,
  };
  await client.db.insert(assets).values(asset);
  await client.db.insert(documents).values({
    id: documentId,
    workspaceId,
    title: 'test',
    content: empty,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: 1,
    createdAt: old,
    updatedAt: old,
  });
  return { workspaceId, userId, id, documentId, asset };
}
it.each(['current', 'trash', 'history', 'receipt'])(
  'retains %s snapshot references without relying on projections',
  async source => {
    const f = await fixture();
    if (source === 'current' || source === 'trash')
      await client.db
        .update(documents)
        .set({
          content: image(f.id),
          ...(source === 'trash' ? { status: 'trashed', trashedAt: old, trashBatchId: randomUUID() } : {}),
        })
        .where(eq(documents.id, f.documentId));
    if (source === 'history')
      await client.db.insert(documentVersions).values({
        workspaceId: f.workspaceId,
        documentId: f.documentId,
        revision: 1,
        contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
        title: 'old',
        content: image(f.id),
        actorId: f.userId,
        source: 'api',
        reason: 'initial',
        summary: '',
        createdAt: old,
      });
    if (source === 'receipt')
      await client.db.insert(documentChanges).values({
        workspaceId: f.workspaceId,
        documentId: f.documentId,
        actorId: f.userId,
        idempotencyKey: randomUUID(),
        requestHash: 'hash',
        source: 'api',
        baseRevision: 1,
        resultingRevision: 2,
        response: { document: { content: image(f.id), contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION } },
        createdAt: old,
      });
    const remove = vi.fn();
    await repository.run(cutoff, 100, true, remove);
    expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
    expect(await client.db.select().from(assets).where(eq(assets.id, f.id))).toHaveLength(1);
  },
);
it('dry run preserves bytes, failed remove retains deleting, retry clears bytes and completed intent', async () => {
  const f = await fixture();
  await client.db.insert(assetUploads).values({
    id: f.id,
    workspaceId: f.workspaceId,
    uploadedBy: f.userId,
    storageKey: f.asset.storageKey,
    filename: 'a.png',
    mimeType: 'image/png',
    expectedSize: 1,
    createdAt: old,
    expiresAt: cutoff,
    status: 'completed',
  });
  const remove = vi.fn(async () => {
    expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('deleting');
    throw new Error('storage unavailable');
  });
  await repository.run(cutoff, 100, false, remove);
  expect(remove).not.toHaveBeenCalled();
  expect((await repository.run(cutoff, 100, true, remove)).failed).toBe(1);
  expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('deleting');
  expect((await repository.run(cutoff, 100, true, async () => {})).deleted).toBe(1);
  expect(await client.db.select().from(assets).where(eq(assets.id, f.id))).toHaveLength(0);
  expect(await client.db.select().from(assetUploads).where(eq(assetUploads.id, f.id))).toHaveLength(0);
});
it('fails closed for unsupported or malformed retained content', async () => {
  const f = await fixture();
  await client.db.update(documents).set({ contentSchemaVersion: 999 }).where(eq(documents.id, f.documentId));
  const remove = vi.fn();
  expect((await repository.run(cutoff, 100, true, remove)).blocked).toBeGreaterThan(0);
  expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
});
it('rechecks attachment committed while cleanup waits on the workspace writer lock', async () => {
  const f = await fixture();
  let release!: () => void, acquired!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const ready = new Promise<void>(resolve => {
    acquired = resolve;
  });
  const writer = client.db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${f.workspaceId}, 0))`);
    acquired();
    await gate;
    await tx
      .update(documents)
      .set({ content: image(f.id) })
      .where(eq(documents.id, f.documentId));
  });
  await ready;
  const remove = vi.fn();
  const cleaning = repository.run(cutoff, 100, true, remove);
  release();
  await writer;
  await cleaning;
  expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
  expect(await client.db.select().from(assets).where(eq(assets.id, f.id))).toHaveLength(1);
});
it('bounds each batch and reaches orphans after more than 100 protected rows while preserving grace', async () => {
  const f = await fixture();
  const protectedIds = Array.from({ length: 101 }, () => randomUUID());
  const secondOrphan = randomUUID(),
    recent = randomUUID();
  await client.db.insert(assets).values(
    [...protectedIds, secondOrphan, recent].map(id => ({
      ...f.asset,
      id,
      storageKey: createAssetStorageKey({
        workspaceId: f.workspaceId,
        assetId: id,
        createdAt: old,
        mimeType: 'image/png',
      }),
      createdAt: id === recent ? new Date('2026-09-09') : new Date('2019-01-01'),
    })),
  );
  await client.db
    .update(documents)
    .set({
      content: {
        type: 'doc',
        content: protectedIds.map((id, index) => ({
          type: 'assetImage',
          attrs: { blockId: `image-${index}`, assetId: id, filename: 'a.png', mimeType: 'image/png', size: 1 },
        })),
      },
    })
    .where(eq(documents.id, f.documentId));
  const remove = vi.fn(async () => {});
  const result = await repository.run(cutoff, 1, true, remove);
  expect(result.candidates).toBe(1);
  expect(result.deleted).toBe(1);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await client.db.select().from(assets).where(eq(assets.id, recent))).toHaveLength(1);
  expect(await client.db.select().from(assets).where(eq(assets.id, protectedIds[0]!))).toHaveLength(1);
  // Finish this fixture's remaining eligible orphan so repeated runs stay independent.
  await repository.run(cutoff, 100, true, async () => {});
});
