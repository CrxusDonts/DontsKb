import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../../../../../src/modules/knowledge/domain/document';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';
import { DocumentTreeCycleError } from '../../../../../src/modules/knowledge/domain/document-tree';
import type { DocumentTreeMutation, DocumentWritePort } from '../../../../../src/modules/knowledge/application/document-write-port';
import { DocumentNotFoundError, RevisionConflictError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { DocumentService } from '../../../../../src/modules/knowledge/application/document-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'ws-1' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository implements DocumentRepository, DocumentWritePort {
  readonly saved: Parameters<DocumentWritePort['persist']>[0][] = [];
  rejectNextSave = false;
  private readonly documents = new Map<DocumentId, Document>();
  private readonly treeWrites = new Map<WorkspaceId, Promise<void>>();

  async mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation) {
    const previous = this.treeWrites.get(workspaceId) ?? Promise.resolve();
    const result = previous.then(async () => {
      const before = new Map([...this.documents].filter(([, document]) => document.snapshot().workspaceId === workspaceId));
      const savedBefore = new Set(this.saved);
      try {
        const change = mutation((await this.listActive(workspaceId)).map((document) => document.snapshot()));
        for (const write of change.writes) {
          await this.persist(write);
        }
        return change.document;
      } catch (error) {
        for (const [id, document] of this.documents) {
          if (document.snapshot().workspaceId === workspaceId) this.documents.delete(id);
        }
        for (const [id, document] of before) this.documents.set(id, document);
        for (let index = this.saved.length - 1; index >= 0; index -= 1) {
          if (this.saved[index]!.document.snapshot().workspaceId === workspaceId && !savedBefore.has(this.saved[index]!)) {
            this.saved.splice(index, 1);
          }
        }
        throw error;
      }
    });
    this.treeWrites.set(workspaceId, result.then(() => undefined, () => undefined));
    return result;
  }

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
    content: [{
      type: 'paragraph',
      attrs: { blockId: sourceBlockId },
      content: [
        { type: 'text', text: 'See ' },
        {
          type: 'internalLink',
          attrs: { targetDocumentId, targetBlockId: 'target-block', label: 'Architecture' },
        },
      ],
    }],
  };
}

function createAttachmentContent(assetId: string, blockId: string): EditorDocument {
  return {
    type: 'doc',
    content: [{
      type: 'attachment',
      attrs: {
        blockId,
        assetId,
        filename: 'architecture.pdf',
        mimeType: 'application/pdf',
        size: 42,
      },
    }],
  };
}

describe('DocumentService', () => {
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
      repository.seed(Document.create({
        id: id as DocumentId,
        workspaceId: actor.workspaceId,
        title: id,
        content: createEmptyDocument(`block-${id}`),
        parentId: (['a', 'b', 'c'].includes(id) ? parent : null) as DocumentId | null,
        sortOrder: 'a0',
        now,
      }));
    }

    await service.move(actor, 'moving' as DocumentId, {
      baseRevision: 1,
      targetParentId: parent as DocumentId | null,
      beforeDocumentId: before as DocumentId | null,
      now,
    });

    const siblings = (await service.listTree(actor)).filter((item) => item.parentId === parent);
    expect(siblings.map(({ id }) => id)).toEqual(want);
    expect(new Set(siblings.map(({ sortOrder }) => sortOrder)).size).toBe(siblings.length);
  });

  it('allocates distinct ordered keys for simultaneous creates in one workspace', async () => {
    const repository = new InMemoryDocumentRepository();
    const firstService = createService(repository);
    const secondService = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    const created = await Promise.all([firstService, secondService].map((service, index) => service.create(actor, {
      id: `created-${index}` as DocumentId,
      title: `Created ${index}`,
      content: createEmptyDocument(`block-${index}`),
      now,
    })));

    expect(created.map(({ sortOrder }) => sortOrder)).toEqual(['a0', 'a1']);
  });

  it('repairs legacy keys on create and rejects a stale save that would restore an old sibling key', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    for (const id of ['b', 'a']) {
      repository.seed(Document.create({
        id: id as DocumentId, workspaceId: actor.workspaceId, title: id,
        content: createEmptyDocument(`block-${id}`), now,
      }));
    }
    await service.create(actor, { id: 'c' as DocumentId, title: 'c', content: createEmptyDocument('block-c'), now });

    const repaired = await service.get(actor, 'b' as DocumentId);
    expect(repaired).toMatchObject({ revision: 2, sortOrder: 'a1', content: createEmptyDocument('block-b') });
    await expect(service.update(actor, 'b' as DocumentId, { baseRevision: 1, title: 'Stale save', now })).rejects.toThrow(RevisionConflictError);
    expect((await service.listTree(actor)).map(({ id, sortOrder }) => ({ id, sortOrder }))).toEqual([
      { id: 'a', sortOrder: 'a0' }, { id: 'b', sortOrder: 'a1' }, { id: 'c', sortOrder: 'a2' },
    ]);
  });

  it('serializes opposite concurrent moves so exactly one fails and every page stays reachable', async () => {
    const repository = new InMemoryDocumentRepository();
    const services = [createService(repository), createService(repository)];
    const now = new Date('2026-09-05T00:00:00Z');
    for (const id of ['a', 'b']) {
      repository.seed(Document.create({
        id: id as DocumentId,
        workspaceId: actor.workspaceId,
        title: id,
        content: createEmptyDocument(`block-${id}`),
        now,
      }));
    }

    const results = await Promise.allSettled([
      services[0]!.move(actor, 'a' as DocumentId, {
        baseRevision: 1, targetParentId: 'b' as DocumentId, beforeDocumentId: null, now,
      }),
      services[1]!.move(actor, 'b' as DocumentId, {
        baseRevision: 1, targetParentId: 'a' as DocumentId, beforeDocumentId: null, now,
      }),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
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
      links: [{ sourceBlockId: 'block-1', targetDocumentId, targetBlockId: 'target-block' }],
      searchBlocks: [{ blockId: 'block-1', text: 'See Architecture' }],
    });
    expect(repository.saved[0]?.document.snapshot()).toEqual(created);
  });

  it('always prepares canonical asset references and searchable attachment filenames for document writes', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const assetId = '00000000-0000-4000-8000-000000000010';

    await service.create(actor, {
      id: 'doc-with-asset' as never,
      title: 'Architecture',
      content: createAttachmentContent(assetId, 'attachment-block'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    expect(repository.saved[0]).toMatchObject({
      assetReferences: [{ assetId, blockId: 'attachment-block' }],
      searchBlocks: [{ blockId: 'attachment-block', text: 'architecture.pdf' }],
    });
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
      links: [{ sourceBlockId: 'block-2', targetDocumentId, targetBlockId: 'target-block' }],
      searchBlocks: [{ blockId: 'block-2', text: 'See Architecture' }],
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

    await expect(service.update(actor, 'doc-1' as never, {
      baseRevision: 1,
      content: createEmptyDocument('block-2'),
      now: new Date('2026-09-05T00:01:00Z'),
    })).rejects.toThrow(RevisionConflictError);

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

    await expect(service.create(actor, {
      id: 'child' as never,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId: 'missing-parent' as never,
      now: new Date('2026-09-05T00:00:00Z'),
    })).rejects.toThrow(DocumentNotFoundError);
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
    repository.seed(Document.create({
      id: 'upper' as never,
      workspaceId: actor.workspaceId,
      title: 'Uppercase key',
      content: createEmptyDocument('block-upper'),
      sortOrder: 'aZ',
      now,
    }));
    repository.seed(Document.create({
      id: 'lower' as never,
      workspaceId: actor.workspaceId,
      title: 'Lowercase key',
      content: createEmptyDocument('block-lower'),
      sortOrder: 'aa',
      now,
    }));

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
      links: [{ sourceBlockId: 'block-child', targetDocumentId, targetBlockId: 'target-block' }],
      searchBlocks: [{ blockId: 'block-child', text: 'See Architecture' }],
    });
    expect(repository.saved.at(-1)?.document.snapshot()).toEqual(result);
  });

  it('rejects an unknown target parent in the actor workspace', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'moving' as never, title: 'Moving', content: createEmptyDocument('block-moving'), now });

    await expect(service.move(actor, 'moving' as never, {
      baseRevision: 1,
      targetParentId: 'missing-parent' as never,
      beforeDocumentId: null,
      now,
    })).rejects.toThrow(DocumentNotFoundError);
  });

  it('rejects a before document outside the target sibling set', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'parent' as never, title: 'Parent', content: createEmptyDocument('block-parent'), now });
    await service.create(actor, {
      id: 'child' as never,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId: 'parent' as never,
      now,
    });

    await expect(service.move(actor, 'child' as never, {
      baseRevision: 1,
      targetParentId: 'parent' as never,
      beforeDocumentId: 'parent' as never,
      now,
    })).rejects.toThrow('not a sibling');
  });

  it('does not accept a target parent from another workspace', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = createService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'moving' as never, title: 'Moving', content: createEmptyDocument('block-moving'), now });
    repository.seed(Document.create({
      id: 'other-workspace-parent' as never,
      workspaceId: 'ws-2' as never,
      title: 'Other workspace parent',
      content: createEmptyDocument('block-other'),
      now,
    }));

    await expect(service.move(actor, 'moving' as never, {
      baseRevision: 1,
      targetParentId: 'other-workspace-parent' as never,
      beforeDocumentId: null,
      now,
    })).rejects.toThrow(DocumentNotFoundError);
  });

  it('rejects a move beneath a descendant', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'parent' as never, title: 'Parent', content: createEmptyDocument('block-parent'), now });
    await service.create(actor, {
      id: 'child' as never,
      title: 'Child',
      content: createEmptyDocument('block-child'),
      parentId: 'parent' as never,
      now,
    });

    await expect(service.move(actor, 'parent' as never, {
      baseRevision: 1,
      targetParentId: 'child' as never,
      beforeDocumentId: null,
      now,
    })).rejects.toThrow(DocumentTreeCycleError);
  });

  it('rejects a move from a stale base revision', async () => {
    const service = createService();
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'moving' as never, title: 'Moving', content: createEmptyDocument('block-moving'), now });
    await service.update(actor, 'moving' as never, {
      baseRevision: 1,
      title: 'Updated first',
      now,
    });

    await expect(service.move(actor, 'moving' as never, {
      baseRevision: 1,
      targetParentId: null,
      beforeDocumentId: null,
      now,
    })).rejects.toThrow(RevisionConflictError);
  });
});
