import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main as cleanupMain } from '../../../../../src/scripts/cleanup-uploads';
import { LocalAssetStorage } from '../../../../../src/modules/assets/infrastructure/local-asset-storage';
import { randomUUID } from 'node:crypto';
import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import { assets, assetUploads, user, workspaces } from '../../../../../src/db/schema';
import { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import { cleanupUploads } from '../../../../../src/modules/assets/application/cleanup-uploads';
import { DrizzleAssetRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-repository';
import { DrizzleAssetUploadRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-upload-repository';
import { requireIntegrationDatabaseUrl } from '../../../../support/integration-database';

const bytes = new TextEncoder().encode('hello');
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('persistent upload claims', () => {
  const client = createDatabaseClient(requireIntegrationDatabaseUrl());
  const actor = { userId: randomUUID() as UserId, workspaceId: randomUUID() as WorkspaceId } satisfies ActorContext;
  const repository = new DrizzleAssetRepository(client.db);
  const uploads = new DrizzleAssetUploadRepository(client.db);
  const files = new Map<string, Uint8Array>();
  const storage = {
    async put(key: string, value: Uint8Array) {
      files.set(key, value);
    },
    async read(key: string) {
      return files.get(key)!;
    },
    async remove(key: string) {
      files.delete(key);
    },
    direct: {
      async signUpload() {
        return { url: 'https://example.test', headers: {} };
      },
      async signRead() {
        return 'https://example.test';
      },
      async inspect(key: string) {
        const data = files.get(key);
        return data ? { size: data.length, mimeType: 'text/plain', etag: 'immutable' } : null;
      },
      async read(key: string) {
        return files.get(key)!;
      },
      async remove(key: string) {
        files.delete(key);
      },
    },
  };
  const service = new AssetService(repository, storage, { uploads });
  beforeAll(async () => {
    const now = new Date();
    await client.db.insert(user).values({
      id: actor.userId,
      name: 'Upload claims',
      email: `${actor.userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db
      .insert(workspaces)
      .values({ id: actor.workspaceId, name: 'Upload claims', createdAt: now, updatedAt: now });
  });
  afterAll(async () => {
    await client.db.delete(assetUploads).where(eq(assetUploads.workspaceId, actor.workspaceId));
    await client.db.delete(assets).where(eq(assets.workspaceId, actor.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
    await client.db.delete(user).where(eq(user.id, actor.userId));
    await client.close();
  });
  async function row(id: string) {
    return (await client.db.select().from(assetUploads).where(eq(assetUploads.id, id)))[0]!;
  }
  async function initiate() {
    const grant = await service.initiateUpload(actor, {
      filename: 'hello.txt',
      mimeType: 'text/plain',
      size: bytes.length,
    });
    const intent = await row(grant.assetId);
    files.set(intent.storageKey, bytes);
    return intent;
  }
  async function expire(id: string) {
    await client.db
      .update(assetUploads)
      .set({ expiresAt: new Date(Date.now() - 120_000) })
      .where(eq(assetUploads.id, id));
  }
  async function assertUnlocked(id: string) {
    await client.db.transaction(async tx => {
      await tx.execute(sql`set local lock_timeout = '200ms'`);
      await tx.select().from(assetUploads).where(eq(assetUploads.id, id)).for('update');
    });
  }
  it('registers multipart before PUT and retains discovery after activation failure', async () => {
    let id = '';
    const failed = new AssetService(
      repository,
      {
        ...storage,
        async put(key, value) {
          const rows = await client.db.select().from(assetUploads).where(eq(assetUploads.storageKey, key));
          expect(rows).toHaveLength(1);
          id = rows[0]!.id;
          files.set(key, value);
          throw new Error('response lost after PUT');
        },
      },
      { uploads },
    );
    await expect(failed.upload(actor, { filename: 'hello.txt', mimeType: 'text/plain', bytes })).rejects.toThrow(
      'response lost after PUT',
    );
    expect((await row(id)).storageKey).toBeTruthy();
    await expire(id);
    const result = await cleanupUploads({
      uploads: new DrizzleAssetUploadRepository(client.db),
      remove: storage.remove,
      execute: true,
    });
    expect(result.count).toBeGreaterThanOrEqual(1);
    expect(files.has((await row(id)).storageKey)).toBe(false);
  });
  it('does not hold a row lock while reading object bytes', async () => {
    const intent = await initiate();
    const started = deferred();
    const release = deferred();
    const slow = new AssetService(
      repository,
      {
        ...storage,
        direct: {
          ...storage.direct,
          async read(key) {
            started.resolve();
            await release.promise;
            return files.get(key)!;
          },
        },
      },
      { uploads },
    );
    const completing = slow.completeUpload(actor, intent.id);
    await started.promise;
    try {
      await assertUnlocked(intent.id);
    } finally {
      release.resolve();
      await completing;
    }
  });
  it('does not hold a row lock during DELETE and retains a terminal intent for a late PUT', async () => {
    const intent = await initiate();
    await expire(intent.id);
    const started = deferred();
    const release = deferred();
    const cleaning = cleanupUploads({
      uploads,
      execute: true,
      remove: async key => {
        if (key === intent.storageKey) {
          started.resolve();
          await release.promise;
        }
        await storage.remove(key);
      },
    });
    await started.promise;
    try {
      await assertUnlocked(intent.id);
    } finally {
      release.resolve();
      await cleaning;
    }
    expect((await row(intent.id)).status).toBe('cleaning');
    files.set(intent.storageKey, bytes); // A PUT accepted earlier completes after DELETE.
    await client.db.execute(
      sql`update asset_uploads set next_cleanup_at = now() - interval '1 second' where id = ${intent.id}`,
    );
    await cleanupUploads({ uploads, execute: true, remove: storage.remove });
    expect(files.has(intent.storageKey)).toBe(false);
    await expect(service.completeUpload(actor, intent.id)).rejects.toThrow();
    expect(await repository.findById(actor.workspaceId, intent.id)).toBeNull();
  });
  it('keeps active bytes when activation committed but its response was lost', async () => {
    const activate = uploads.activate.bind(uploads);
    const spy = vi.spyOn(uploads, 'activate').mockImplementationOnce(async (...args) => {
      await activate(...args);
      throw new Error('COMMIT response lost');
    });
    try {
      await expect(service.upload(actor, { filename: 'hello.txt', mimeType: 'text/plain', bytes })).rejects.toThrow(
        'COMMIT response lost',
      );
      const claim = spy.mock.calls[0]![1];
      expect((await row(claim.upload.id)).status).toBe('completed');
      await expire(claim.upload.id);
      await cleanupUploads({ uploads, remove: storage.remove, execute: true });
      const confirmed = await service.completeUpload(actor, claim.upload.id);
      expect(confirmed.id).toBe(claim.upload.id);
      expect(files.get(claim.upload.storageKey)).toEqual(bytes);
    } finally {
      spy.mockRestore();
    }
  });
  it('recovers an uncommitted activation after restart without removing bytes immediately', async () => {
    const spy = vi.spyOn(uploads, 'activate').mockRejectedValueOnce(new Error('database offline'));
    try {
      await expect(service.upload(actor, { filename: 'hello.txt', mimeType: 'text/plain', bytes })).rejects.toThrow(
        'database offline',
      );
      const claim = spy.mock.calls[0]![1];
      expect(files.get(claim.upload.storageKey)).toEqual(bytes);
      await client.db.execute(
        sql`update asset_uploads set expires_at = now() - interval '2 minutes', claim_expires_at = now() - interval '1 second' where id = ${claim.upload.id}`,
      );
      const restarted = new DrizzleAssetUploadRepository(client.db);
      await cleanupUploads({ uploads: restarted, remove: storage.remove, execute: true });
      expect(files.has(claim.upload.storageKey)).toBe(false);
      expect((await row(claim.upload.id)).status).toBe('cleaning');
    } finally {
      spy.mockRestore();
    }
  });
  it('rolls back completed state when activation rejects mismatched metadata', async () => {
    const intent = await initiate();
    const claimed = await uploads.claimCompletion(actor, intent.id);
    if (claimed.kind !== 'claimed') throw new Error('Expected claim');
    await expect(
      uploads.activate(actor, claimed.claim, {
        ...claimed.claim.upload,
        size: bytes.length + 1,
        sha256: 'a'.repeat(64),
        status: 'active',
      }),
    ).rejects.toThrow();
    expect((await row(intent.id)).status).toBe('completing');
    expect((await row(intent.id)).claimToken).toBe(claimed.claim.token);
    expect(await repository.findById(actor.workspaceId, intent.id)).toBeNull();
    await uploads.releaseCompletion(actor, claimed.claim);
    expect((await service.completeUpload(actor, intent.id)).id).toBe(intent.id);
  });
  it('does not hand a live completion claim to a second owner of the request', async () => {
    const intent = await initiate();
    const first = await uploads.claimCompletion(actor, intent.id);
    expect(first.kind).toBe('claimed');
    expect((await uploads.claimCompletion(actor, intent.id)).kind).toBe('busy');
    if (first.kind === 'claimed') await uploads.releaseCompletion(actor, first.claim);
    await expire(intent.id);
    await expect(uploads.claimCompletion(actor, intent.id)).rejects.toThrow('expired');
    await cleanupUploads({ uploads, execute: true, remove: storage.remove });
  });
  it('fences expired completion tokens after a new claimant activates', async () => {
    const intent = await initiate();
    const old = await uploads.claimCompletion(actor, intent.id);
    if (old.kind !== 'claimed') throw new Error('Expected claim');
    await client.db.execute(
      sql`update asset_uploads set claim_expires_at = now() - interval '1 second' where id = ${intent.id}`,
    );
    const recovered = await service.completeUpload(actor, intent.id);
    const asset = (await repository.findById(actor.workspaceId, intent.id))!;
    await expect(uploads.activate(actor, old.claim, asset)).rejects.toThrow();
    await uploads.releaseCompletion(actor, old.claim);
    expect((await row(intent.id)).status).toBe('completed');
    expect(files.get(intent.storageKey)).toEqual(bytes);
    expect(recovered.id).toBe(intent.id);
  });
  it('never reactivates a cleaning key while an expired DELETE worker resumes', async () => {
    const intent = await initiate();
    await expire(intent.id);
    const old = await uploads.claimCleanup(new Date());
    expect(old?.upload.id).toBe(intent.id);
    await client.db.execute(
      sql`update asset_uploads set claim_expires_at = now() - interval '1 second' where id = ${intent.id}`,
    );
    const current = await uploads.claimCleanup(new Date());
    expect(current?.upload.id).toBe(intent.id);
    await expect(service.completeUpload(actor, intent.id)).rejects.toThrow();
    await storage.remove(old!.upload.storageKey);
    expect(await uploads.finishCleanup(old!, true)).toBe(false);
    expect((await row(intent.id)).claimToken).toBe(current!.token);
    await storage.remove(current!.upload.storageKey);
    expect(await uploads.finishCleanup(current!, true)).toBe(true);
    expect(await repository.findById(actor.workspaceId, intent.id)).toBeNull();
  });
  it('recovers a multipart PUT that resumes after its claim expires and cleanup deletes', async () => {
    const started = deferred();
    const release = deferred();
    let id = '';
    let key = '';
    const slow = new AssetService(
      repository,
      {
        ...storage,
        async put(storageKey, value) {
          key = storageKey;
          id = (await client.db.select().from(assetUploads).where(eq(assetUploads.storageKey, key)))[0]!.id;
          started.resolve();
          await release.promise;
          files.set(key, value);
        },
      },
      { uploads },
    );
    const writing = slow.upload(actor, { filename: 'hello.txt', mimeType: 'text/plain', bytes }).catch(error => error);
    await started.promise;
    await client.db.execute(
      sql`update asset_uploads set expires_at = now() - interval '2 minutes', claim_expires_at = now() - interval '1 second' where id = ${id}`,
    );
    await cleanupUploads({ uploads, execute: true, remove: storage.remove });
    release.resolve();
    expect(await writing).toBeInstanceOf(Error);
    expect(files.get(key)).toEqual(bytes);
    expect((await row(id)).status).toBe('cleaning');
    await client.db.execute(
      sql`update asset_uploads set next_cleanup_at = now() - interval '1 second' where id = ${id}`,
    );
    await cleanupUploads({ uploads, execute: true, remove: storage.remove });
    expect(files.has(key)).toBe(false);
    expect(await repository.findById(actor.workspaceId, id)).toBeNull();
  });
  it('keeps retryable cleanup state when the final database acknowledgement is lost', async () => {
    const intent = await initiate();
    await expire(intent.id);
    const spy = vi.spyOn(uploads, 'finishCleanup').mockRejectedValueOnce(new Error('database offline'));
    try {
      const result = await cleanupUploads({ uploads, execute: true, remove: storage.remove });
      expect(result.failed).toBe(1);
      expect(files.has(intent.storageKey)).toBe(false);
      expect((await row(intent.id)).status).toBe('cleaning');
    } finally {
      spy.mockRestore();
    }
    await client.db.execute(
      sql`update asset_uploads set claim_expires_at = now() - interval '1 second' where id = ${intent.id}`,
    );
    expect((await cleanupUploads({ uploads, execute: true, remove: storage.remove })).count).toBe(1);
  });
  it('runs the local cleanup command with readonly preview and exact-key recovery', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'asset-claims-'));
    const local = new LocalAssetStorage(directory);
    const localService = new AssetService(repository, local, { uploads });
    const grant = await initiate(); // Persist the same lifecycle row, but place this object on local storage.
    await local.put(grant.storageKey, bytes);
    await expire(grant.id);
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const environment = {
      DATABASE_URL: requireIntegrationDatabaseUrl(),
      ASSET_STORAGE_DRIVER: 'local',
      ASSET_STORAGE_PATH: directory,
    };
    try {
      await cleanupMain(['--dry-run'], environment);
      expect(await local.read(grant.storageKey)).toEqual(bytes);
      await cleanupMain(['--execute'], environment);
      await expect(local.read(grant.storageKey)).rejects.toThrow();
      expect((await row(grant.id)).status).toBe('cleaning');
      const uploaded = await localService.upload(actor, { filename: 'local.txt', mimeType: 'text/plain', bytes });
      expect((await localService.download(actor, uploaded.id)).bytes).toEqual(bytes);
      expect((await row(uploaded.id)).status).toBe('completed');
    } finally {
      output.mockRestore();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
