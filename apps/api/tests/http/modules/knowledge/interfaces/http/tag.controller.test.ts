import { extractInternalDocumentLinks, createEmptyDocument, type InternalDocumentLink } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  DocumentTreeMutation,
  DocumentWritePort,
} from '../../../../../../src/modules/knowledge/application/document-write-port';
import { Document } from '../../../../../../src/modules/knowledge/domain/document';
import type {
  Backlink,
  DocumentLinkRepository,
} from '../../../../../../src/modules/knowledge/domain/document-link-repository';
import type { DocumentRepository } from '../../../../../../src/modules/knowledge/domain/document-repository';
import type {
  NormalizedTagName,
  Tag,
  TagRepository,
} from '../../../../../../src/modules/knowledge/domain/tag-repository';
import {
  ACTOR_CONTEXT,
  DOCUMENT_LINK_REPOSITORY,
  DOCUMENT_REPOSITORY,
  DOCUMENT_WRITE_PORT,
  KnowledgeModule,
  TAG_REPOSITORY,
} from '../../../../../../src/modules/knowledge/knowledge.module';

const actor = {
  userId: 'user-1' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
} satisfies ActorContext;

class InMemoryKnowledgeRepository
  implements DocumentRepository, DocumentWritePort, DocumentLinkRepository, TagRepository
{
  readonly documents = new Map<DocumentId, Document>();
  private readonly links = new Map<DocumentId, readonly InternalDocumentLink[]>();
  private readonly tagsByWorkspace = new Map<WorkspaceId, Tag[]>();
  private readonly documentTagIds = new Map<DocumentId, string[]>();
  private treeWrite: Promise<unknown> = Promise.resolve();

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation) {
    const result = this.treeWrite
      .catch(() => undefined)
      .then(async () => {
        const change = mutation((await this.listActive(workspaceId)).map(document => document.snapshot()));
        for (const write of change.writes) await this.persist(write);
        return change.document;
      });
    this.treeWrite = result;
    return result;
  }

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    const document = this.documents.get(id);
    return document?.snapshot().workspaceId === workspaceId ? document : null;
  }

  async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    return [...this.documents.values()].filter(document => {
      const snapshot = document.snapshot();
      return snapshot.workspaceId === workspaceId && snapshot.status === 'active';
    });
  }

  async listTrashed(): Promise<readonly Document[]> {
    return [];
  }

  async persist(input: Parameters<DocumentWritePort['persist']>[0]): Promise<void> {
    const snapshot = input.document.snapshot();
    this.documents.set(snapshot.id, input.document);
    this.links.set(snapshot.id, extractInternalDocumentLinks(snapshot.content));
  }

  async listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]> {
    return [...this.links.entries()].flatMap(([sourceDocumentId, projectedLinks]) => {
      const source = this.documents.get(sourceDocumentId)?.snapshot();
      if (source?.workspaceId !== workspaceId) {
        return [];
      }
      return projectedLinks
        .filter(link => link.targetDocumentId === targetDocumentId)
        .map(link => ({
          sourceDocumentId,
          sourceTitle: source.title,
          sourceBlockId: link.sourceBlockId,
          targetBlockId: link.targetBlockId,
        }));
    });
  }

  async listWorkspaceTags(workspaceId: WorkspaceId, normalizedPrefix: string): Promise<readonly Tag[]> {
    return (this.tagsByWorkspace.get(workspaceId) ?? []).filter(tag => tag.normalizedName.startsWith(normalizedPrefix));
  }

  async listDocumentTags(workspaceId: WorkspaceId, documentId: DocumentId): Promise<readonly Tag[] | null> {
    if (this.documents.get(documentId)?.snapshot().workspaceId !== workspaceId) {
      return null;
    }
    const selectedIds = new Set(this.documentTagIds.get(documentId) ?? []);
    return (this.tagsByWorkspace.get(workspaceId) ?? []).filter(tag => selectedIds.has(tag.id));
  }

  async replaceDocumentTags(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    tags: readonly NormalizedTagName[];
  }): Promise<readonly Tag[] | null> {
    if (this.documents.get(input.documentId)?.snapshot().workspaceId !== input.workspaceId) {
      return null;
    }
    const workspaceTags = this.tagsByWorkspace.get(input.workspaceId) ?? [];
    const byNormalizedName = new Map(workspaceTags.map(tag => [tag.normalizedName, tag]));
    const selected = input.tags.map(name => {
      const existing = byNormalizedName.get(name.normalizedName);
      if (existing !== undefined) {
        return existing;
      }
      const created: Tag = {
        id: randomUUID(),
        workspaceId: input.workspaceId,
        ...name,
      };
      workspaceTags.push(created);
      byNormalizedName.set(name.normalizedName, created);
      return created;
    });
    this.tagsByWorkspace.set(input.workspaceId, workspaceTags);
    this.documentTagIds.set(
      input.documentId,
      selected.map(tag => tag.id),
    );
    return selected;
  }
}

describe('TagController', () => {
  let app: INestApplication;
  let repository: InMemoryKnowledgeRepository;

  beforeEach(async () => {
    repository = new InMemoryKnowledgeRepository();
    const module = await Test.createTestingModule({ imports: [KnowledgeModule] })
      .overrideProvider(DOCUMENT_REPOSITORY)
      .useValue(repository)
      .overrideProvider(DOCUMENT_WRITE_PORT)
      .useValue(repository)
      .overrideProvider(DOCUMENT_LINK_REPOSITORY)
      .useValue(repository)
      .overrideProvider(TAG_REPOSITORY)
      .useValue(repository)
      .overrideProvider(ACTOR_CONTEXT)
      .useValue(actor)
      .compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    // Own one ready loopback listener per fixture instead of reopening a port for each request.
    await app.listen(0, '127.0.0.1');
  });

  afterEach(async () => {
    await app?.close();
  });

  async function createDocument() {
    return request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Tagged page', content: createEmptyDocument('tagged-block') })
      .expect(201);
  }

  it('replaces and lists document tags using normalized workspace uniqueness', async () => {
    const document = await createDocument();
    const path = `/api/v1/documents/${document.body.id}/tags`;

    await request(app.getHttpServer())
      .put(path)
      .send({ names: [' TypeScript ', 'typescript', '知识库'] })
      .expect(200)
      .expect(({ body }) =>
        expect(body.items).toEqual([
          expect.objectContaining({
            id: expect.any(String),
            name: 'TypeScript',
            normalizedName: 'typescript',
          }),
          expect.objectContaining({
            id: expect.any(String),
            name: '知识库',
            normalizedName: '知识库',
          }),
        ]),
      );

    await request(app.getHttpServer())
      .get(path)
      .expect(200)
      .expect(({ body }) =>
        expect(body.items).toEqual([
          expect.objectContaining({ name: 'TypeScript', normalizedName: 'typescript' }),
          expect.objectContaining({ name: '知识库', normalizedName: '知识库' }),
        ]),
      );
  });

  it('lists workspace tags by an optional normalized prefix', async () => {
    const document = await createDocument();
    await request(app.getHttpServer())
      .put(`/api/v1/documents/${document.body.id}/tags`)
      .send({ names: ['TypeScript', 'Knowledge'] })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/tags?q=%EF%BC%B4%EF%BC%B9%EF%BC%B0%EF%BC%A5')
      .expect(200)
      .expect(({ body }) =>
        expect(body.items).toEqual([expect.objectContaining({ name: 'TypeScript', normalizedName: 'typescript' })]),
      );
    await request(app.getHttpServer())
      .get('/api/v1/tags')
      .expect(200)
      .expect(({ body }) => expect(body.items).toHaveLength(2));
  });

  it('does not change document revision or canonical content when tags change', async () => {
    const document = await createDocument();
    const before = await request(app.getHttpServer()).get(`/api/v1/documents/${document.body.id}`).expect(200);

    await request(app.getHttpServer())
      .put(`/api/v1/documents/${document.body.id}/tags`)
      .send({ names: ['Independent aggregate'] })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/documents/${document.body.id}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          revision: before.body.revision,
          content: before.body.content,
        }),
      );
  });

  it.each([
    { names: [''] },
    { names: ['😀'.repeat(65)] },
    { names: Array.from({ length: 21 }, (_, index) => `tag-${index}`) },
    { names: ['valid'], unexpected: true },
  ])('rejects an invalid closed replacement body as RFC9457 problem details', async body => {
    const document = await createDocument();

    await request(app.getHttpServer())
      .put(`/api/v1/documents/${document.body.id}/tags`)
      .send(body)
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body: problem }) =>
        expect(problem).toMatchObject({
          status: 400,
          code: 'INVALID_REQUEST',
        }),
      );
  });

  it('rejects unknown tag query parameters and invalid document ids', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/tags?unexpected=true')
      .expect(400)
      .expect('content-type', /application\/problem\+json/);

    for (const method of ['get', 'put'] as const) {
      const pending = request(app.getHttpServer())[method]('/api/v1/documents/not-a-uuid/tags');
      if (method === 'put') {
        pending.send({ names: ['valid'] });
      }
      await pending
        .expect(400)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) => expect(body.code).toBe('INVALID_REQUEST'));
    }
  });

  it('does not reveal whether an unavailable document belongs to another workspace', async () => {
    const missingId = randomUUID();
    const otherWorkspaceDocumentId = randomUUID() as DocumentId;
    repository.documents.set(
      otherWorkspaceDocumentId,
      Document.create({
        id: otherWorkspaceDocumentId,
        workspaceId: randomUUID() as WorkspaceId,
        title: 'Other workspace',
        content: createEmptyDocument('other-workspace-block'),
        now: new Date(),
      }),
    );

    for (const documentId of [missingId, otherWorkspaceDocumentId]) {
      await request(app.getHttpServer())
        .get(`/api/v1/documents/${documentId}/tags`)
        .expect(404)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) => expect(body.code).toBe('DOCUMENT_NOT_FOUND'));
      await request(app.getHttpServer())
        .put(`/api/v1/documents/${documentId}/tags`)
        .send({ names: ['Private'] })
        .expect(404)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) => expect(body.code).toBe('DOCUMENT_NOT_FOUND'));
    }
  });
});
