import { cleanupUploads } from '../../../../../src/modules/assets/application/cleanup-uploads';
import { createAssetStorageKey, isAssetStorageKey } from '../../../../../src/modules/assets/domain/asset-storage-key';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  ASSET_REPOSITORY,
  ASSET_STORAGE,
  ASSET_UPLOAD_REPOSITORY,
  AssetsModule,
} from '../../../../../src/modules/assets/assets.module';
import { ACTOR_CONTEXT } from '../../../../../src/modules/identity/identity.tokens';
import { randomUUID } from 'node:crypto';
import { CURRENT_CONTENT_SCHEMA_VERSION } from '@dontskb/editor';
import type { ActorContext, UserId, WorkspaceId } from '@dontskb/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../../../src/db/client';
import {
  assetUploads,
  assets,
  documentAssetReferences,
  documents,
  user,
  workspaces,
} from '../../../../../src/db/schema';
import { AssetService } from '../../../../../src/modules/assets/application/asset-service';
import { AssetNotFoundError, InvalidAssetContentError } from '../../../../../src/modules/assets/domain/asset';
import { DrizzleAssetRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-repository';
import { DrizzleAssetUploadRepository } from '../../../../../src/modules/assets/infrastructure/drizzle-asset-upload-repository';
import { parseAssetStorageConfig } from '../../../../../src/modules/assets/infrastructure/asset-storage-config';
import { S3AssetStorage } from '../../../../../src/modules/assets/infrastructure/s3-asset-storage';
import { listenTestHttpApp } from '../../../../support/http-testing';

// Only opt in when the root database entrypoint AND an actual S3 environment are configured.
const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.ASSET_STORAGE_DRIVER === 's3');
const suite = enabled ? describe : describe.skip;
const bytes = new TextEncoder().encode('hello');
async function safeFetch(url: string, init?: RequestInit) {
  try {
    return await fetch(url, { ...init, credentials: 'omit', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new Error('Local S3 HTTP request failed.');
  }
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

suite('actual S3 signatures and PostgreSQL upload lifecycle', () => {
  let client: ReturnType<typeof createDatabaseClient>;
  let storage: S3AssetStorage;
  let repository: DrizzleAssetRepository;
  let uploads: DrizzleAssetUploadRepository;
  let service: AssetService;
  let app: INestApplication;
  const actor = { userId: randomUUID() as UserId, workspaceId: randomUUID() as WorkspaceId } satisfies ActorContext;
  const keys = new Set<string>();

  beforeAll(async () => {
    if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL)
      throw new Error('Use the root test-database entrypoint.');
    const config = parseAssetStorageConfig(process.env);
    if (config.driver !== 's3') throw new Error('S3 integration configuration is required.');
    storage = new S3AssetStorage({
      ...config,
      prefix: `${config.prefix ? `${config.prefix}/` : ''}lifecycle-${randomUUID()}`,
    });
    client = createDatabaseClient(process.env.TEST_DATABASE_URL!);
    repository = new DrizzleAssetRepository(client.db);
    uploads = new DrizzleAssetUploadRepository(client.db);
    service = new AssetService(repository, storage, { uploads });
    const module = await Test.createTestingModule({ imports: [AssetsModule] })
      .overrideProvider(ASSET_REPOSITORY)
      .useValue(repository)
      .overrideProvider(ASSET_STORAGE)
      .useValue(storage)
      .overrideProvider(ASSET_UPLOAD_REPOSITORY)
      .useValue(uploads)
      .overrideProvider(ACTOR_CONTEXT)
      .useValue(actor)
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await listenTestHttpApp(app);
    const now = new Date();
    await client.db.insert(user).values({
      id: actor.userId,
      name: 'S3 test',
      email: `${actor.userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await client.db
      .insert(workspaces)
      .values({ id: actor.workspaceId, name: 'S3 isolated test', createdAt: now, updatedAt: now });
  });
  afterAll(async () => {
    if (!client) return;
    for (const key of keys) await storage.remove(key);
    await client.db.delete(assetUploads).where(eq(assetUploads.workspaceId, actor.workspaceId));
    await client.db.delete(assets).where(eq(assets.workspaceId, actor.workspaceId));
    await client.db.delete(workspaces).where(eq(workspaces.id, actor.workspaceId));
    await client.db.delete(user).where(eq(user.id, actor.userId));
    await app?.close();
    storage.close();
    await client.close();
  });
  async function initiate(input = { filename: 'hello.txt', mimeType: 'text/plain', size: bytes.length }) {
    const grant = await service.initiateUpload(actor, input);
    const [row] = await client.db.select().from(assetUploads).where(eq(assetUploads.id, grant.assetId));
    if (!row) throw new Error('Upload intent was not persisted.');
    keys.add(row.storageKey);
    expect(isAssetStorageKey(row.storageKey)).toBe(true);
    expect(row.storageKey).toContain(
      `/assets/${row.createdAt.toISOString().slice(0, 10).replaceAll('-', '/')}/${row.id}/original.`,
    );
    return { grant, row };
  }
  async function put(grant: Awaited<ReturnType<AssetService['initiateUpload']>>, body: Uint8Array = bytes) {
    const response = await safeFetch(grant.uploadUrl, {
      method: grant.method,
      headers: grant.headers,
      body: Buffer.from(body),
    });
    expect(response.status).toBe(200);
    await response.arrayBuffer();
  }

  it('uses AWS SDK grants with signed required headers, nonempty raw bytes, immutable PUT and exact GET', async () => {
    const { grant } = await initiate();
    const params = new URL(grant.uploadUrl).searchParams;
    const signedHeaders = (params.get('X-Amz-SignedHeaders') ?? '').split(';');
    expect(signedHeaders.includes('content-type')).toBe(true);
    expect(signedHeaders.includes('if-none-match')).toBe(true);
    expect(Number(params.get('X-Amz-Expires'))).toBe(600);
    expect([...params.keys()].some(key => key.toLowerCase().startsWith('x-amz-checksum-'))).toBe(false);
    for (const headers of [
      { 'Content-Type': 'text/plain' },
      { ...grant.headers, 'If-None-Match': 'wrong' },
      { ...grant.headers, 'Content-Type': 'application/json' },
      { 'If-None-Match': '*' },
    ]) {
      const rejected = await safeFetch(grant.uploadUrl, { method: 'PUT', headers, body: Buffer.from(bytes) });
      expect([400, 403].includes(rejected.status)).toBe(true);
      const code = (await rejected.text()).match(/<Code>([A-Za-z]+)<\/Code>/)?.[1];
      expect(['AccessDenied', 'SignatureDoesNotMatch', 'InvalidRequest'].includes(code ?? '')).toBe(true);
    }
    await put(grant);
    const overwrite = await safeFetch(grant.uploadUrl, {
      method: 'PUT',
      headers: grant.headers,
      body: Buffer.from('other'),
    });
    expect(overwrite.status).toBe(412);
    await overwrite.arrayBuffer();
    const first = await service.completeUpload(actor, grant.assetId);
    expect(first.sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    const access = await service.access(actor, [first.id, first.id]);
    expect(access.assets.length).toBe(1);
    expect(new URL(access.assets[0]!.url).searchParams.get('X-Amz-Expires')).toBe('86400');
    const read = await safeFetch(access.assets[0]!.url);
    expect(read.status).toBe(200);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(bytes);
    expect((await service.download(actor, first.id)).bytes).toEqual(bytes);
    await expect(service.completeUpload(actor, first.id)).resolves.toEqual(first);
  });

  it('exposes direct HTTP grants, completion and access while retaining multipart clients', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/assets/config')
      .expect(200)
      .expect('cache-control', 'no-store')
      .expect(({ body }) => expect(body.directUpload).toBe(true));
    const initiated = await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .send({ filename: 'hello.txt', mimeType: 'text/plain', size: bytes.length });
    expect(initiated.status).toBe(201);
    expect(initiated.headers['cache-control']).toBe('no-store');
    const grant = initiated.body as Awaited<ReturnType<AssetService['initiateUpload']>>;
    const [row] = await client.db.select().from(assetUploads).where(eq(assetUploads.id, grant.assetId));
    keys.add(row!.storageKey);
    await put(grant);
    const completed = await request(app.getHttpServer())
      .post(`/api/v1/assets/uploads/${grant.assetId}/complete`)
      .expect(200)
      .expect('cache-control', 'no-store');
    expect(completed.body.sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
    const access = await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .send({ assetIds: [grant.assetId] });
    expect(access.status).toBe(200);
    expect(access.headers['cache-control']).toBe('no-store');
    const response = await safeFetch(access.body.assets[0].url);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    const multipart = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', Buffer.from(bytes), { filename: 'legacy.txt', contentType: 'text/plain' })
      .expect(201);
    const legacy = await repository.findById(actor.workspaceId, multipart.body.id);
    keys.add(legacy!.storageKey);
    expect((await service.download(actor, multipart.body.id)).bytes).toEqual(bytes);
  });

  it('rejects expired signed PUT and GET requests at the actual S3 server', async () => {
    const key = createAssetStorageKey({
      workspaceId: actor.workspaceId,
      assetId: randomUUID(),
      createdAt: new Date(),
      mimeType: 'text/plain',
    });
    keys.add(key);
    await storage.put(key, bytes, 'text/plain');
    const old = new Date(Date.now() - 120_000);
    const expiry = new Date(old.getTime() + 60_000);
    const get = await safeFetch(await storage.signRead(key, expiry, old));
    expect(get.status).toBe(403);
    await get.arrayBuffer();
    const upload = await storage.signUpload(key, 'text/plain', expiry, old);
    const response = await safeFetch(upload.url, { method: 'PUT', headers: upload.headers, body: Buffer.from(bytes) });
    expect(response.status).toBe(403);
    await response.arrayBuffer();
  });

  it('keeps missing, foreign, wrong-size, wrong-content and wrong-MIME uploads inactive', async () => {
    const { grant, row } = await initiate();
    await expect(service.completeUpload(actor, randomUUID())).rejects.toBeInstanceOf(AssetNotFoundError);
    await expect(
      service.completeUpload({ ...actor, workspaceId: randomUUID() as WorkspaceId }, grant.assetId),
    ).rejects.toBeInstanceOf(AssetNotFoundError);
    await expect(
      service.completeUpload({ ...actor, userId: randomUUID() as UserId }, grant.assetId),
    ).rejects.toBeInstanceOf(AssetNotFoundError);
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    await expect(service.access(actor, [grant.assetId])).rejects.toBeInstanceOf(AssetNotFoundError);
    await storage.put(row.storageKey, new TextEncoder().encode('incorrect-size'), 'text/plain');
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    for (const [filename, mimeType, content] of [
      ['fake.png', 'image/png', bytes],
      ['fake.json', 'application/json', bytes],
      ['bad.txt', 'text/plain', Uint8Array.of(255, 255, 255, 255, 255)],
    ] as const) {
      const invalid = await initiate({ filename, mimeType, size: content.length });
      await put(invalid.grant, content);
      await expect(service.completeUpload(actor, invalid.grant.assetId)).rejects.toBeInstanceOf(
        InvalidAssetContentError,
      );
      await expect(repository.findById(actor.workspaceId, invalid.grant.assetId)).resolves.toBeNull();
    }
    const wrongMime = await initiate();
    await storage.put(wrongMime.row.storageKey, bytes, 'application/json');
    await expect(service.completeUpload(actor, wrongMime.grant.assetId)).rejects.toBeInstanceOf(
      InvalidAssetContentError,
    );
    await expect(repository.findById(actor.workspaceId, grant.assetId)).resolves.toBeNull();
  });

  it('rejects document references to pending assets and accepts the same ID only after completion', async () => {
    const { grant } = await initiate();
    const id = randomUUID();
    const now = new Date();
    await client.db.insert(documents).values({
      id,
      workspaceId: actor.workspaceId,
      title: 'Pending asset reference',
      content: { type: 'doc', content: [] },
      contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    try {
      const reference = {
        workspaceId: actor.workspaceId,
        documentId: id,
        assetId: grant.assetId,
        blockId: randomUUID(),
        createdAt: now,
      };
      await expect(client.db.insert(documentAssetReferences).values(reference)).rejects.toMatchObject({
        cause: { code: '23503', constraint: 'document_asset_references_asset_workspace_fk' },
      });
      await put(grant);
      await service.completeUpload(actor, grant.assetId);
      await client.db.insert(documentAssetReferences).values(reference);
      expect(
        (await client.db.select().from(documentAssetReferences).where(eq(documentAssetReferences.documentId, id)))
          .length,
      ).toBe(1);
    } finally {
      await client.db.delete(documents).where(eq(documents.id, id));
    }
  });

  it('serializes concurrent completions after a validation claim is released', async () => {
    const { grant } = await initiate();
    await put(grant);
    const claim = await uploads.claimCompletion(actor, grant.assetId);
    if (claim.kind !== 'claimed') throw new Error('Expected claim');
    await uploads.releaseCompletion(actor, claim.claim);
    const completed = await Promise.all(Array.from({ length: 5 }, () => service.completeUpload(actor, grant.assetId)));
    for (const value of completed) expect(value).toEqual(completed[0]);
    const rows = await client.db
      .select()
      .from(assets)
      .where(and(eq(assets.id, grant.assetId), eq(assets.workspaceId, actor.workspaceId)));
    expect(rows.length).toBe(1);
    await expect(repository.findById(randomUUID() as WorkspaceId, grant.assetId)).resolves.toBeNull();
    await expect(
      service.access({ ...actor, workspaceId: randomUUID() as WorkspaceId }, [grant.assetId]),
    ).rejects.toBeInstanceOf(AssetNotFoundError);
  });

  it('lets a completion holding a live claim finish while cleanup skips it', async () => {
    const { grant, row } = await initiate();
    await put(grant);
    const started = deferred();
    const release = deferred();
    const concurrentService = new AssetService(
      repository,
      {
        remove: storage.remove.bind(storage),
        put: storage.put.bind(storage),
        read: storage.read.bind(storage),
        direct: {
          signUpload: storage.signUpload.bind(storage),
          signRead: storage.signRead.bind(storage),
          inspect: storage.inspect.bind(storage),
          remove: storage.remove.bind(storage),
          async read(key, etag) {
            started.resolve();
            await release.promise;
            return storage.read(key, etag);
          },
        },
      },
      { uploads },
    );
    const completing = concurrentService.completeUpload(actor, grant.assetId);
    await started.promise;
    const selected: string[] = [];
    try {
      await cleanupUploads({
        uploads,
        execute: true,
        now: new Date(Date.now() + 3660_000),
        remove: async key => {
          selected.push(key);
        },
      });
      expect(selected.includes(row.storageKey)).toBe(false);
    } finally {
      release.resolve();
    }
    const result = await completing;
    // Other intentionally-invalid pending cases may be selected; this object's key is skipped.
    expect(result.id).toBe(grant.assetId);
    expect((await service.download(actor, result.id)).bytes).toEqual(bytes);
    const activeKey = (await repository.findById(actor.workspaceId, result.id))!.storageKey;
    let activeDeleted = false;
    await cleanupUploads({
      uploads,
      execute: true,
      now: new Date(Date.now() + 3660_000),
      remove: async key => {
        if (key === activeKey) activeDeleted = true;
      },
    });
    expect(activeDeleted).toBe(false);
  });

  it('enforces expiry grace and retries cleanup after a post-delete failure', async () => {
    const { grant, row } = await initiate();
    await put(grant);
    const expiry = new Date(Date.now() - 10_000);
    await client.db.update(assetUploads).set({ expiresAt: expiry }).where(eq(assetUploads.id, grant.assetId));
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(InvalidAssetContentError);
    expect((await service.cleanupExpiredUploads()).count).toBe(0);
    expect((await storage.inspect(row.storageKey))?.size).toBe(bytes.length);
    await client.db
      .update(assetUploads)
      .set({ expiresAt: new Date(Date.now() - 120_000) })
      .where(eq(assetUploads.id, grant.assetId));
    const failed = await cleanupUploads({
      uploads,
      execute: true,
      remove: async key => {
        await storage.remove(key);
        throw new Error('simulated post-delete failure');
      },
    });
    expect(failed.failed).toBe(1);
    await client.db
      .update(assetUploads)
      .set({ nextCleanupAt: new Date(0) })
      .where(eq(assetUploads.id, grant.assetId));
    expect((await client.db.select().from(assetUploads).where(eq(assetUploads.id, grant.assetId))).length).toBe(1);
    expect((await service.cleanupExpiredUploads()).count).toBe(1);
    expect(await storage.inspect(row.storageKey)).toBeNull();
    await expect(service.completeUpload(actor, grant.assetId)).rejects.toBeInstanceOf(AssetNotFoundError);
  });

  it('lets expired cleanup commit before a waiting completion without creating an active record', async () => {
    const { grant, row } = await initiate();
    await put(grant);
    await client.db
      .update(assetUploads)
      .set({ expiresAt: new Date(Date.now() - 120_000) })
      .where(eq(assetUploads.id, grant.assetId));
    const started = deferred();
    const release = deferred();
    const cleanup = cleanupUploads({
      uploads,
      execute: true,
      remove: async key => {
        started.resolve();
        await release.promise;
        await storage.remove(key);
      },
    });
    await started.promise;
    const completing = service.completeUpload(actor, grant.assetId).catch((error: unknown) => error);
    release.resolve();
    expect((await cleanup).count).toBe(1);
    expect(await completing).toBeInstanceOf(AssetNotFoundError);
    expect(await repository.findById(actor.workspaceId, grant.assetId)).toBeNull();
    expect(await storage.inspect(row.storageKey)).toBeNull();
  });
});
