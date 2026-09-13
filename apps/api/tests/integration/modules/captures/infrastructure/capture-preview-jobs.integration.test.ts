import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import type { ActorContext } from '@dontskb/shared';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { capturePreviewJobs, captures } from '../../../../../src/db/schema';
import { CaptureService } from '../../../../../src/modules/captures/application/capture-service';
import { DrizzleCaptureRepository } from '../../../../../src/modules/captures/infrastructure/drizzle-capture-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';
import { seedWorkspaceOwner } from '../../../../support/integration-seeds';

const preview = {
  title: 'Fetched',
  description: 'Fetched description',
  siteName: 'Site',
  imageUrl: null,
  canonicalUrl: 'https://example.com',
};
describe('capture preview leases and fenced writes', () => {
  // Claiming is intentionally global. An isolated database prevents jobs left
  // by other fixture suites (or parallel processes) from changing these batches.
  const databaseName = `capture_jobs_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(requireIntegrationDatabaseUrl());
  const admin = new Client({ connectionString: databaseUrl.href });
  databaseUrl.pathname = `/${databaseName}`;
  let created = false;
  const client = createDatabaseClient(databaseUrl.href);
  const repo = new DrizzleCaptureRepository(client.db);
  const service = new CaptureService(repo);
  let actor: ActorContext;
  const now = () => new Date(Date.now() + 1000);
  beforeAll(async () => {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    await migrate(client.db, {
      migrationsFolder: fileURLToPath(new URL('../../../../../src/db/migrations/', import.meta.url)),
    });
    actor = await seedWorkspaceOwner(client.db, { member: true });
  });
  afterEach(async () => {
    await client.db.delete(captures).where(eq(captures.workspaceId, actor.workspaceId));
  });
  afterAll(async () => {
    try {
      await client.close();
      if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    } finally {
      await admin.end();
    }
  });
  const create = () =>
    service.create(actor, { clientOperationId: randomUUID(), rawText: 'https://example.com/article', source: 'web' });
  it('reclaims expired leases and rejects old-owner, expired and old-source results', async () => {
    const { captureId } = await create();
    const start = now();
    const [first] = await repo.claimPreviewJobs(randomUUID(), start, 5);
    expect(first).toMatchObject({
      captureId,
      sourceRevision: 1,
      attempts: 1,
      leaseExpiresAt: new Date(start.getTime() + 60000),
    });
    expect(await repo.claimPreviewJobs(randomUUID(), new Date(start.getTime() + 59999), 5)).toHaveLength(0);
    const expired = new Date(start.getTime() + 60001);
    expect(await repo.completePreview(first!, preview, expired)).toBe(false);
    const [second] = await repo.claimPreviewJobs(randomUUID(), expired, 5);
    expect(second).toMatchObject({ captureId, attempts: 2 });
    expect(await repo.completePreview(first!, preview, expired)).toBe(false);
    expect(await repo.completePreview({ ...second!, sourceRevision: 0 }, preview, expired)).toBe(false);
    expect((await service.get(actor, captureId)).previewTitle).toBeNull();
    expect(await repo.completePreview(second!, preview, expired)).toBe(true);
    expect((await service.get(actor, captureId)).previewTitle).toBe('Fetched');
  });
  it('keeps source jobs valid after user edits and updates only preview columns', async () => {
    const { captureId } = await create();
    const start = now();
    const [job] = await repo.claimPreviewJobs(randomUUID(), start, 5);
    await service.update(actor, captureId, { baseRevision: 1, userTitle: 'Mine', note: 'My note' });
    const before = await service.get(actor, captureId);
    expect(await repo.completePreview(job!, preview, start)).toBe(true);
    const after = await service.get(actor, captureId);
    expect(after).toMatchObject({
      revision: 2,
      userTitle: 'Mine',
      note: 'My note',
      rawText: before.rawText,
      sourceUrl: before.sourceUrl,
      updatedAt: before.updatedAt,
      previewStatus: 'ready',
      previewSourceRevision: 1,
    });
  });
  it('fences failures and schedules a retry only once at its available time', async () => {
    await create();
    const start = now();
    const [job] = await repo.claimPreviewJobs(randomUUID(), start, 5);
    const retryAt = new Date(start.getTime() + 60000);
    expect(await repo.failPreview({ ...job!, leaseOwner: randomUUID() }, 'network_error', retryAt, start)).toBe(false);
    expect(await repo.failPreview(job!, 'network_error', retryAt, start)).toBe(true);
    expect(await repo.failPreview(job!, 'network_error', retryAt, start)).toBe(false);
    expect(await repo.claimPreviewJobs(randomUUID(), new Date(retryAt.getTime() - 1), 5)).toHaveLength(0);
    expect(await repo.claimPreviewJobs(randomUUID(), retryAt, 5)).toHaveLength(1);
  });
  it('terminates a trashed pending job and keeps restoration unavailable without retrying', async () => {
    const { captureId } = await create();
    await service.trash(actor, captureId, 1);
    expect(await repo.claimPreviewJobs(randomUUID(), now(), 5)).toHaveLength(0);
    const [job] = await client.db.select().from(capturePreviewJobs).where(eq(capturePreviewJobs.captureId, captureId));
    expect(job).toMatchObject({ status: 'failed', lastErrorCode: 'capture_trashed' });
    await service.restore(actor, captureId, 2);
    expect(await service.get(actor, captureId)).toMatchObject({
      previewStatus: 'unavailable',
      sourceUrl: 'https://example.com/article',
    });
    expect(await repo.claimPreviewJobs(randomUUID(), now(), 5)).toHaveLength(0);
  });
  it.each(['complete', 'fail'])('does not write a %s result to a card trashed during a fetch', async action => {
    const { captureId } = await create();
    const start = now();
    const [job] = await repo.claimPreviewJobs(randomUUID(), start, 5);
    await service.trash(actor, captureId, 1);
    if (action === 'complete') await repo.completePreview(job!, preview, start);
    else await repo.failPreview(job!, 'network_error', new Date(start.getTime() + 60000), start);
    expect(await service.get(actor, captureId)).toMatchObject({
      previewTitle: null,
      previewStatus: 'unavailable',
      revision: 2,
    });
    const [row] = await client.db.select().from(capturePreviewJobs).where(eq(capturePreviewJobs.captureId, captureId));
    expect(row).toMatchObject({ status: 'failed', lastErrorCode: 'capture_trashed' });
  });
  it('caps batches at five and concurrent workers never share a lease', async () => {
    for (let i = 0; i < 12; i++) await create();
    const start = now();
    const batches = await Promise.all([
      repo.claimPreviewJobs(randomUUID(), start, 100),
      repo.claimPreviewJobs(randomUUID(), start, 100),
    ]);
    expect(batches.map(x => x.length)).toEqual([5, 5]);
    expect(new Set(batches.flat().map(x => x.captureId)).size).toBe(10);
  });
});
