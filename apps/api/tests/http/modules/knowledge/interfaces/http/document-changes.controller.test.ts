import {
  ContentOperationError,
  applyContentOperations,
  createEmptyDocument,
  type ContentOperation,
} from '@dontskb/editor';
import type { ActorContext, DocumentId } from '@dontskb/shared';
import { Scope, type INestApplication } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentChangesService } from '../../../../../../src/modules/knowledge/application/document-changes-service';
import { IdempotencyConflictError } from '../../../../../../src/modules/knowledge/application/document-changes-errors';
import { Document, RevisionConflictError } from '../../../../../../src/modules/knowledge/domain/document';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/knowledge/knowledge.tokens';
import { DocumentChangesController } from '../../../../../../src/modules/knowledge/interfaces/http/document-changes.controller';
import { DocumentChangesFilter } from '../../../../../../src/modules/knowledge/interfaces/http/document-changes.filter';
import { ProblemDetailsFilter } from '../../../../../../src/modules/knowledge/interfaces/http/problem-details.filter';
import { AuthMiddleware } from '../../../../../../src/modules/identity/interfaces/http/auth.middleware';
import { InvalidCredentials } from '../../../../../../src/modules/identity/domain/auth-session';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  workspaceId: '00000000-0000-4000-8000-000000000002',
} as ActorContext;
const documentId = '00000000-0000-4000-8000-000000000003' as DocumentId;
const body = {
  baseRevision: 1,
  idempotencyKey: '00000000-0000-4000-8000-000000000004',
  operations: [{ type: 'deleteBlocks', blockIds: ['block'] }],
};
const document = Document.create({
  id: documentId,
  workspaceId: actor.workspaceId,
  title: 'Page',
  content: createEmptyDocument('block'),
  now: new Date(),
});

describe('authenticated document changes HTTP boundary', () => {
  let app: INestApplication;
  const change = vi.fn();
  const findById = vi.fn();
  beforeEach(async () => {
    vi.resetAllMocks();
    findById.mockResolvedValue(document);
    change.mockImplementation(async input => ({
      document: document.snapshot(),
      changedBlockIds: ['block'],
      replayed: false,
      preview: input.preview,
    }));
    const service = new DocumentChangesService({ findById, listActive: vi.fn(), listTrashed: vi.fn() }, { change });
    const module = await Test.createTestingModule({
      controllers: [DocumentChangesController],
      providers: [
        ProblemDetailsFilter,
        DocumentChangesFilter,
        { provide: DocumentChangesService, useValue: service },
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

  it.each(['changes', 'changes/preview'])('requires access authentication for %s', async path => {
    await request(app.getHttpServer()).post(`/api/v1/documents/${documentId}/${path}`).send(body).expect(401);
    expect(change).not.toHaveBeenCalled();
  });
  it('requires authentication for block reads', async () => {
    await request(app.getHttpServer()).get(`/api/v1/documents/${documentId}/blocks`).expect(401);
    expect(findById).not.toHaveBeenCalled();
  });
  it.each([
    ['changes', false],
    ['changes/preview', true],
  ])('delegates authenticated %s with server actor and time', async (path, preview) => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/${path}`)
      .set('Authorization', 'Bearer test-access')
      .send(body)
      .expect(200)
      .expect(({ body: result }) =>
        expect(result).toMatchObject({ preview, document: { id: documentId }, changedBlockIds: ['block'] }),
      );
    expect(change).toHaveBeenCalledWith({
      documentId,
      workspaceId: actor.workspaceId,
      actorId: actor.userId,
      request: body,
      preview,
      now: expect.any(Date),
    });
  });
  it.each([
    { ...body, operations: [] },
    { ...body, source: 'agent' },
    { ...body, baseRevision: 0 },
    { ...body, idempotencyKey: 'bad' },
    { ...body, operations: Array(101).fill(body.operations[0]) },
    { ...body, operations: [{ type: 'unknown' }] },
  ])('rejects malformed requests before writes', async input => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/changes`)
      .set('Authorization', 'Bearer test-access')
      .send(input)
      .expect(400);
    expect(change).not.toHaveBeenCalled();
  });
  it.each([new IdempotencyConflictError(), new RevisionConflictError(1, 2)])(
    'maps transaction conflicts to 409',
    async error => {
      change.mockRejectedValue(error);
      await request(app.getHttpServer())
        .post(`/api/v1/documents/${documentId}/changes`)
        .set('Authorization', 'Bearer test-access')
        .send(body)
        .expect(409);
    },
  );
  it('identifies the malformed operation index', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/changes`)
      .set('Authorization', 'Bearer test-access')
      .send({ ...body, operations: [body.operations[0], { type: 'unknown' }] })
      .expect(400)
      .expect(({ body: result }) => expect(result).toMatchObject({ code: 'INVALID_REQUEST', operationIndex: 1 }));
  });
  it('accepts title-only changes while preserving raw title for idempotency', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/changes`)
      .set('Authorization', 'Bearer test-access')
      .send({ ...body, operations: [], title: ' New title ' })
      .expect(200);
    expect(change.mock.calls[0]?.[0].request.title).toBe(' New title ');
  });
  it('preserves structured operation error fields', async () => {
    change.mockRejectedValue(new ContentOperationError('block_not_found', 3, 'missing'));
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/changes`)
      .set('Authorization', 'Bearer test-access')
      .send(body)
      .expect(400)
      .expect(({ body: result }) => {
        expect(result).toMatchObject({ code: 'block_not_found', operationIndex: 3, blockId: 'missing' });
        expect(result).not.toHaveProperty('issues');
      });
  });
  it('returns actual image validation field paths without changing operation error fields', async () => {
    change.mockImplementation(async (input: { request: { operations: ContentOperation[] } }) =>
      applyContentOperations(document.snapshot().content, input.request.operations),
    );
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${documentId}/changes`)
      .set('Authorization', 'Bearer test-access')
      .send({
        ...body,
        operations: [
          {
            type: 'insertBlocks',
            parentBlockId: null,
            beforeBlockId: null,
            blocks: [
              {
                type: 'assetImage',
                attrs: {
                  blockId: 'image',
                  assetId: '00000000-0000-4000-8000-000000000010',
                  filename: 'image.png',
                  mimeType: 'image/png',
                  size: 1,
                  widthPercent: -1,
                },
              },
            ],
          },
        ],
      })
      .expect(400)
      .expect(({ body: result }) => {
        expect(result).toMatchObject({
          code: 'invalid_content',
          operationIndex: 0,
          issues: expect.arrayContaining([
            expect.objectContaining({
              code: 'invalid_attributes',
              path: ['content', 1, 'attrs', 'widthPercent'],
              blockId: 'image',
              message: expect.any(String),
            }),
          ]),
        });
        expect(result).not.toHaveProperty('blockId');
      });
  });
  it('returns a selected subtree and revision scoped to the authenticated workspace', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/blocks?blockId=block`)
      .set('Authorization', 'Bearer test-access')
      .expect(200)
      .expect(({ body: result }) =>
        expect(result).toMatchObject({
          documentId,
          revision: 1,
          items: [{ blockId: 'block', parentBlockId: null, block: { type: 'paragraph' } }],
        }),
      );
    expect(findById).toHaveBeenCalledWith(actor.workspaceId, documentId);
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${documentId}/blocks?blockId=missing`)
      .set('Authorization', 'Bearer test-access')
      .expect(404);
  });
  it('enforces schemas for direct application callers', () => {
    const service = new DocumentChangesService({ findById, listActive: vi.fn(), listTrashed: vi.fn() }, { change });
    expect(() => service.change(actor, documentId, { ...body, baseRevision: 0 } as never, false, new Date())).toThrow();
    expect(change).not.toHaveBeenCalled();
  });
});
