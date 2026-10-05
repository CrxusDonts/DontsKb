import {
  CURRENT_CONTENT_SCHEMA_VERSION,
  extractAssetReferences,
  extractInternalDocumentLinks,
  fromMarkdown,
  createEmptyDocument,
  parseEditorDocument,
  type InternalDocumentLink,
} from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { IdempotencyConflictError } from '../../../../../../src/modules/knowledge/application/document-changes-errors';
import { Document, RevisionConflictError } from '../../../../../../src/modules/knowledge/domain/document';
import type {
  DocumentTreeMutation,
  DocumentTreeMutationOptions,
  DocumentWritePort,
} from '../../../../../../src/modules/knowledge/application/document-write-port';
import type {
  Backlink,
  DocumentLinkRepository,
} from '../../../../../../src/modules/knowledge/domain/document-link-repository';
import type { DocumentRepository } from '../../../../../../src/modules/knowledge/domain/document-repository';
import { AssetNotFoundError } from '../../../../../../src/modules/assets/domain/asset';
import { InMemoryDocumentStore } from '../../../../../support/in-memory-document-store';
import {
  DOCUMENT_LINK_REPOSITORY,
  DOCUMENT_REPOSITORY,
  DOCUMENT_WRITE_PORT,
  KnowledgeModule,
} from '../../../../../../src/modules/knowledge/knowledge.module';
import { ACTOR_CONTEXT } from '../../../../../../src/modules/identity/identity.tokens';
import { listenTestHttpApp } from '../../../../../support/http-testing';

const actor = {
  userId: 'user-1' as never,
  workspaceId: '00000000-0000-4000-8000-000000000001' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository
  extends InMemoryDocumentStore
  implements DocumentRepository, DocumentWritePort, DocumentLinkRepository
{
  private readonly links = new Map<DocumentId, readonly InternalDocumentLink[]>();
  private readonly creations = new Map<string, { documentId: DocumentId; hash: string }>();
  private treeWrite: Promise<unknown> = Promise.resolve();
  rejectAssetReferences = false;

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation, options?: DocumentTreeMutationOptions) {
    const result = this.treeWrite
      .catch(() => undefined)
      .then(async () => {
        const creation = options?.creation;
        const key = creation === undefined ? undefined : `${workspaceId}/${creation.actorId}/${creation.operationId}`;
        const receipt = key === undefined ? undefined : this.creations.get(key);
        if (receipt !== undefined) {
          if (receipt.hash !== creation!.requestHash) throw new IdempotencyConflictError();
          return this.documents.get(receipt.documentId)!.snapshot();
        }
        const current = [...this.documents.values()].filter(document => {
          const snapshot = document.snapshot();
          return (
            snapshot.workspaceId === workspaceId && (options?.includeTrashed === true || snapshot.status === 'active')
          );
        });
        const change = mutation(current.map(document => document.snapshot()));
        for (const { tree, expectedRevision } of change.treeWrites ?? []) {
          const original = this.documents.get(tree.id)!.snapshot();
          await this.persist({ document: Document.hydrate({ ...original, ...tree }), expectedRevision });
        }
        for (const write of change.writes) await this.persist(write);
        if (key !== undefined) this.creations.set(key, { documentId: change.document.id, hash: creation!.requestHash });
        return this.documents.get(change.document.id)!.snapshot();
      });
    this.treeWrite = result;
    return result;
  }

  async persist(input: Parameters<DocumentWritePort['persist']>[0]): Promise<void> {
    const document = input.document;
    const expectedRevision = input.expectedRevision;
    const snapshot = document.snapshot();
    const current = this.documents.get(snapshot.id);

    if (this.rejectAssetReferences && extractAssetReferences(snapshot.content).length > 0) {
      throw new AssetNotFoundError(extractAssetReferences(snapshot.content)[0]!.assetId);
    }

    if (expectedRevision !== null && current?.snapshot().revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, current?.snapshot().revision ?? expectedRevision);
    }

    this.documents.set(snapshot.id, document);
    this.links.set(snapshot.id, extractInternalDocumentLinks(snapshot.content));
  }

  async listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]> {
    return [...this.links.entries()].flatMap(([sourceDocumentId, projectedLinks]) => {
      const source = this.documents.get(sourceDocumentId)?.snapshot();
      if (source?.workspaceId !== workspaceId || source.status !== 'active') {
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
}

describe('DocumentController', () => {
  let app: INestApplication;
  let repository: InMemoryDocumentRepository;

  beforeEach(async () => {
    repository = new InMemoryDocumentRepository();
    const module = await Test.createTestingModule({ imports: [KnowledgeModule] })
      .overrideProvider(DOCUMENT_REPOSITORY)
      .useValue(repository)
      .overrideProvider(DOCUMENT_WRITE_PORT)
      .useValue(repository)
      .overrideProvider(DOCUMENT_LINK_REPOSITORY)
      .useValue(repository)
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

  it('replays an operationId on empty-body creation and rejects changed payloads', async () => {
    const operationId = randomUUID();
    const first = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'HTML page', operationId })
      .expect(201);
    const retry = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'HTML page', operationId })
      .expect(201);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.body.content).toEqual(first.body.content);
    await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Changed', operationId })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('IDEMPOTENCY_CONFLICT'));
    await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'HTML page', operationId: 'invalid' })
      .expect(400);
  });

  it('trashes and restores a document through strict revision-checked HTTP routes', async () => {
    const parent = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Parent' }).expect(201);
    const child = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Child', parentId: parent.body.id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${parent.body.id}/trash`)
      .send({ baseRevision: parent.body.revision, unexpected: true })
      .expect(400);
    const trashed = await request(app.getHttpServer())
      .post(`/api/v1/documents/${parent.body.id}/trash`)
      .send({ baseRevision: parent.body.revision })
      .expect(200);
    expect(trashed.body).toMatchObject({ id: parent.body.id, status: 'trashed', revision: parent.body.revision + 1 });
    expect(trashed.body).not.toHaveProperty('trashBatchId');
    await request(app.getHttpServer()).get(`/api/v1/documents/${child.body.id}`).expect(404);

    const trash = await request(app.getHttpServer()).get('/api/v1/documents/trash').expect(200);
    expect(trash.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: parent.body.id, status: 'trashed', trashedAt: expect.any(String) }),
        expect.objectContaining({ id: child.body.id, status: 'trashed', trashedAt: expect.any(String) }),
      ]),
    );

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${parent.body.id}/restore`)
      .send({ baseRevision: parent.body.revision })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/v1/documents/${parent.body.id}/restore`)
      .send({ baseRevision: trashed.body.revision })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({ id: parent.body.id, status: 'active', revision: trashed.body.revision + 1 }),
      );
    await request(app.getHttpServer()).get('/api/v1/documents/trash').expect(200, []);
  });

  it('persists and reloads a version 3 table through HTTP with canonical IDs', async () => {
    const imported = fromMarkdown('| Name | Value |\n| --- | --- |\n| MinIO | S3 |');
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Table', content: imported.content, contentSchemaVersion: 3 })
      .expect(201);
    const loaded = await request(app.getHttpServer()).get(`/api/v1/documents/${created.body.id}`).expect(200);
    expect(loaded.body.content).toEqual(imported.content);
    expect(loaded.body.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    const updated = fromMarkdown('| Name | Value |\n| --- | --- |\n| R2 | S3 |');
    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: loaded.body.revision, content: updated.content, contentSchemaVersion: 3 })
      .expect(200);
    const reloaded = await request(app.getHttpServer()).get(`/api/v1/documents/${created.body.id}`).expect(200);
    expect(reloaded.body.content).toEqual(updated.content);
    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: loaded.body.revision, content: imported.content, contentSchemaVersion: 3 })
      .expect(409);
  });

  it('round-trips version-five folded and aligned content and rejects an older label', async () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'details',
          attrs: { blockId: 'fold' },
          content: [
            { type: 'detailsSummary', attrs: { blockId: 'summary' }, content: [{ type: 'text', text: '说明' }] },
            {
              type: 'detailsContent',
              attrs: { blockId: 'body' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'aligned', textAlign: 'center' },
                  content: [{ type: 'text', text: '正文' }],
                },
              ],
            },
          ],
        },
      ],
    };
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Folded', content, contentSchemaVersion: 5 })
      .expect(201);
    const loaded = await request(app.getHttpServer()).get(`/api/v1/documents/${created.body.id}`).expect(200);
    expect(loaded.body.content).toEqual(content);
    expect(loaded.body.contentSchemaVersion).toBe(CURRENT_CONTENT_SCHEMA_VERSION);
    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ baseRevision: loaded.body.revision, content, contentSchemaVersion: 4 })
      .expect(400);
    const unchanged = await request(app.getHttpServer()).get(`/api/v1/documents/${created.body.id}`).expect(200);
    expect(unchanged.body.revision).toBe(loaded.body.revision);
    expect(unchanged.body.content).toEqual(content);
  });

  it.each(['  标题  ', ` ${'界'.repeat(500)} `])('normalizes create and update titles after trimming', async title => {
    const created = await request(app.getHttpServer()).post('/api/v1/documents').send({ title }).expect(201);
    expect(created.body.title).toBe(title.trim());
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({ title, baseRevision: 1 })
      .expect(200);
    expect(updated.body.title).toBe(title.trim());
  });

  it.each(['', ' \t\n ', '界'.repeat(501)])(
    'rejects invalid titles with INVALID_REQUEST and preserves revision',
    async title => {
      const rejected = await request(app.getHttpServer()).post('/api/v1/documents').send({ title }).expect(400);
      expect(rejected.body.code).toBe('INVALID_REQUEST');
      const created = await request(app.getHttpServer())
        .post('/api/v1/documents')
        .send({ title: 'Original' })
        .expect(201);
      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/documents/${created.body.id}`)
        .send({ title, baseRevision: 1 })
        .expect(400);
      expect(updated.body.code).toBe('INVALID_REQUEST');
      const loaded = await request(app.getHttpServer()).get(`/api/v1/documents/${created.body.id}`).expect(200);
      expect(loaded.body).toMatchObject({ title: 'Original', revision: 1 });
    },
  );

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
      .expect(({ body }) =>
        expect(body).toMatchObject({
          id: created.body.id,
          title: 'First page',
          revision: 1,
        }),
      );
  });

  it('returns active source backlinks with source and target block locations', async () => {
    const target = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Target page' })
      .expect(201);
    const sourceContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: 'source-block' },
          content: [
            {
              type: 'internalLink',
              attrs: {
                targetDocumentId: target.body.id,
                targetBlockId: 'target-block',
                label: 'Target page',
              },
            },
          ],
        },
      ],
    };
    const source = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Source page', content: sourceContent })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/documents/${target.body.id}/backlinks`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({
          items: [
            {
              sourceDocumentId: source.body.id,
              sourceTitle: 'Source page',
              sourceBlockId: 'source-block',
              targetBlockId: 'target-block',
            },
          ],
        }),
      );
  });

  it('returns RFC9457 not-found details before querying backlinks for a missing target', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${randomUUID()}/backlinks`)
      .expect(404)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          status: 404,
          code: 'DOCUMENT_NOT_FOUND',
        }),
      );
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
      .expect(({ body }) =>
        expect(body).toMatchObject({
          revision: 2,
          content: createEmptyDocument('block-next'),
        }),
      );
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
      .expect(({ body }) =>
        expect(body).toMatchObject({
          type: 'https://dontskb.local/problems/document-revision-conflict',
          title: 'Document revision conflict',
          status: 409,
          code: 'DOCUMENT_REVISION_CONFLICT',
          detail: 'The document changed after revision 1.',
        }),
      );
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

  it('returns stable asset not-found details without advancing a document revision', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'First page' })
      .expect(201);
    repository.rejectAssetReferences = true;

    await request(app.getHttpServer())
      .patch(`/api/v1/documents/${created.body.id}`)
      .send({
        baseRevision: 1,
        content: {
          type: 'doc',
          content: [
            {
              type: 'attachment',
              attrs: {
                blockId: 'attachment-block',
                assetId: randomUUID(),
                filename: 'missing.pdf',
                mimeType: 'application/pdf',
                size: 42,
              },
            },
          ],
        },
      })
      .expect(404)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('ASSET_NOT_FOUND'));

    repository.rejectAssetReferences = false;
    await request(app.getHttpServer())
      .get(`/api/v1/documents/${created.body.id}`)
      .expect(200)
      .expect(({ body }) => expect(body.revision).toBe(1));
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
          content: [
            {
              type: 'bulletList',
              attrs: { blockId: 'bullet-list-1' },
              content: [{ type: 'paragraph', attrs: { blockId: 'paragraph-1' } }],
            },
          ],
        },
      })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('INVALID_REQUEST'));
  });

  it('round-trips API-accepted canonical JSON through the actual editor schema', async () => {
    const content = {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          attrs: { blockId: 'bullet-list-1' },
          content: [
            {
              type: 'listItem',
              attrs: { blockId: 'list-item-1' },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: 'paragraph-1' },
                  content: [{ type: 'text', text: 'Nested', marks: [{ type: 'bold' }] }],
                },
              ],
            },
          ],
        },
      ],
    };

    const response = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Nested page', content })
      .expect(201);

    expect(parseEditorDocument(response.body.content)).toEqual(content);
  });

  it('creates nested pages, lists the tree, and moves a child before a root page', async () => {
    const parent = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Parent' }).expect(201);
    const parentId = parent.body.id as string;
    const child = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Child', parentId })
      .expect(201);
    const childId = child.body.id as string;

    await request(app.getHttpServer())
      .get('/api/v1/documents/tree')
      .expect(200)
      .expect(({ body }) => {
        expect(body.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: parentId, parentId: null, manualSortOrder: false }),
            expect.objectContaining({ id: childId, parentId, manualSortOrder: false }),
          ]),
        );
        expect(body.items[0].updatedAt).toEqual(expect.any(String));
      });

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${childId}/move`)
      .send({
        baseRevision: 1,
        targetParentId: null,
        beforeDocumentId: parentId,
      })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          id: childId,
          parentId: null,
          manualSortOrder: true,
          revision: 2,
        }),
      );

    await request(app.getHttpServer())
      .get('/api/v1/documents/tree')
      .expect(200)
      .expect(({ body }) => {
        expect(body.items.filter((item: { parentId: string | null }) => item.parentId === null)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: childId, manualSortOrder: true }),
            expect.objectContaining({ id: parentId, manualSortOrder: true }),
          ]),
        );
      });
  });

  it.each([
    ['/api/v1/documents/not-a-uuid', undefined],
    ['/api/v1/documents/not-a-uuid/backlinks', undefined],
    ['/api/v1/documents/not-a-uuid/move', { baseRevision: 1, targetParentId: null, beforeDocumentId: null }],
    ['/api/v1/documents', { title: 'Child', parentId: 'not-a-uuid' }],
  ])('rejects invalid UUID input for %s', async (path, body) => {
    const pending =
      body === undefined ? request(app.getHttpServer()).get(path) : request(app.getHttpServer()).post(path).send(body);

    await pending
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body: problem }) =>
        expect(problem).toMatchObject({
          status: 400,
          code: 'INVALID_REQUEST',
        }),
      );
  });

  it.each([
    { targetParentId: 'not-a-uuid', beforeDocumentId: null },
    { targetParentId: null, beforeDocumentId: 'not-a-uuid' },
  ])('rejects an invalid move body UUID', async ({ targetParentId, beforeDocumentId }) => {
    const created = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Moving' }).expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${created.body.id}/move`)
      .send({ baseRevision: 1, targetParentId, beforeDocumentId })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('INVALID_REQUEST'));
  });

  it.each([
    { baseRevision: 1.5, targetParentId: null, beforeDocumentId: null },
    { baseRevision: 1, targetParentId: null, beforeDocumentId: null, unexpected: true },
  ])('rejects a move body outside the published integer and closed-object contract', async body => {
    const created = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Moving' }).expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${created.body.id}/move`)
      .send(body)
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body: problem }) => expect(problem.code).toBe('INVALID_REQUEST'));
  });

  it('returns problem details when a move would create a cycle', async () => {
    const parent = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Parent' }).expect(201);
    const child = await request(app.getHttpServer())
      .post('/api/v1/documents')
      .send({ title: 'Child', parentId: parent.body.id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/documents/${parent.body.id}/move`)
      .send({ baseRevision: 1, targetParentId: child.body.id, beforeDocumentId: null })
      .expect(400)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          type: 'https://dontskb.local/problems/document-tree-cycle',
          title: 'Document tree cycle',
          status: 400,
          code: 'DOCUMENT_TREE_CYCLE',
        }),
      );
  });

  it('does not reveal whether a missing create parent belongs to another workspace', async () => {
    const otherWorkspaceParentId = randomUUID() as DocumentId;
    repository.seed(
      Document.create({
        id: otherWorkspaceParentId,
        workspaceId: randomUUID() as WorkspaceId,
        title: 'Other workspace parent',
        content: createEmptyDocument('other-parent-block'),
        now: new Date(),
      }),
    );

    for (const parentId of [randomUUID(), otherWorkspaceParentId]) {
      await request(app.getHttpServer())
        .post('/api/v1/documents')
        .send({ title: 'Child', parentId })
        .expect(404)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            status: 404,
            code: 'DOCUMENT_NOT_FOUND',
          }),
        );
    }
  });

  it('does not reveal whether a missing move parent belongs to another workspace', async () => {
    const moving = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Moving' }).expect(201);
    const otherWorkspaceParentId = randomUUID() as DocumentId;
    repository.seed(
      Document.create({
        id: otherWorkspaceParentId,
        workspaceId: randomUUID() as WorkspaceId,
        title: 'Other workspace parent',
        content: createEmptyDocument('other-parent-block'),
        now: new Date(),
      }),
    );

    for (const targetParentId of [randomUUID(), otherWorkspaceParentId]) {
      await request(app.getHttpServer())
        .post(`/api/v1/documents/${moving.body.id}/move`)
        .send({ baseRevision: 1, targetParentId, beforeDocumentId: null })
        .expect(404)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) => expect(body.code).toBe('DOCUMENT_NOT_FOUND'));
    }
  });

  it('does not reveal whether a non-sibling before page belongs to another workspace', async () => {
    const moving = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Moving' }).expect(201);
    const otherWorkspaceDocumentId = randomUUID() as DocumentId;
    repository.seed(
      Document.create({
        id: otherWorkspaceDocumentId,
        workspaceId: randomUUID() as WorkspaceId,
        title: 'Other workspace page',
        content: createEmptyDocument('other-page-block'),
        now: new Date(),
      }),
    );

    for (const beforeDocumentId of [randomUUID(), otherWorkspaceDocumentId]) {
      await request(app.getHttpServer())
        .post(`/api/v1/documents/${moving.body.id}/move`)
        .send({ baseRevision: 1, targetParentId: null, beforeDocumentId })
        .expect(400)
        .expect('content-type', /application\/problem\+json/)
        .expect(({ body }) =>
          expect(body).toMatchObject({
            status: 400,
            code: 'INVALID_DOCUMENT_MOVE',
          }),
        );
    }
  });

  it('returns a revision conflict for a stale move', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/documents').send({ title: 'Moving' }).expect(201);
    const path = `/api/v1/documents/${created.body.id}/move`;
    const move = { baseRevision: 1, targetParentId: null, beforeDocumentId: null };

    await request(app.getHttpServer()).post(path).send(move).expect(200);
    await request(app.getHttpServer())
      .post(path)
      .send(move)
      .expect(409)
      .expect('content-type', /application\/problem\+json/)
      .expect(({ body }) => expect(body.code).toBe('DOCUMENT_REVISION_CONFLICT'));
  });
});
