import { MemoryAssetUploads } from '../../../../../support/asset-upload-memory';
import { randomUUID } from 'node:crypto';

import type { WorkspaceId } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ACTOR_CONTEXT } from '../../../../../../src/modules/identity/identity.tokens';
import type { Asset } from '../../../../../../src/modules/assets/domain/asset';
import { MAX_ASSET_SIZE_BYTES } from '../../../../../../src/modules/assets/domain/asset';
import type { AssetRepository } from '../../../../../../src/modules/assets/domain/asset-repository';
import type { AssetStorage } from '../../../../../../src/modules/assets/domain/asset-storage';
import {
  ASSET_UPLOAD_REPOSITORY,
  ASSET_REPOSITORY,
  ASSET_STORAGE,
  AssetsModule,
} from '../../../../../../src/modules/assets/assets.module';
import { normalizeMultipartFilename } from '../../../../../../src/modules/assets/interfaces/http/asset.controller';
import { listenTestHttpApp, testActor } from '../../../../../support/http-testing';

const actor = testActor;
const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

class InMemoryAssetRepository implements AssetRepository {
  readonly assets = new Map<string, Asset>();

  async save(asset: Asset): Promise<void> {
    this.assets.set(asset.id, asset);
  }

  async findById(workspaceId: WorkspaceId, id: string): Promise<Asset | null> {
    const asset = this.assets.get(id);
    return asset?.workspaceId === workspaceId ? asset : null;
  }
}

class InMemoryAssetStorage implements AssetStorage {
  readonly files = new Map<string, Uint8Array>();

  async remove(key: string) {
    this.files.delete(key);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    this.files.set(key, Uint8Array.from(bytes));
  }

  async read(key: string): Promise<Uint8Array> {
    const bytes = this.files.get(key);
    if (bytes === undefined) throw new Error('missing test bytes');
    return Uint8Array.from(bytes);
  }
}

describe('AssetController', () => {
  let app: INestApplication;
  let repository: InMemoryAssetRepository;
  let storage: InMemoryAssetStorage;

  beforeEach(async () => {
    repository = new InMemoryAssetRepository();
    storage = new InMemoryAssetStorage();
    const module = await Test.createTestingModule({ imports: [AssetsModule] })
      .overrideProvider(ASSET_REPOSITORY)
      .useValue(repository)
      .overrideProvider(ASSET_STORAGE)
      .useValue(storage)
      .overrideProvider(ASSET_UPLOAD_REPOSITORY)
      .useValue(new MemoryAssetUploads(repository))
      .overrideProvider(ACTOR_CONTEXT)
      .useValue(actor)
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await listenTestHttpApp(app);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('advertises local capability and returns deduplicated protected access with no-store', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/assets/config')
      .expect(200)
      .expect('cache-control', 'no-store')
      .expect(({ body }) => expect(body).toEqual({ directUpload: false, htmlExcludedOrigins: [] }));
    const uploaded = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', pngBytes, { filename: 'test.png', contentType: 'image/png' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .send({ assetIds: [uploaded.body.id, uploaded.body.id] })
      .expect(200)
      .expect('cache-control', 'no-store')
      .expect(({ body }) => {
        expect(body.assets).toHaveLength(1);
        expect(body.assets[0].url).toBe(`/api/v1/assets/${uploaded.body.id}/content`);
      });
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .send({ assetIds: [uploaded.body.id, randomUUID()] })
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .send({ assetIds: Array.from({ length: 101 }, randomUUID) })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/assets/access')
      .send({ assetIds: ['invalid'] })
      .expect(400);
  });

  it('validates direct-upload JSON and refuses the feature in local mode', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .send({ filename: 'file.txt', mimeType: 'text/plain', size: 5 })
      .expect(409);
    await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .send({ filename: 123, mimeType: 'text/plain', size: 5 })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/assets/uploads')
      .send({ filename: 'bad.html', mimeType: 'text/plain', size: 5 })
      .expect(415);
  });

  it.each([
    ['已经解码.png', '已经解码.png'],
    ['café.txt', 'café.txt'],
    ['cafÃ©.txt', 'café.txt'],
    ['å¥½.txt', '好.txt'],
  ])('normalizes a multipart filename only when Latin-1 carries UTF-8 bytes: %s', (received, expected) => {
    expect(normalizeMultipartFilename(received)).toBe(expected);
  });

  it('restores a browser UTF-8 filename without mojibake marker characters', async () => {
    const upload = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', Buffer.from('plain notes'), {
        filename: '好.txt',
        contentType: 'text/plain',
      });

    expect(upload.status).toBe(201);
    expect(upload.body.filename).toBe('好.txt');
  });

  it('uploads metadata and downloads authenticated binary content without exposing storage keys', async () => {
    const upload = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', pngBytes, { filename: '实栈附件.png', contentType: 'image/png' });

    expect(upload.status).toBe(201);
    expect(upload.body).toMatchObject({
      id: expect.any(String),
      filename: '实栈附件.png',
      mimeType: 'image/png',
      size: pngBytes.byteLength,
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      createdAt: expect.any(String),
    });
    expect(upload.body).not.toHaveProperty('storageKey');

    await request(app.getHttpServer())
      .get(`/api/v1/assets/${upload.body.id}`)
      .expect(200)
      .expect(({ body }) => expect(body).toEqual(upload.body));

    const download = await request(app.getHttpServer())
      .get(`/api/v1/assets/${upload.body.id}/content`)
      .expect(200)
      .expect('content-type', 'image/png')
      .expect('x-content-type-options', 'nosniff');
    expect(download.body).toEqual(pngBytes);
  });

  it('returns 404 rather than leaking an asset from another workspace', async () => {
    const foreignId = randomUUID();
    const foreignWorkspaceId = randomUUID() as WorkspaceId;
    const storageKey = `workspaces/${foreignWorkspaceId}/assets/2026/09/07/${foreignId}/original.pdf`;
    repository.assets.set(foreignId, {
      id: foreignId,
      workspaceId: foreignWorkspaceId,
      uploadedBy: actor.userId,
      filename: 'foreign.pdf',
      mimeType: 'application/pdf',
      size: 4,
      sha256: 'a'.repeat(64),
      storageKey,
      status: 'active',
      createdAt: new Date(),
    });
    storage.files.set(storageKey, Uint8Array.of(1, 2, 3, 4));

    const foreignDownload = await request(app.getHttpServer()).get(`/api/v1/assets/${foreignId}/content`);

    expect(foreignDownload.status).toBe(404);
    expect(foreignDownload.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(foreignDownload.body.code).toBe('ASSET_NOT_FOUND');
  });

  it('serves original HTML only as a protected non-executable download', async () => {
    const bytes = Buffer.from('\uFEFF<html><script>console.log("原文")</script></html>');
    const uploaded = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', bytes, { filename: 'report.html', contentType: 'text/html' })
      .expect(201);
    const downloaded = await request(app.getHttpServer())
      .get(`/api/v1/assets/${uploaded.body.id}/content`)
      .expect(200)
      .expect('content-type', 'application/octet-stream')
      .expect('x-content-type-options', 'nosniff')
      .expect('content-disposition', /attachment;/)
      .expect(
        'content-security-policy',
        "default-src 'none'; sandbox; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      )
      .expect('cache-control', 'no-store');
    expect(downloaded.body).toEqual(bytes);
  });

  it('serves non-image assets as attachments with nosniff', async () => {
    const pdfBytes = Buffer.from('%PDF-1.7');
    const upload = await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', pdfBytes, { filename: 'architecture.pdf', contentType: 'application/pdf' })
      .expect(201);

    const download = await request(app.getHttpServer())
      .get(`/api/v1/assets/${upload.body.id}/content`)
      .expect(200)
      .expect('content-type', 'application/pdf')
      .expect('x-content-type-options', 'nosniff')
      .expect('content-disposition', /attachment; filename="architecture\.pdf"/);
    expect(download.body).toEqual(pdfBytes);
  });

  it('returns stable problem details for a missing multipart file', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/assets')
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('ASSET_FILE_REQUIRED'));
  });

  it('rejects unexpected multipart fields instead of buffering an unbounded form', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/assets')
      .field('description', 'unexpected')
      .attach('file', pngBytes, { filename: 'diagram.png', contentType: 'image/png' })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('ASSET_INVALID_MULTIPART'));
  });

  it('rejects an oversize multipart file at the HTTP ingestion boundary', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', Buffer.alloc(MAX_ASSET_SIZE_BYTES + 1), {
        filename: 'too-large.pdf',
        contentType: 'application/pdf',
      })
      .expect(413)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('ASSET_TOO_LARGE'));
    expect(repository.assets.size).toBe(0);
    expect(storage.files.size).toBe(0);
  });

  it('rejects a disallowed MIME type with stable problem details', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/assets')
      .attach('file', Buffer.from('<html>unsafe</html>'), { filename: 'unsafe.svg', contentType: 'image/svg+xml' })
      .expect(415)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('ASSET_UNSUPPORTED_TYPE'));
  });
});
