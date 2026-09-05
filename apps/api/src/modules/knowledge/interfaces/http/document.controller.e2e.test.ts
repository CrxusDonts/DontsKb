import { createEmptyDocument, parseEditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Document } from '../../domain/document';
import type { DocumentRepository } from '../../domain/document-repository';
import { RevisionConflictError } from '../../domain/document';
import { ACTOR_CONTEXT, DOCUMENT_REPOSITORY, KnowledgeModule } from '../../knowledge.module';

const actor = {
  userId: 'user-1' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository implements DocumentRepository {
  private readonly documents = new Map<DocumentId, Document>();

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    const document = this.documents.get(id);
    return document?.snapshot().workspaceId === workspaceId ? document : null;
  }

  async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    return [...this.documents.values()].filter((document) => {
      const snapshot = document.snapshot();
      return snapshot.workspaceId === workspaceId && snapshot.status === 'active';
    });
  }

  async save(document: Document, expectedRevision: number | null): Promise<void> {
    const snapshot = document.snapshot();
    const current = this.documents.get(snapshot.id);

    if (expectedRevision !== null && current?.snapshot().revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, current?.snapshot().revision ?? expectedRevision);
    }

    this.documents.set(snapshot.id, document);
  }
}

describe('DocumentController', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const module = await Test.createTestingModule({ imports: [KnowledgeModule] })
      .overrideProvider(DOCUMENT_REPOSITORY)
      .useValue(new InMemoryDocumentRepository())
      .overrideProvider(ACTOR_CONTEXT)
      .useValue(actor)
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  it('creates a document snapshot at revision 1', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    expect(response.body).toMatchObject({
      title: 'First page',
      revision: 1,
    });
    expect(response.body.content).toMatchObject({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { blockId: expect.any(String) } }],
    });
    expect(response.body.createdAt).toEqual(expect.any(String));
    expect(response.body.updatedAt).toEqual(expect.any(String));
  });

  it('returns a document snapshot by id', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/documents/${created.body.id}`)
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({
        id: created.body.id,
        title: 'First page',
        revision: 1,
      }));
  });

  it('updates a document from its base revision', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: 1, content: createEmptyDocument('block-next') })
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({
        revision: 2,
        content: createEmptyDocument('block-next'),
      }));
  });

  it('returns a revision conflict for a stale patch', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: 1, content: createEmptyDocument('block-next') })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: 1, title: 'stale' })
      .expect(409)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body).toMatchObject({
        type: 'https://dontskb.local/problems/document-revision-conflict',
        title: 'Document revision conflict',
        status: 409,
        code: 'DOCUMENT_REVISION_CONFLICT',
        detail: 'The document changed after revision 1.',
      }));
  });

  it('rejects non-canonical editor content before updating the document', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: 1, content: { type: 'doc', content: [{ type: 'paragraph' }] } })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('INVALID_REQUEST'));
  });

  it('rejects canonical JSON that the actual editor schema cannot load', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({
        baseRevision: 1,
        content: {
          type: 'doc',
          content: [{
            type: 'bulletList',
            attrs: { blockId: 'bullet-list-1' },
            content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-1' } }],
          }],
        },
      })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('INVALID_REQUEST'));
  });

  it('round-trips API-accepted canonical JSON through the actual editor schema', async () => {
    const content = {
      type: 'doc',
      content: [{
        type: 'bulletList',
        attrs: { blockId: 'bullet-list-1' },
        content: [{
          type: 'listItem',
          attrs: { blockId: 'list-item-1' },
          content: [{
            type: 'paragraph',
            attrs: { blockId: 'paragraph-1' },
            content: [{ type: 'text', text: 'Nested', marks: [{ type: 'bold' }] }],
          }],
        }],
      }],
    };

    const response = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Nested page', content })
      .expect(201);

    expect(parseEditorDocument(response.body.content)).toEqual(content);
  });
});
