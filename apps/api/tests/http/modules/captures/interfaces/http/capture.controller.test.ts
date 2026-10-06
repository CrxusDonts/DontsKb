import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CaptureDocumentService } from '../../../../../../src/modules/captures/application/capture-document-service';
import { CaptureService } from '../../../../../../src/modules/captures/application/capture-service';
import { CaptureController } from '../../../../../../src/modules/captures/interfaces/http/capture.controller';
import { CaptureProblemDetailsFilter } from '../../../../../../src/modules/captures/interfaces/http/capture-problem-details.filter';
import {
  testActor as actor,
  installTestAuth,
  listenTestHttpApp,
  requestActorProvider,
} from '../../../../../support/http-testing';
import { InMemoryCaptureStore } from '../../../../../support/in-memory-capture-store';

describe('Capture HTTP contract', () => {
  let app: INestApplication;
  let repository: InMemoryCaptureStore;
  const payload = () => ({ clientOperationId: randomUUID(), rawText: 'https://example.test', source: 'web' });
  beforeEach(async () => {
    repository = new InMemoryCaptureStore(actor);
    const module = await Test.createTestingModule({
      controllers: [CaptureController],
      providers: [
        CaptureProblemDetailsFilter,
        {
          provide: CaptureDocumentService,
          useValue: new CaptureDocumentService({
            links: async () => [],
            link: async (_actor, _id, ids) =>
              ids.map(documentId => ({ documentId, title: '关联页面', status: 'active' as const })),
            unlink: async () => [],
            preview: async (_actor, id, input) => ({
              captureId: id,
              captureRevision: input.baseRevision,
              title: input.title ?? '预览',
              markdown: '正文',
              parentId: input.parentId,
              sourceUrl: null,
              digest: 'a'.repeat(64),
              clientOperationId: randomUUID(),
            }),
            createDocumentFromCapture: async (_actor, id, input) => ({
              captureId: id,
              documentId: randomUUID(),
              captureRevision: input.baseRevision + 1,
              webPath: '/documents/new',
            }),
          }),
        },
        requestActorProvider(),
        { provide: CaptureService, useValue: new CaptureService(repository) },
      ],
    }).compile();
    app = module.createNestApplication();
    installTestAuth(app, actor);
    await listenTestHttpApp(app);
  });
  afterEach(async () => {
    await app?.close();
  });
  const create = (body = payload()) =>
    request(app.getHttpServer()).post('/api/v1/captures').set('Authorization', 'Bearer test-access').send(body);
  it('returns 201 pending success and the identical receipt with 200 on retry', async () => {
    const body = payload();
    const first = await create(body).expect(201);
    expect(first.body).toEqual({
      captureId: expect.any(String),
      revision: 1,
      previewStatus: 'pending',
      duplicateUrl: false,
      webPath: `/captures/${first.body.captureId}`,
    });
    const second = await create(body).expect(200);
    expect(second.body).toEqual(first.body);
    await create({ ...body, rawText: 'different' })
      .expect(409)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body: error }) => expect(error.code).toBe('CAPTURE_OPERATION_CONFLICT'));
  });
  it('updates and trashes/restores with revision conflicts', async () => {
    const { body } = await create().expect(201);
    const path = `/api/v1/captures/${body.captureId}`;
    await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1, userTitle: '我的标题' })
      .expect(200)
      .expect(({ body: r }) => expect(r.revision).toBe(2));
    await request(app.getHttpServer())
      .patch(path)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1, note: 'stale' })
      .expect(409)
      .expect(({ body: r }) => expect(r.code).toBe('CAPTURE_REVISION_CONFLICT'));
    await request(app.getHttpServer())
      .post(`${path}/trash`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 2 })
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/captures?trashed=true')
      .set('Authorization', 'Bearer test-access')
      .expect(200)
      .expect(({ body: r }) => expect(r.items).toHaveLength(1));
    await request(app.getHttpServer())
      .post(`${path}/restore`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 3 })
      .expect(200);
    await request(app.getHttpServer())
      .get(path)
      .set('Authorization', 'Bearer test-access')
      .expect(200)
      .expect(({ body: r }) => expect(r).toMatchObject({ userTitle: '我的标题', revision: 4, trashedAt: null }));
  });
  it('rejects anonymous requests on every route', async () => {
    for (const [method, path] of [
      ['get', '/captures'],
      ['post', '/captures'],
      ['get', `/captures/${randomUUID()}`],
      ['patch', `/captures/${randomUUID()}`],
      ['post', `/captures/${randomUUID()}/trash`],
      ['post', `/captures/${randomUUID()}/restore`],
    ] as const) {
      await request(app.getHttpServer())[method](`/api/v1${path}`).expect(401);
    }
  });
  it('returns indistinguishable 404 for missing and cross-workspace ids', async () => {
    const { body } = await create().expect(201);
    repository.records.get(body.captureId)!.capture.workspaceId = randomUUID();
    for (const id of [body.captureId, randomUUID()])
      await request(app.getHttpServer())
        .get(`/api/v1/captures/${id}`)
        .set('Authorization', 'Bearer test-access')
        .expect(404)
        .expect(({ body: r }) => expect(r.code).toBe('CAPTURE_NOT_FOUND'));
  });
  it('rejects oversized fields, unknown keys, invalid URLs and invalid UUIDs', async () => {
    for (const fields of [
      { userTitle: '😀'.repeat(301) },
      { rawText: 'a'.repeat(20001) },
      { unknown: 1 },
      { sourceUrl: 'javascript:alert(1)' },
      { browserPreview: { imageUrl: 'https://example.test/image' } },
    ])
      await create({ ...payload(), ...fields })
        .expect(400)
        .expect('content-type', /application\/problem\+json/);
    await request(app.getHttpServer())
      .get('/api/v1/captures/bad-id')
      .set('Authorization', 'Bearer test-access')
      .expect(400);
  });
  it('rejects changed filter cursors and invalid query values', async () => {
    await create().expect(201);
    await create().expect(201);
    await request(app.getHttpServer())
      .get('/api/v1/captures?trashed=true&limit=50')
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/captures?limit=1')
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/captures')
      .query({ cursor: body.nextCursor, source: 'cli' })
      .set('Authorization', 'Bearer test-access')
      .expect(400);
    for (const query of ['limit=51', 'trashed=yes', 'unorganized=yes', 'unknown=x', 'kind=unknown'])
      await request(app.getHttpServer())
        .get(`/api/v1/captures?${query}`)
        .set('Authorization', 'Bearer test-access')
        .expect(400);
  });
  it('publishes organization counts and filters unorganized cards before pagination', async () => {
    const first = await create().expect(201);
    const linked = await create().expect(201);
    repository.organizations.set(linked.body.captureId, {
      linkedDocumentCount: 2,
      generatedDocumentCount: 1,
      trashedDocumentCount: 0,
    });
    const filtered = await request(app.getHttpServer())
      .get('/api/v1/captures?unorganized=true&limit=1')
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    expect(filtered.body.items.map((item: { id: string }) => item.id)).toEqual([first.body.captureId]);
    expect(filtered.body.items[0].organization).toEqual({
      linkedDocumentCount: 0,
      generatedDocumentCount: 0,
      trashedDocumentCount: 0,
    });
    expect(filtered.body.nextCursor).toBeNull();
    const all = await request(app.getHttpServer())
      .get('/api/v1/captures?unorganized=false')
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    expect(
      all.body.items.find((item: { id: string }) => item.id === linked.body.captureId).organization
        .generatedDocumentCount,
    ).toBe(1);
  });
  it('publishes strict document preview, commit and relation contracts', async () => {
    const id = randomUUID();
    const auth = { Authorization: 'Bearer test-access' };
    const p = await request(app.getHttpServer())
      .post(`/api/v1/captures/${id}/document-preview`)
      .set(auth)
      .send({ baseRevision: 1, parentId: null })
      .expect(200);
    expect(p.body).toMatchObject({ captureId: id, captureRevision: 1, digest: 'a'.repeat(64) });
    await request(app.getHttpServer())
      .post(`/api/v1/captures/${id}/create-document`)
      .set(auth)
      .send({ baseRevision: 1, parentId: null, title: '直接写入', markdown: '正文' })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/api/v1/captures/${id}/create-document`)
      .set(auth)
      .send({
        baseRevision: 1,
        parentId: null,
        title: p.body.title,
        markdown: p.body.markdown,
        digest: p.body.digest,
        clientOperationId: p.body.clientOperationId,
      })
      .expect(200);
    const documentId = randomUUID();
    await request(app.getHttpServer())
      .post(`/api/v1/captures/${id}/document-links`)
      .set(auth)
      .send({ documentIds: [documentId] })
      .expect(200)
      .expect(({ body }) => expect(body).toEqual([{ documentId, title: '关联页面', status: 'active' }]));
    await request(app.getHttpServer())
      .delete(`/api/v1/captures/${id}/document-links/${documentId}`)
      .set(auth)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/captures/${id}/document-preview`)
      .set(auth)
      .send({ baseRevision: 1, markdown: 'injected' })
      .expect(400);
  });
});
