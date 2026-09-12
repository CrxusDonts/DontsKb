import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Scope, type INestApplication } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentContentService } from '../../../../../../src/modules/knowledge/application/document-content-service';
import { ContentProtocolError } from '../../../../../../src/modules/knowledge/application/content-protocol-errors';
import { DocumentNotFoundError } from '../../../../../../src/modules/knowledge/application/knowledge-errors';
import { Document } from '../../../../../../src/modules/knowledge/domain/document';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';
import { DocumentContentController } from '../../../../../../src/modules/knowledge/interfaces/http/document-content.controller';
import { ProblemDetailsFilter } from '../../../../../../src/modules/knowledge/interfaces/http/problem-details.filter';
import { AuthMiddleware } from '../../../../../../src/modules/identity/interfaces/http/auth.middleware';
import { InvalidCredentials } from '../../../../../../src/modules/identity/domain/auth-session';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const documentId = '00000000-0000-4000-8000-000000000003' as DocumentId;
const document = Document.create({
  id: documentId,
  workspaceId: actor.workspaceId,
  title: 'Page',
  content: createEmptyDocument('root'),
  now: new Date(),
});

describe('document content HTTP boundary', () => {
  let app: INestApplication;
  const read = vi.fn();
  const compile = vi.fn();
  beforeEach(async () => {
    vi.resetAllMocks();
    const service = new DocumentContentService({ findById: async () => document } as never);
    read.mockImplementation((_actor: unknown, _id: string, options: { view?: string }) =>
      service.read(actor, documentId, options),
    );
    compile.mockImplementation((_actor: unknown, _id: string, input: { baseRevision: number }) =>
      service.compile(actor, documentId, input),
    );
    const module = await Test.createTestingModule({
      controllers: [DocumentContentController],
      providers: [
        ProblemDetailsFilter,
        { provide: DocumentContentService, useValue: { read, compile } },
        {
          provide: ACTOR_CONTEXT,
          scope: Scope.REQUEST,
          inject: [REQUEST],
          useFactory: (req: { actorContext: ActorContext }) => req.actorContext,
        },
      ],
    }).compile();
    app = module.createNestApplication();
    const auth = {
      authenticateIdentity: async (token: string) => {
        if (token !== 'test-access') throw new InvalidCredentials();
        return { userId: actor.userId, sessionId: '00000000-0000-4000-8000-000000000005' };
      },
    };
    const database = {
      db: {
        select: () => ({
          from: () => ({ where: () => ({ limit: async () => [{ workspaceId: actor.workspaceId }] }) }),
        }),
      },
    };
    const middleware = new AuthMiddleware(auth as never, database as never);
    app.use(middleware.use.bind(middleware));
    app.setGlobalPrefix('api/v1');
    await app.init();
  });
  afterEach(async () => app.close());

  it('requires access authentication for content reads and compiles', async () => {
    await request(app.getHttpServer()).get(`/api/v1/documents/${documentId}/content`).expect(401);
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/edits/compile`)
      .send({ baseRevision: 1, title: 'x' })
      .expect(401);
    expect(read).not.toHaveBeenCalled();
    expect(compile).not.toHaveBeenCalled();
  });

  it('returns markdown content for authenticated reads', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content`)
      .set('Authorization', 'Bearer test-access')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          documentId,
          revision: 1,
          contentSchemaVersion: 7,
          view: 'markdown',
          hasMore: false,
          assetReferences: [],
        }),
      );
  });

  it('passes view, blockId and cursor through to the service', async () => {
    read.mockResolvedValueOnce({
      documentId,
      revision: 1,
      contentSchemaVersion: 7,
      view: 'outline',
      totalBlocks: 1,
      text: '',
      nextCursor: null,
      hasMore: false,
      assetReferences: [],
    });
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?view=outline&blockId=abc&cursor=abcd`)
      .set('Authorization', 'Bearer test-access')
      .expect(200);
    expect(read).toHaveBeenCalledWith(actor, documentId, { view: 'outline', blockId: 'abc', cursor: 'abcd' });
  });

  it('rejects malformed queries before reads', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?view=html`)
      .set('Authorization', 'Bearer test-access')
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?extra=1`)
      .set('Authorization', 'Bearer test-access')
      .expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/documents/not-a-uuid/content`)
      .set('Authorization', 'Bearer test-access')
      .expect(400);
    expect(read).not.toHaveBeenCalled();
  });

  it('maps missing documents to 404 document-not-found', async () => {
    read.mockRejectedValue(new DocumentNotFoundError(documentId));
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content`)
      .set('Authorization', 'Bearer test-access')
      .expect(404)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'DOCUMENT_NOT_FOUND' }));
  });

  it('maps stale cursors to 409 document-revision-conflict', async () => {
    read.mockRejectedValue(new ContentProtocolError('revision_conflict'));
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?cursor=stale`)
      .set('Authorization', 'Bearer test-access')
      .expect(409)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'DOCUMENT_REVISION_CONFLICT' }));
  });

  it('maps oversized blocks to 400 result-too-large', async () => {
    read.mockRejectedValue(new ContentProtocolError('result_too_large'));
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?view=blocks`)
      .set('Authorization', 'Bearer test-access')
      .expect(400)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'RESULT_TOO_LARGE' }));
  });

  it('maps missing blocks to 404 block-not-found with identity', async () => {
    read.mockRejectedValue(new ContentProtocolError('not_found', { blockId: 'ghost', reason: 'block_not_found' }));
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/content?blockId=ghost`)
      .set('Authorization', 'Bearer test-access')
      .expect(404)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'BLOCK_NOT_FOUND', blockId: 'ghost' }));
  });

  it('returns compiled operations without writing', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/edits/compile`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1, title: 'New title' })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ documentId, baseRevision: 1, title: 'New title', operations: [], warnings: [] }),
      );
    expect(compile).toHaveBeenCalledWith(actor, documentId, { baseRevision: 1, title: 'New title' });
  });

  it('rejects empty compiles and maps edit failures with structured details', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/edits/compile`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1 })
      .expect(400);
    compile.mockRejectedValue(
      new ContentProtocolError('ambiguous_target', { editIndex: 0, blockId: 'p1', matchCount: 2 }),
    );
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/edits/compile`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1, title: 'x' })
      .expect(409)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'AMBIGUOUS_TARGET', editIndex: 0, blockId: 'p1' }));
    compile.mockRejectedValue(
      new ContentProtocolError('content_invalid', {
        editIndex: 1,
        issueCount: 1,
        issues: [{ code: 'unknown_node', path: [0], message: 'bad' }],
      }),
    );
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/edits/compile`)
      .set('Authorization', 'Bearer test-access')
      .send({ baseRevision: 1, title: 'x' })
      .expect(400)
      .expect(({ body }) => expect(body).toMatchObject({ code: 'CONTENT_INVALID', editIndex: 1, issueCount: 1 }));
  });
});
