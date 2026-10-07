import { cleanupUploads } from '../../../../../src/modules/assets/application/cleanup-uploads';
import { DrizzleAssetUploadRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-upload-repository';
import { AssetNotFoundError } from '../../../../../src/modules/assets/domain/asset';
import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION, type EditorDocument } from '@dontskb/editor';
import { eq, sql } from 'drizzle-orm';
import { afterAll, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  agentAssetReferences,
  agentConversations,
  assets,
  assetUploads,
  captureAssetReferences,
  captures,
  documentAssetReferences,
  documentChangeAssetReferences,
  documentVersionAssetReferences,
  documentChanges,
  documents,
  documentVersions,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { createAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import { DrizzleAssetCleanupRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-cleanup-repository';
import {
  CaptureAssetNotFoundError,
  CaptureService,
} from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import {
  markDocumentAssetReferencesProjected,
  persistChangeAssetReferences,
  persistVersionAssetReferences,
} from '../../../../../src/modules/knowledge/infrastructure/snapshot-asset-references';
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
    await client.db.delete(agentConversations).where(eq(agentConversations.workspaceId, fixture.workspaceId));
    await client.db.delete(captures).where(eq(captures.workspaceId, fixture.workspaceId));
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
  const actor = await seedWorkspaceOwner(client.db, {
    userId,
    workspaceId,
    userName: 'cleanup',
    workspaceName: 'cleanup',
    now: old,
    member: true,
  });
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
    assetReferencesProjected: true,
    content: empty,
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: 1,
    createdAt: old,
    updatedAt: old,
  });
  return { workspaceId, userId, id, documentId, asset, actor };
}
it.each(['current', 'trash', 'history', 'receipt'])('blocks cleanup for an unprojected %s snapshot', async source => {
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
});
it('dry run preserves bytes, failed remove retains deleting, retry retires metadata with a terminal intent', async () => {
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
  expect((await client.db.select().from(assetUploads).where(eq(assetUploads.id, f.id)))[0]?.status).toBe('cleaning');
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
  await client.db.transaction(async tx => {
    await tx.insert(documentAssetReferences).values(
      protectedIds.map((assetId, index) => ({
        workspaceId: f.workspaceId,
        documentId: f.documentId,
        blockId: `image-${index}`,
        assetId,
        createdAt: old,
      })),
    );
    await markDocumentAssetReferencesProjected(tx, { id: f.documentId, workspaceId: f.workspaceId });
  });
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

const captureService = new CaptureService(new DrizzleCaptureRepository(client.db));
it.each(['content', 'preview'] as const)(
  'retains normal and trashed capture %s bytes older than the 24h candidate cutoff',
  async role => {
    for (const trashed of [false, true]) {
      const f = await fixture();
      const actor = f.actor;
      const receipt = await captureService.create(actor, {
        clientOperationId: randomUUID(),
        rawText: '留下图片',
        source: 'web',
        assetIds: [f.id],
      });
      if (role === 'preview')
        await client.db
          .update(captureAssetReferences)
          .set({ role: 'preview' })
          .where(eq(captureAssetReferences.captureId, receipt.captureId));
      if (trashed) await captureService.trash(actor, receipt.captureId, 1);
      const bytes = new Map([[f.asset.storageKey, Buffer.from('immutable image')]]);
      const remove = vi.fn(async (key: string) => {
        bytes.delete(key);
      });
      await repository.run(cutoff, 100, true, remove);
      expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
      expect(bytes.has(f.asset.storageKey)).toBe(true);
      expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('active');
    }
  },
);
it('capture create wins before cleanup snapshot and keeps bytes through a controlled row-lock race', async () => {
  const f = await fixture();
  let release!: () => void, locked!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const ready = new Promise<void>(resolve => {
    locked = resolve;
  });
  const blocker = client.db.transaction(async tx => {
    await tx.select().from(assets).where(eq(assets.id, f.id)).for('update');
    locked();
    await gate;
  });
  await ready;
  const creating = captureService.create(f.actor, {
    clientOperationId: randomUUID(),
    rawText: '并发保留',
    source: 'web',
    assetIds: [f.id],
  });
  let cleaning: Promise<unknown> | undefined;
  const remove = vi.fn(async () => {});
  try {
    // Parameterized queries do not contain UUID literals; observe the actual blocked assets read.
    await expect
      .poll(async () =>
        Number(
          (
            await client.db.execute(
              sql`select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%"assets"%'`,
            )
          ).rows[0]?.n,
        ),
      )
      .toBeGreaterThanOrEqual(1);
    cleaning = repository.run(cutoff, 100, true, remove);
    await expect
      .poll(async () =>
        Number(
          (
            await client.db.execute(
              sql`select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'`,
            )
          ).rows[0]?.n,
        ),
      )
      .toBeGreaterThanOrEqual(2);
  } finally {
    release();
    await blocker;
  }
  await creating;
  await cleaning;
  expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
  expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('active');
});
it('cleanup marker commits before bytes removal and a later capture cannot reference deleting assets', async () => {
  const f = await fixture();
  let release!: () => void, removing!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  const ready = new Promise<void>(resolve => {
    removing = resolve;
  });
  const cleaning = repository.run(cutoff, 100, true, async key => {
    if (key === f.asset.storageKey) {
      removing();
      await gate;
    }
  });
  await ready;
  try {
    expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('deleting');
    await expect(
      captureService.create(f.actor, {
        clientOperationId: randomUUID(),
        rawText: 'too late',
        source: 'web',
        assetIds: [f.id],
      }),
    ).rejects.toBeInstanceOf(CaptureAssetNotFoundError);
    expect(
      await client.db.select().from(captureAssetReferences).where(eq(captureAssetReferences.assetId, f.id)),
    ).toHaveLength(0);
  } finally {
    release();
    await cleaning;
  }
});

it('retains existing Agent conversation references alongside capture references', async () => {
  const f = await fixture();
  const conversationId = randomUUID();
  await client.db.insert(agentConversations).values({
    id: conversationId,
    workspaceId: f.workspaceId,
    userId: f.userId,
    title: 'asset retention',
    createdAt: old,
    updatedAt: old,
  });
  await client.db.insert(agentAssetReferences).values({ conversationId, workspaceId: f.workspaceId, assetId: f.id });
  const remove = vi.fn(async () => {});
  await repository.run(cutoff, 100, true, remove);
  expect(remove).not.toHaveBeenCalled();
  expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('active');
});

it.each(['history', 'receipt'] as const)(
  'retains projected %s assets while removing a sibling orphan, and releases only after snapshot deletion',
  async source => {
    const f = await fixture();
    const snapshotId = randomUUID();
    await client.db.transaction(async tx => {
      if (source === 'history') {
        const snapshot = {
          id: snapshotId,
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
        };
        await tx.insert(documentVersions).values(snapshot);
        await persistVersionAssetReferences(tx, snapshot);
      } else {
        const document = { content: image(f.id), contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION };
        const key = {
          workspaceId: f.workspaceId,
          documentId: f.documentId,
          actorId: f.userId,
          idempotencyKey: snapshotId,
        };
        await tx.insert(documentChanges).values({
          ...key,
          requestHash: 'hash',
          source: 'api',
          baseRevision: 1,
          resultingRevision: 2,
          response: { document },
          createdAt: old,
        });
        await persistChangeAssetReferences(tx, { ...key, document });
      }
    });
    const orphan = randomUUID();
    const orphanKey = createAssetStorageKey({
      workspaceId: f.workspaceId,
      assetId: orphan,
      createdAt: old,
      mimeType: 'image/png',
    });
    await client.db.insert(assets).values({ ...f.asset, id: orphan, storageKey: orphanKey });
    const remove = vi.fn(async () => {});
    await repository.run(cutoff, 100, true, remove);
    expect(remove).toHaveBeenCalledWith(orphanKey);
    expect(remove).not.toHaveBeenCalledWith(f.asset.storageKey);
    const projection = source === 'history' ? documentVersionAssetReferences : documentChangeAssetReferences;
    expect(await client.db.select().from(projection).where(eq(projection.assetId, f.id))).toHaveLength(1);
    if (source === 'history') await client.db.delete(documentVersions).where(eq(documentVersions.id, snapshotId));
    else await client.db.delete(documentChanges).where(eq(documentChanges.idempotencyKey, snapshotId));
    expect(await client.db.select().from(projection).where(eq(projection.assetId, f.id))).toHaveLength(0);
    await repository.run(cutoff, 100, true, remove);
    expect(remove).toHaveBeenCalledWith(f.asset.storageKey);
  },
);

it.each([
  { intent: 'completed', lostCommit: false },
  { intent: 'legacy missing', lostCommit: false },
  { intent: 'completed', lostCommit: true },
  { intent: 'legacy missing', lostCommit: true },
  { intent: 'completed', lostCommit: 'rollback' },
  { intent: 'legacy missing', lostCommit: 'rollback' },
])(
  'retains a terminal recovery record after active retirement ($intent, lost commit: $lostCommit)',
  async ({ intent, lostCommit }) => {
    const f = await fixture();
    if (intent === 'completed')
      await client.db.insert(assetUploads).values({
        id: f.id,
        workspaceId: f.workspaceId,
        uploadedBy: f.userId,
        storageKey: f.asset.storageKey,
        filename: f.asset.filename,
        mimeType: f.asset.mimeType,
        expectedSize: f.asset.size,
        createdAt: old,
        expiresAt: cutoff,
        status: 'completed',
      });
    const bytes = new Map([[f.asset.storageKey, Uint8Array.of(1)]]);
    let restore = () => {};
    let result;
    try {
      result = await repository.run(cutoff, 100, true, async key => {
        bytes.delete(key);
        if (key === f.asset.storageKey && lostCommit) {
          const transaction = client.db.transaction.bind(client.db);
          const spy = vi.spyOn(client.db, 'transaction').mockImplementationOnce(async callback => {
            if (lostCommit === 'rollback')
              await transaction(async tx => {
                await callback(tx);
                throw new Error('finalization rolled back');
              });
            await transaction(callback); // Actual COMMIT succeeded, but acknowledgement is lost.

            throw new Error('finalization COMMIT response lost');
          });
          restore = () => spy.mockRestore();
        }
      });
    } finally {
      restore();
    }
    expect(lostCommit ? result.failed : result.deleted).toBe(1);
    if (lostCommit === 'rollback') {
      expect((await client.db.select().from(assets).where(eq(assets.id, f.id)))[0]?.status).toBe('deleting');
      const prior = await client.db.select().from(assetUploads).where(eq(assetUploads.id, f.id));
      if (intent === 'completed') expect(prior[0]?.status).toBe('completed');
      else expect(prior).toHaveLength(0);
      expect(
        (
          await repository.run(cutoff, 100, true, async key => {
            bytes.delete(key);
          })
        ).deleted,
      ).toBe(1);
    }
    expect(await client.db.select().from(assets).where(eq(assets.id, f.id))).toHaveLength(0);
    const [terminal] = await client.db.select().from(assetUploads).where(eq(assetUploads.id, f.id));
    expect(terminal).toMatchObject({
      status: 'cleaning',
      storageKey: f.asset.storageKey,
      claimToken: null,
      claimExpiresAt: null,
    });
    expect(terminal!.nextCleanupAt!.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    // The already-authorized remote PUT materializes after the original active bytes were deleted.
    bytes.set(f.asset.storageKey, Uint8Array.of(1));
    const uploads = new DrizzleAssetUploadRepository(client.db);
    await expect(uploads.claimCompletion(f.actor, f.id)).rejects.toBeInstanceOf(AssetNotFoundError);
    await client.db
      .update(assetUploads)
      .set({ nextCleanupAt: new Date(0) })
      .where(eq(assetUploads.id, f.id));
    const retry = await cleanupUploads({
      uploads,
      execute: true,
      remove: async key => {
        bytes.delete(key);
      },
    });
    expect(retry.count).toBeGreaterThanOrEqual(1);
    expect(bytes.has(f.asset.storageKey)).toBe(false);
    await expect(uploads.claimCompletion(f.actor, f.id)).rejects.toBeInstanceOf(AssetNotFoundError);
    expect(await client.db.select().from(assets).where(eq(assets.id, f.id))).toHaveLength(0);
  },
);
