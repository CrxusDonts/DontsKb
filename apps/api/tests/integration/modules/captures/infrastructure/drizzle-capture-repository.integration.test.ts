import { randomBytes, randomUUID } from 'node:crypto';
import type { ActorContext } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assets,
  captureAssetReferences,
  capturePreviewJobs,
  captures,
  user,
  workspaceMembers,
  workspaces,
} from '../../../../../src/db/schema';
import {
  CaptureAccessDeniedError,
  CaptureAssetNotFoundError,
  CaptureNotFoundError,
  CaptureOperationConflictError,
  CaptureRevisionConflictError,
  CaptureService,
} from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

describe('DrizzleCaptureRepository', () => {
  const client = createDatabaseClient(requireIntegrationDatabaseUrl());
  const repository = new DrizzleCaptureRepository(client.db);
  const service = new CaptureService(repository);
  let actor: ActorContext;
  let other: ActorContext;
  let assetId: string;
  beforeAll(async () => {
    actor = await seedWorkspaceOwner(client.db, { member: true });
    other = await seedWorkspaceOwner(client.db, { member: true });
    assetId = randomUUID();
    await client.db.insert(assets).values({
      id: assetId,
      workspaceId: actor.workspaceId,
      uploadedBy: actor.userId,
      filename: 'image.png',
      mimeType: 'image/png',
      size: 10,
      sha256: 'a'.repeat(64),
      storageKey: `test/${assetId}`,
      status: 'active',
      createdAt: new Date(),
    });
  });
  afterAll(async () => {
    for (const owner of [actor, other]) {
      if (!owner) continue;
      await client.db.delete(captures).where(eq(captures.workspaceId, owner.workspaceId));
      await client.db.delete(assets).where(eq(assets.workspaceId, owner.workspaceId));
      await client.db.delete(workspaces).where(eq(workspaces.id, owner.workspaceId));
      await client.db.delete(user).where(eq(user.id, owner.userId));
    }
    await client.close();
  });
  const input = () => ({
    clientOperationId: randomUUID(),
    rawText: `https://example.test/${randomUUID()}`,
    source: 'web' as const,
  });
  it('atomically saves capture, content asset references and pending preview job once under concurrency', async () => {
    const request = { ...input(), assetIds: [assetId] };
    const results = await Promise.all(Array.from({ length: 8 }, () => service.createWithOutcome(actor, request)));
    expect(results.filter(r => r.created)).toHaveLength(1);
    for (const result of results) expect(result.receipt).toEqual(results[0]?.receipt);
    const id = results[0]!.receipt.captureId;
    expect(
      await client.db.select().from(captureAssetReferences).where(eq(captureAssetReferences.captureId, id)),
    ).toHaveLength(1);
    expect(await client.db.select().from(capturePreviewJobs).where(eq(capturePreviewJobs.captureId, id))).toEqual([
      expect.objectContaining({ status: 'pending', sourceRevision: 1, attempts: 0 }),
    ]);
    const [saved] = await client.db.select().from(captures).where(eq(captures.id, id));
    expect(saved?.createResponse).toEqual(results[0]?.receipt);
    expect(saved?.requestHash).toMatch(/^[a-f0-9]{64}$/);
  });
  it('conflicts on concurrent operation id reuse with different content', async () => {
    const request = input();
    const results = await Promise.allSettled([
      service.create(actor, request),
      service.create(actor, { ...request, note: 'different' }),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({
      reason: expect.any(CaptureOperationConflictError),
    });
  });
  it('replays persisted receipt after content, preview and duplicate URL state changes', async () => {
    const request = input();
    const first = await service.create(actor, request);
    await service.update(actor, first.captureId, { baseRevision: 1, userTitle: 'My title' });
    await client.db
      .update(captures)
      .set({ previewStatus: 'ready', previewTitle: 'Fetched' })
      .where(eq(captures.id, first.captureId));
    const second = await service.create(actor, { ...request, clientOperationId: randomUUID() });
    expect(second.duplicateUrl).toBe(true);
    expect(
      (await service.update(actor, second.captureId, { baseRevision: 1, note: 'duplicate note' })).duplicateUrl,
    ).toBe(true);
    await service.trash(actor, first.captureId, 2);
    expect(await service.create(actor, request)).toEqual(first);
    expect(first).toMatchObject({ revision: 1, previewStatus: 'pending', duplicateUrl: false });
  });
  it('rolls back capture and job if an asset is missing, foreign or inactive', async () => {
    for (const [owner, id] of [
      [actor, randomUUID()],
      [other, assetId],
    ] as const) {
      const request = { ...input(), assetIds: [id] };
      await expect(service.create(owner, request)).rejects.toThrow(CaptureAssetNotFoundError);
      expect(
        await repository.findByClientOperationId(owner.workspaceId, owner.userId, request.clientOperationId),
      ).toBeNull();
    }
    await client.db.update(assets).set({ status: 'deleting' }).where(eq(assets.id, assetId));
    await expect(service.create(actor, { ...input(), assetIds: [assetId] })).rejects.toThrow(CaptureAssetNotFoundError);
    await client.db.update(assets).set({ status: 'active' }).where(eq(assets.id, assetId));
  });
  it('allows exactly one concurrent CAS update and preserves relations on trash/restore', async () => {
    const receipt = await service.create(actor, { ...input(), assetIds: [assetId] });
    const results = await Promise.allSettled(
      ['a', 'b'].map(userTitle => service.update(actor, receipt.captureId, { baseRevision: 1, userTitle })),
    );
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({
      reason: expect.any(CaptureRevisionConflictError),
    });
    await service.trash(actor, receipt.captureId, 2);
    await service.restore(actor, receipt.captureId, 3);
    expect(await service.get(actor, receipt.captureId)).toMatchObject({
      revision: 4,
      trashedAt: null,
      assetIds: [assetId],
    });
  });
  it('does not disclose or mutate foreign cards and rejects membership removal', async () => {
    const receipt = await service.create(actor, input());
    await expect(service.get(other, receipt.captureId)).rejects.toThrow(CaptureNotFoundError);
    await expect(service.update(other, receipt.captureId, { baseRevision: 1, note: 'foreign' })).rejects.toThrow(
      CaptureNotFoundError,
    );
    await expect(service.trash(other, receipt.captureId, 1)).rejects.toThrow(CaptureNotFoundError);
    await client.db
      .delete(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, other.workspaceId), eq(workspaceMembers.userId, other.userId)));
    await expect(service.create(other, input())).rejects.toThrow(CaptureAccessDeniedError);
    await client.db
      .insert(workspaceMembers)
      .values({ workspaceId: other.workspaceId, userId: other.userId, createdAt: new Date() });
  });
  it('saves high-entropy in-limit 4KB URLs and finds exact duplicates', async () => {
    const sourceUrl = `https://example.test/${randomBytes(3000).toString('base64url')}`;
    expect(sourceUrl.length).toBeGreaterThan(4000);
    expect(sourceUrl.length).toBeLessThanOrEqual(4096);
    const first = await service.create(actor, { ...input(), rawText: sourceUrl, sourceUrl });
    const second = await service.create(actor, { ...input(), rawText: sourceUrl, sourceUrl });
    expect(first.duplicateUrl).toBe(false);
    expect(second.duplicateUrl).toBe(true);
    expect(second.captureId).not.toBe(first.captureId);
    expect((await service.get(actor, first.captureId)).sourceUrl).toBe(sourceUrl);
    const different = `${sourceUrl}A`;
    expect((await service.create(actor, { ...input(), rawText: different, sourceUrl: different })).duplicateUrl).toBe(
      false,
    );
  });
  it('finds stored Chinese punctuation using the identical literal query', async () => {
    const receipt = await service.create(actor, { ...input(), rawText: '进度：完成' });
    const page = await service.list(actor, { query: '  进度：完成  ' });
    expect(page.items.map(capture => capture.id)).toEqual([receipt.captureId]);
  });
  it('paginates ties deterministically and filters query, kind, source and trash', async () => {
    const marker = randomUUID();
    const receipts = [];
    for (let index = 0; index < 4; index++)
      receipts.push(await service.create(actor, { ...input(), rawText: `${marker} ${index}`, source: 'cli' }));
    await client.db
      .update(captures)
      .set({ createdAt: new Date('2026-09-01T00:00:00Z') })
      .where(eq(captures.source, 'cli'));
    const first = await service.list(actor, { query: marker, kind: 'note', source: 'cli', limit: 2 });
    const second = await service.list(actor, {
      query: marker,
      kind: 'note',
      source: 'cli',
      limit: 2,
      cursor: first.nextCursor!,
    });
    expect(new Set([...first.items, ...second.items].map(c => c.id)).size).toBe(4);
    expect(second.nextCursor).toBeNull();
    await service.trash(actor, receipts[0]!.captureId, 1);
    expect((await service.list(actor, { query: marker })).items).toHaveLength(3);
    expect((await service.list(actor, { query: marker, trashed: true })).items).toHaveLength(1);
    expect((await service.list(other, { query: marker })).items).toHaveLength(0);
    expect((await service.list(actor, { query: '%' })).items).toHaveLength(0);
  });
});
