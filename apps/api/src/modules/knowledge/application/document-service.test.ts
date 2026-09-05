import { createEmptyDocument, type EditorDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { DocumentTreeCycleError } from '../domain/document-tree';
import type { DocumentWritePort } from './document-write-port';
import { DocumentNotFoundError, RevisionConflictError } from './knowledge-errors';
import { DocumentService } from './document-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'ws-1' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository implements DocumentRepository, DocumentWritePort {
  readonly saved: Parameters<DocumentWritePort['persist']>[0][] = [];
  rejectNextSave = false;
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

  seed(document: Document): void {
    this.documents.set(document.snapshot().id, document);
  }

  async persist(input: Parameters<DocumentWritePort['persist']>[0]): Promise<void> {
    const { document, expectedRevision } = input;
    if (this.rejectNextSave) {
      this.rejectNextSave = false;
      throw new RevisionConflictError(expectedRevision ?? 0, document.snapshot().revision);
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

describe('DocumentService', () => {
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
      links: [{ sourceBlockId: 'block-1', targetDocumentId, targetBlockId: 'target-block' }],
      searchBlocks: [{ blockId: 'block-1', text: 'See Architecture' }],
    });
    expect(repository.saved[0]?.document.snapshot()).toEqual(created);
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
