import type { ActorContext } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VersionService } from '../../../../../../src/modules/knowledge/application/version-service';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';
import { ProblemDetailsFilter } from '../../../../../../src/modules/knowledge/interfaces/http/problem-details.filter';
import { VersionController } from '../../../../../../src/modules/knowledge/interfaces/http/version.controller';
import { encodeVersionCursor } from '../../../../../../src/modules/knowledge/infrastructure/drizzle-document-version-repository';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const documentId = '00000000-0000-4000-8000-000000000003';
const versionId = '00000000-0000-4000-8000-000000000004';
const metadata = {
  id: versionId,
  documentId,
  revision: 2,
  contentSchemaVersion: 1 as const,
  title: 'Checkpoint',
  actorId: actor.userId,
  source: 'web' as const,
  reason: 'checkpoint' as const,
  summary: 'Checkpoint',
  createdAt: new Date('2026-09-05T00:05:00.000Z'),
};

describe('VersionController', () => {
  let app: INestApplication;
  const service = {
    list: vi.fn(),
    get: vi.fn(),
    checkpoint: vi.fn(),
    restore: vi.fn(),
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    service.list.mockResolvedValue({ items: [metadata], nextCursor: 'next-page' });
    service.get.mockResolvedValue({
      snapshot: () => ({
        ...metadata,
        workspaceId: actor.workspaceId,
        content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'version-block' } }] },
      }),
    });
    service.checkpoint.mockResolvedValue(metadata);
    service.restore.mockResolvedValue({
      id: documentId,
      workspaceId: actor.workspaceId,
      title: 'Checkpoint',
      parentId: null,
      sortOrder: 'a0',
      content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: 'version-block' } }] },
      contentSchemaVersion: 1,
      revision: 3,
      status: 'active',
      createdAt: new Date('2026-09-05T00:00:00.000Z'),
      updatedAt: new Date('2026-09-05T00:06:00.000Z'),
    });
    const module = await Test.createTestingModule({
      controllers: [VersionController],
      providers: [
        ProblemDetailsFilter,
        { provide: VersionService, useValue: service },
        { provide: ACTOR_CONTEXT, useValue: actor },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterEach(async () => app.close());

  it('lists metadata with bounded pagination and serialized timestamps', async () => {
    const cursor = encodeVersionCursor(new Date('2026-09-05T00:00:00.000Z'), versionId);
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/versions?limit=100&cursor=${cursor}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({
          items: [{ ...metadata, createdAt: metadata.createdAt.toISOString() }],
          nextCursor: 'next-page',
        }),
      );
    expect(service.list).toHaveBeenCalledWith(actor, documentId, {
      limit: 100,
      cursor: { createdAt: new Date('2026-09-05T00:00:00.000Z'), id: versionId },
    });
  });

  it('returns a full immutable version snapshot', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/versions/${versionId}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ id: versionId, title: 'Checkpoint', content: { type: 'doc' } }),
      );
  });

  it('creates a current-revision checkpoint and restores to the generated document response', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/versions`)
      .send({ baseRevision: 2 })
      .expect(201);
    expect(service.checkpoint).toHaveBeenCalledWith(actor, documentId, { baseRevision: 2, now: expect.any(Date) });

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/versions/${versionId}/restore`)
      .send({ baseRevision: 2 })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ id: documentId, revision: 3, content: { type: 'doc' } }));
    expect(service.restore).toHaveBeenCalledWith(actor, documentId, versionId, {
      baseRevision: 2,
      now: expect.any(Date),
    });
  });

  it('rejects invalid checkpoint revisions and list limits', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/versions`)
      .send({ baseRevision: 0 })
      .expect(400);
    await request(app.getHttpServer()).get(`/api/v1/documents/${documentId}/versions?limit=101`).expect(400);
    expect(service.checkpoint).not.toHaveBeenCalled();
    expect(service.list).not.toHaveBeenCalled();
  });

  it('rejects a cursor whose embedded version id is not a UUID', async () => {
    const cursor = Buffer.from(JSON.stringify(['2026-09-05T00:00:00.000Z', 'not-a-uuid'])).toString('base64url');

    await request(app.getHttpServer()).get(`/api/v1/documents/${documentId}/versions?cursor=${cursor}`).expect(400);

    expect(service.list).not.toHaveBeenCalled();
  });
});
