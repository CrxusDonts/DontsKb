import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';
import { DocumentTreeCycleError } from '../../../../../src/modules/knowledge/domain/document-tree';
import type {
  DocumentTreeMutation,
  DocumentTreeMutationOptions,
  DocumentWritePort,
} from '../../../../../src/modules/knowledge/application/document-write-port';
import {
  DocumentNotFoundError,
  RevisionConflictError,
} from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { IdempotencyConflictError } from '../../../../../src/modules/knowledge/application/document-changes-errors';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'ws-1' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository implements DocumentRepository, DocumentWritePort {
  private readonly creations = new Map<string, { documentId: DocumentId; hash: string }>();
  readonly saved: Parameters<DocumentWritePort['persist']>[0][] = [];
  rejectNextSave = false;
  private readonly documents = new Map<DocumentId, Document>();
  private readonly treeWrites = new Map<WorkspaceId, Promise<void>>();

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation, options?: DocumentTreeMutationOptions) {
    const previous = this.treeWrites.get(workspaceId) ?? Promise.resolve();
    const result = previous.then(async () => {
      const creation = options?.creation;
      const creationKey =
        creation === undefined ? undefined : `${workspaceId}/${creation.actorId}/${creation.operationId}`;
      const previousCreation = creationKey === undefined ? undefined : this.creations.get(creationKey);
      if (previousCreation !== undefined) {
        if (previousCreation.hash !== creation!.requestHash) throw new IdempotencyConflictError();
        return this.documents.get(previousCreation.documentId)!.snapshot();
      }
      const before = new Map(
        [...this.documents].filter(([, document]) => document.snapshot().workspaceId === workspaceId),
      );
      const savedBefore = new Set(this.saved);
      try {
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
        for (const write of change.writes) {
          await this.persist(write);
        }
        if (creationKey !== undefined)
          this.creations.set(creationKey, { documentId: change.document.id, hash: creation!.requestHash });
        return this.documents.get(change.document.id)!.snapshot();
      } catch (error) {
        for (const [id, document] of this.documents) {
          if (document.snapshot().workspaceId === workspaceId) this.documents.delete(id);
        }
        for (const [id, document] of before) this.documents.set(id, document);
        for (let index = this.saved.length - 1; index >= 0; index -= 1) {
          if (
            this.saved[index]!.document.snapshot().workspaceId === workspaceId &&
            !savedBefore.has(this.saved[index]!)
          ) {
            this.saved.splice(index, 1);
          }
        }
        throw error;
      }
    });
    this.treeWrites.set(
      workspaceId,
      result.then(
        () => undefined,
        () => undefined,
      ),
    );
    return result;
  }

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    const document = this.documents.get(id);
    const snapshot = document?.snapshot();
    return snapshot?.workspaceId === workspaceId && snapshot.status === 'active' ? (document ?? null) : null;
  }

  async listTree(workspaceId: WorkspaceId, includeTrashed = false) {
    return [...this.documents.values()]
      .map(document => document.snapshot())
      .filter(snapshot => snapshot.workspaceId === workspaceId && (includeTrashed || snapshot.status === 'active'));
  }

  async listActive(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    return [...this.documents.values()].filter(document => {
      const snapshot = document.snapshot();
      return snapshot.workspaceId === workspaceId && snapshot.status === 'active';
    });
  }

  async listTrashed(workspaceId: WorkspaceId): Promise<readonly Document[]> {
    return [...this.documents.values()].filter(document => {
      const snapshot = document.snapshot();
      return snapshot.workspaceId === workspaceId && snapshot.status === 'trashed';
    });
  }

  seed(document: Document): void {
    this.documents.set(document.snapshot().id, document);
  }

  async persist(input: Parameters<DocumentWritePort['persist']>[0]): Promise<void> {
    const { document, expectedRevision } = input;
    if (this.rejectNextSave) {
      this.rejectNextSave = false;
      throw new RevisionConflictError(expectedRevision ?? 0, document.snapshot().revision);
    }
    const current = this.documents.get(document.snapshot().id)?.snapshot();
    if (expectedRevision !== null && current?.revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, current?.revision ?? expectedRevision);
    }
    this.saved.push(input);
    this.documents.set(document.snapshot().id, document);
  }
}

function createService(repository = new InMemoryDocumentRepository()): DocumentService {
  return new DocumentService(repository, repository);
}

const targetDocumentId = '00000000-0000-4000-8000-000000000002';

function createLinkedContent(sourceBlockId: string): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: sourceBlockId },
        content: [
          { type: 'text', text: 'See ' },
          {
            type: 'internalLink',
            attrs: { targetDocumentId, targetBlockId: 'target-block', label: 'Architecture' },
          },
        ],
      },
    ],
  };
}

function createAttachmentContent(assetId: string, blockId: string): EditorDocument {
  return {
    type: 'doc',
    content: [
      {
        type: 'attachment',
        attrs: {
          blockId,
          assetId,
          filename: 'architecture.pdf',
          mimeType: 'application/pdf',
          size: 42,
        },
      },
    ],
  };
}

describe('idempotent document creation', () => {
  const operationId = '00000000-0000-4000-8000-000000000099';
  it('returns one created page after an unknown response and replay with a newly generated server id', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const content = createEmptyDocument('stable-block');
    const first = await service.create(actor, {
      id: 'first' as DocumentId,
      operationId,
      title: 'HTML',
      content,
      now: new Date('2026-10-05'),
    });
    const replay = await service.create(actor, {
      id: 'retry' as DocumentId,
      operationId,
      title: 'HTML',
      content,
      now: new Date('2026-10-06'),
    });
    expect(replay).toEqual(first);
    expect(await repository.listTree(actor.workspaceId)).toHaveLength(1);
    expect(repository.saved).toHaveLength(1);
  });

  it('rejects the same operation id with different initial content or title', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const input = {
      id: 'first' as DocumentId,
      operationId,
      title: 'HTML',
      content: createEmptyDocument('stable-block'),
      now: new Date(),
    };
    await service.create(actor, input);
    await expect(service.create(actor, { ...input, id: 'retry' as DocumentId, title: 'Other' })).rejects.toBeInstanceOf(
      IdempotencyConflictError,
    );
    expect(repository.saved).toHaveLength(1);
  });

  it('scopes operation ids by workspace and actor', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const input = {
      id: 'first' as DocumentId,
      operationId,
      title: 'HTML',
      content: createEmptyDocument('stable-block'),
      now: new Date(),
    };
    await service.create(actor, input);
    await service.create({ ...actor, userId: 'user-2' as never }, { ...input, id: 'second' as DocumentId });
    expect(await repository.listTree(actor.workspaceId)).toHaveLength(2);
  });
});

describe('DocumentService', () => {
  it('trashes and restores the active subtree in one lifecycle batch', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const createdAt = new Date('2026-09-07T00:00:00Z');
    const trashedAt = new Date('2026-09-07T00:10:00Z');
    const restoredAt = new Date('2026-09-07T00:20:00Z');
    repository.seed(
      Document.create({
        id: 'root' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Root',
        content: createEmptyDocument('root-block'),
        now: createdAt,
      }),
    );
    repository.seed(
      Document.create({
        id: 'child' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Child',
        content: createEmptyDocument('child-block'),
        parentId: 'root' as DocumentId,
        now: createdAt,
      }),
    );
    repository.seed(
      Document.create({
        id: 'grandchild' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Grandchild',
        content: createEmptyDocument('grandchild-block'),
        parentId: 'child' as DocumentId,
        now: createdAt,
      }),
    );
    repository.seed(
      Document.create({
        id: 'other' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Other',
        content: createEmptyDocument('other-block'),
        now: createdAt,
      }),
    );

    const trashed = await service.trash(actor, 'root' as DocumentId, { baseRevision: 1, now: trashedAt });

    expect(trashed).toMatchObject({ id: 'root', status: 'trashed', revision: 2, trashedAt });
    expect(await service.listTree(actor)).toMatchObject([{ id: 'other' }]);
    expect(
      (await service.listTrash(actor)).map(({ id, status, revision, trashedAt: deletedAt }) => ({
        id,
        status,
        revision,
        deletedAt,
      })),
    ).toEqual(
      expect.arrayContaining([
        { id: 'root', status: 'trashed', revision: 2, deletedAt: trashedAt },
        { id: 'child', status: 'trashed', revision: 2, deletedAt: trashedAt },
        { id: 'grandchild', status: 'trashed', revision: 2, deletedAt: trashedAt },
      ]),
    );
    await expect(service.get(actor, 'child' as DocumentId)).rejects.toThrow(DocumentNotFoundError);

    const restored = await service.restoreFromTrash(actor, 'root' as DocumentId, { baseRevision: 2, now: restoredAt });

    expect(restored).toMatchObject({ id: 'root', status: 'active', revision: 3, trashedAt: null });
    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['other', 'root', 'child', 'grandchild']);
    await expect(service.listTrash(actor)).resolves.toEqual([]);
  });

  it('does not restore a descendant that was independently trashed in an earlier batch', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-07T01:00:00Z');
    repository.seed(
      Document.create({
        id: 'root' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Root',
        content: createEmptyDocument('root-block'),
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'child' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Child',
        content: createEmptyDocument('child-block'),
        parentId: 'root' as DocumentId,
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'old-trash' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Old trash',
        content: createEmptyDocument('old-trash-block'),
        parentId: 'child' as DocumentId,
        now,
      }),
    );
    await service.trash(actor, 'old-trash' as DocumentId, { baseRevision: 1, now: new Date('2026-09-07T01:01:00Z') });
    await service.trash(actor, 'root' as DocumentId, { baseRevision: 1, now: new Date('2026-09-07T01:02:00Z') });

    await service.restoreFromTrash(actor, 'root' as DocumentId, {
      baseRevision: 2,
      now: new Date('2026-09-07T01:03:00Z'),
    });

    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['root', 'child']);
    expect((await service.listTrash(actor)).map(({ id }) => id)).toEqual(['old-trash']);
  });

  it('restores a selected subtree at the root when its original parent is unavailable', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-07T02:00:00Z');
    repository.seed(
      Document.create({
        id: 'ancestor' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Ancestor',
        content: createEmptyDocument('ancestor-block'),
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'selected' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Selected',
        content: createEmptyDocument('selected-block'),
        parentId: 'ancestor' as DocumentId,
        sortOrder: 'a1',
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'child' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Child',
        content: createEmptyDocument('child-block'),
        parentId: 'selected' as DocumentId,
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'root-sibling' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Root sibling',
        content: createEmptyDocument('root-sibling-block'),
        sortOrder: 'a0',
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'root-sibling-2' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Root sibling 2',
        content: createEmptyDocument('root-sibling-2-block'),
        sortOrder: 'a0',
        now,
      }),
    );
    await service.trash(actor, 'ancestor' as DocumentId, { baseRevision: 1, now: new Date('2026-09-07T02:01:00Z') });

    const restored = await service.restoreFromTrash(actor, 'selected' as DocumentId, {
      baseRevision: 2,
      now: new Date('2026-09-07T02:02:00Z'),
    });

    expect(restored).toMatchObject({ parentId: null, status: 'active' });
    expect((await service.listTree(actor)).map(({ id, parentId }) => ({ id, parentId }))).toEqual([
      { id: 'root-sibling', parentId: null },
      { id: 'root-sibling-2', parentId: null },
      { id: 'selected', parentId: null },
      { id: 'child', parentId: 'selected' },
    ]);
    expect(
      (await service.listTree(actor))
        .filter(({ parentId }) => parentId === null)
        .every(({ manualSortOrder }) => !manualSortOrder),
    ).toBe(true);
    expect((await service.listTrash(actor)).map(({ id }) => id)).toEqual(['ancestor']);
  });

  it('rejects stale lifecycle revisions without changing the subtree', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-07T03:00:00Z');
    repository.seed(
      Document.create({
        id: 'root' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Root',
        content: createEmptyDocument('root-block'),
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'child' as DocumentId,
        workspaceId: actor.workspaceId,
        title: 'Child',
        content: createEmptyDocument('child-block'),
        parentId: 'root' as DocumentId,
        now,
      }),
    );

    await expect(service.trash(actor, 'root' as DocumentId, { baseRevision: 2, now })).rejects.toThrow(
      RevisionConflictError,
    );
    expect((await service.listTree(actor)).map(({ id, revision }) => ({ id, revision }))).toEqual([
      { id: 'root', revision: 1 },
      { id: 'child', revision: 1 },
    ]);
    await service.trash(actor, 'root' as DocumentId, { baseRevision: 1, now });
    await expect(service.restoreFromTrash(actor, 'root' as DocumentId, { baseRevision: 1, now })).rejects.toThrow(
      RevisionConflictError,
    );
    expect((await service.listTrash(actor)).map(({ revision }) => revision)).toEqual([2, 2]);
  });
  it.each([
    { before: 'a', parent: null, want: ['moving', 'a', 'b', 'c'] },
    { before: 'b', parent: null, want: ['a', 'moving', 'b', 'c'] },
    { before: 'c', parent: null, want: ['a', 'b', 'moving', 'c'] },
    { before: null, parent: null, want: ['a', 'b', 'c', 'moving'] },
    { before: 'b', parent: 'parent', want: ['a', 'moving', 'b', 'c'] },
  ])('moves among legacy equal keys before $before under $parent', async ({ before, parent, want }) => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    for (const id of ['c', 'a', 'b', 'moving', ...(parent ? ['parent'] : [])]) {
      repository.seed(
        Document.create({
          id: id as DocumentId,
          workspaceId: actor.workspaceId,
          title: id,
          content: createEmptyDocument(`block-${id}`),
          parentId: (['a', 'b', 'c'].includes(id) ? parent : null) as DocumentId | null,
          sortOrder: 'a0',
          now,
        }),
      );
    }

    await service.move(actor, 'moving' as DocumentId, {
      baseRevision: 1,
      targetParentId: parent as DocumentId | null,
      beforeDocumentId: before as DocumentId | null,
      now,
    });

    const siblings = (await service.listTree(actor)).filter(item => item.parentId === parent);
    expect(siblings.map(({ id }) => id)).toEqual(want);
    expect(new Set(siblings.map(({ sortOrder }) => sortOrder)).size).toBe(siblings.length);
  });

  it('keeps simultaneous creates automatic and lists them by natural title order', async () => {
    const repository = new InMemoryDocumentRepository();
    const firstService = createService(repository);
    const secondService = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    const created = await Promise.all(
      [firstService, secondService].map((service, index) =>
        service.create(actor, {
          id: `created-${index}` as DocumentId,
          title: index === 0 ? 'Created 10' : 'Created 2',
          content: createEmptyDocument(`block-${index}`),
          now,
        }),
      ),
    );

    expect(created.map(({ manualSortOrder }) => manualSortOrder)).toEqual([false, false]);
    expect((await firstService.listTree(actor)).map(({ id }) => id)).toEqual(['created-1', 'created-0']);
  });

  it('repairs legacy keys on create and rejects a stale save that would restore an old sibling key', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    for (const id of ['b', 'a']) {
      repository.seed(
        Document.create({
          id: id as DocumentId,
          workspaceId: actor.workspaceId,
          title: id,
          content: createEmptyDocument(`block-${id}`),
          manualSortOrder: true,
          now,
        }),
      );
    }
    await service.create(actor, { id: 'c' as DocumentId, title: 'c', content: createEmptyDocument('block-c'), now });

    const repaired = await service.get(actor, 'b' as DocumentId);
    expect(repaired).toMatchObject({ revision: 2, sortOrder: 'a1', content: createEmptyDocument('block-b') });
    await expect(
      service.update(actor, 'b' as DocumentId, { baseRevision: 1, title: 'Stale save', now }),
    ).rejects.toThrow(RevisionConflictError);
    expect((await service.listTree(actor)).map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: 'a', sortOrder: 'a0' },
      { id: 'b', sortOrder: 'a1' },
      { id: 'c', sortOrder: 'a2' },
    ]);
  });

  it('freezes the current title order on the first drag and keeps it after later renames', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    for (const [id, title, sortOrder] of [
      ['ten', '页面 10', 'a0'],
      ['alpha', '页面 A', 'a1'],
      ['two', '页面 2', 'a2'],
    ] as const) {
      repository.seed(
        Document.create({
          id: id as DocumentId,
          workspaceId: actor.workspaceId,
          title,
          content: createEmptyDocument(`block-${id}`),
          sortOrder,
          now,
        }),
      );
    }

    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['two', 'ten', 'alpha']);

    await service.move(actor, 'alpha' as DocumentId, {
      baseRevision: 1,
      targetParentId: null,
      beforeDocumentId: 'two' as DocumentId,
      now: new Date('2026-09-05T00:01:00Z'),
    });
    expect((await service.listTree(actor)).map(({ id, manualSortOrder }) => ({ id, manualSortOrder }))).toEqual([
      { id: 'alpha', manualSortOrder: true },
      { id: 'two', manualSortOrder: true },
      { id: 'ten', manualSortOrder: true },
    ]);

    const ten = await service.get(actor, 'ten' as DocumentId);
    await service.update(actor, 'ten' as DocumentId, {
      baseRevision: ten.revision,
      title: '页面 1',
      now: new Date('2026-09-05T00:02:00Z'),
    });
    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['alpha', 'two', 'ten']);
  });

  it('serializes opposite concurrent moves so exactly one fails and every page stays reachable', async () => {
    const repository = new InMemoryDocumentRepository();
    const services = [createService(repository), createService(repository)];
    const now = new Date('2026-09-05T00:00:00Z');
    for (const id of ['a', 'b']) {
      repository.seed(
        Document.create({
          id: id as DocumentId,
          workspaceId: actor.workspaceId,
          title: id,
          content: createEmptyDocument(`block-${id}`),
          now,
        }),
      );
    }

    const results = await Promise.allSettled([
      services[0]!.move(actor, 'a' as DocumentId, {
        baseRevision: 1,
        targetParentId: 'b' as DocumentId,
        beforeDocumentId: null,
        now,
      }),
      services[1]!.move(actor, 'b' as DocumentId, {
        baseRevision: 1,
        targetParentId: 'a' as DocumentId,
        beforeDocumentId: null,
        now,
      }),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(result => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(DocumentTreeCycleError);
    const tree = await services[0]!.listTree(actor);
    expect(tree.filter(({ parentId }) => parentId === null)).toHaveLength(1);
    expect(tree.map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('creates an active document in the actor workspace at revision 1', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const content = createLinkedContent('block-1');

    const created = await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content,
      now: new Date('2026-09-05T00:00:00Z'),
    });

    expect(created).toMatchObject({
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: 'First page',
      revision: 1,
      status: 'active',
    });
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]).toMatchObject({
      expectedRevision: null,
      history: { actorId: actor.userId, source: 'web', reason: 'initial', now: new Date('2026-09-05T00:00:00Z') },
    });
    expect(repository.saved[0]?.document.snapshot()).toEqual(created);
  });

  it('passes canonical attachment content to the writer', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const assetId = '00000000-0000-4000-8000-000000000010';

    await service.create(actor, {
      id: 'doc-with-asset' as never,
      title: 'Architecture',
      content: createAttachmentContent(assetId, 'attachment-block'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    expect(repository.saved[0]?.document.snapshot().content).toEqual(
      createAttachmentContent(assetId, 'attachment-block'),
    );
  });

  it('reports a missing document only within the actor workspace', async () => {
    const service = createService();

    await expect(service.get(actor, 'missing' as never)).rejects.toThrow(DocumentNotFoundError);
  });

  it('saves the updated aggregate using the requested base revision', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    const updated = await service.update(actor, 'doc-1' as never, {
      baseRevision: 1,
      content: createLinkedContent('block-2'),
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(updated).toMatchObject({ revision: 2, content: createLinkedContent('block-2') });
    expect(repository.saved[1]).toMatchObject({
      expectedRevision: 1,
      history: { actorId: actor.userId, source: 'web', reason: 'interval', now: new Date('2026-09-05T00:01:00Z') },
    });
    expect(repository.saved[1]?.document.snapshot()).toEqual(updated);
  });

  it('does not leak an update into the repository aggregate when save rejects its compare-and-set', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });
    const before = await service.get(actor, 'doc-1' as never);
    repository.rejectNextSave = true;

    await expect(
      service.update(actor, 'doc-1' as never, {
        baseRevision: 1,
        content: createEmptyDocument('block-2'),
        now: new Date('2026-09-05T00:01:00Z'),
      }),
    ).rejects.toThrow(RevisionConflictError);

    await expect(service.get(actor, 'doc-1' as never)).resolves.toEqual(before);
  });

  it('persists a title and content update as one revision', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    const updated = await service.update(actor, 'doc-1' as never, {
      baseRevision: 1,
      title: 'Renamed page',
      content: createEmptyDocument('block-2'),
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(updated).toMatchObject({
      title: 'Renamed page',
      content: createEmptyDocument('block-2'),
      revision: 2,
    });
    expect(repository.saved[1]?.expectedRevision).toBe(1);
  });

  it('creates a child below an existing parent', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const parentId = 'parent' as never;
    const childId = 'child' as never;
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: parentId,
      title: 'Parent',
      content: createEmptyDocument('block-parent'),
      now,
    });

    await service.create(actor, {
      id: childId,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId,
      now,
    });

    expect((await service.get(actor, childId)).parentId).toBe(parentId);
  });

  it('rejects creating a child below an unknown parent in the actor workspace', async () => {
    const service = createService();

    await expect(
      service.create(actor, {
        id: 'child' as never,
        title: 'Child',
        content: createEmptyDocument('block-child'),
        parentId: 'missing-parent' as never,
        now: new Date('2026-09-05T00:00:00Z'),
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('lists active pages in parent-before-child tree order', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const parentId = 'parent' as never;
    const childId = 'child' as never;
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: parentId, title: 'Parent', content: createEmptyDocument('block-parent'), now });
    await service.create(actor, {
      id: childId,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId,
      now,
    });

    const tree = await service.listTree(actor);

    expect(tree.map(({ id }) => id)).toEqual([parentId, childId]);
  });

  it('orders sibling keys with native case-sensitive comparison', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    repository.seed(
      Document.create({
        id: 'upper' as never,
        workspaceId: actor.workspaceId,
        title: 'Uppercase key',
        content: createEmptyDocument('block-upper'),
        sortOrder: 'aZ',
        manualSortOrder: true,
        now,
      }),
    );
    repository.seed(
      Document.create({
        id: 'lower' as never,
        workspaceId: actor.workspaceId,
        title: 'Lowercase key',
        content: createEmptyDocument('block-lower'),
        sortOrder: 'aa',
        manualSortOrder: true,
        now,
      }),
    );

    expect('aZ' < 'aa').toBe(true);
    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['upper', 'lower']);
  });

  it('moves a page before a root sibling with an earlier fractional key', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const parentId = 'parent' as never;
    const childId = 'child' as never;
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: parentId, title: 'Parent', content: createEmptyDocument('block-parent'), now });
    await service.create(actor, {
      id: childId,
      title: 'Child',
      content: createLinkedContent('block-child'),
      parentId,
      now,
    });
    const tree = await service.listTree(actor);

    const result = await service.move(actor, childId, {
      baseRevision: 1,
      targetParentId: null,
      beforeDocumentId: parentId,
      now,
    });

    expect(result.parentId).toBeNull();
    expect(result.sortOrder < tree[0]!.sortOrder).toBe(true);
    expect(repository.saved.at(-1)).toMatchObject({
      expectedRevision: 1,
    });
    expect(repository.saved.at(-1)?.document.snapshot()).toEqual(result);
  });

  it('rejects an unknown target parent in the actor workspace', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: 'moving' as never,
      title: 'Moving',
      content: createEmptyDocument('block-moving'),
      now,
    });

    await expect(
      service.move(actor, 'moving' as never, {
        baseRevision: 1,
        targetParentId: 'missing-parent' as never,
        beforeDocumentId: null,
        now,
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('rejects a before document outside the target sibling set', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: 'parent' as never,
      title: 'Parent',
      content: createEmptyDocument('block-parent'),
      now,
    });
    await service.create(actor, {
      id: 'child' as never,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId: 'parent' as never,
      now,
    });

    await expect(
      service.move(actor, 'child' as never, {
        baseRevision: 1,
        targetParentId: 'parent' as never,
        beforeDocumentId: 'parent' as never,
        now,
      }),
    ).rejects.toThrow('not a sibling');
  });

  it('does not accept a target parent from another workspace', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: 'moving' as never,
      title: 'Moving',
      content: createEmptyDocument('block-moving'),
      now,
    });
    repository.seed(
      Document.create({
        id: 'other-workspace-parent' as never,
        workspaceId: 'ws-2' as never,
        title: 'Other workspace parent',
        content: createEmptyDocument('block-other'),
        now,
      }),
    );

    await expect(
      service.move(actor, 'moving' as never, {
        baseRevision: 1,
        targetParentId: 'other-workspace-parent' as never,
        beforeDocumentId: null,
        now,
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('rejects a move beneath a descendant', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: 'parent' as never,
      title: 'Parent',
      content: createEmptyDocument('block-parent'),
      now,
    });
    await service.create(actor, {
      id: 'child' as never,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId: 'parent' as never,
      now,
    });

    await expect(
      service.move(actor, 'parent' as never, {
        baseRevision: 1,
        targetParentId: 'child' as never,
        beforeDocumentId: null,
        now,
      }),
    ).rejects.toThrow(DocumentTreeCycleError);
  });

  it('rejects a move from a stale base revision', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, {
      id: 'moving' as never,
      title: 'Moving',
      content: createEmptyDocument('block-moving'),
      now,
    });
    await service.update(actor, 'moving' as never, {
      baseRevision: 1,
      title: 'Updated first',
      now,
    });

    await expect(
      service.move(actor, 'moving' as never, {
        baseRevision: 1,
        targetParentId: null,
        beforeDocumentId: null,
        now,
      }),
    ).rejects.toThrow(RevisionConflictError);
  });
});
