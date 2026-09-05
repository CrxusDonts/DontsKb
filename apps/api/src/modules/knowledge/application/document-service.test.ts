import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
import { DocumentTreeCycleError } from '../domain/document-tree';
import { DocumentNotFoundError, RevisionConflictError } from './knowledge-errors';
import { DocumentService } from './document-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'ws-1' as never,
} satisfies ActorContext;

class InMemoryDocumentRepository implements DocumentRepository {
  readonly saved: Array<{ document: Document; expectedRevision: number | null }> = [];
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

  async save(document: Document, expectedRevision: number | null): Promise<void> {
    if (this.rejectNextSave) {
      this.rejectNextSave = false;
      throw new RevisionConflictError(expectedRevision ?? 0, document.snapshot().revision);
    }
    this.saved.push({ document, expectedRevision });
    this.documents.set(document.snapshot().id, document);
  }
}

describe('DocumentService', () => {
  it('creates an active document in the actor workspace at revision 1', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = new DocumentService(repository);

    const created = await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content: createEmptyDocument('block-1'),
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
    expect(repository.saved[0]?.expectedRevision).toBeNull();
  });

  it('reports a missing document only within the actor workspace', async () => {
    const service = new DocumentService(new InMemoryDocumentRepository());

    await expect(service.get(actor, 'missing' as never)).rejects.toThrow(DocumentNotFoundError);
  });

  it('saves the updated aggregate using the requested base revision', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = new DocumentService(repository);
    await service.create(actor, {
      id: 'doc-1' as never,
      title: 'First page',
      content: createEmptyDocument('block-1'),
      now: new Date('2026-09-05T00:00:00Z'),
    });

    const updated = await service.update(actor, 'doc-1' as never, {
      baseRevision: 1,
      content: createEmptyDocument('block-2'),
      now: new Date('2026-09-05T00:01:00Z'),
    });

    expect(updated).toMatchObject({ revision: 2, content: createEmptyDocument('block-2') });
    expect(repository.saved[1]).toMatchObject({ expectedRevision: 1 });
    expect(repository.saved[1]?.document.snapshot()).toMatchObject({ revision: 2 });
  });

  it('does not leak an update into the repository aggregate when save rejects its compare-and-set', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = new DocumentService(repository);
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
    const service = new DocumentService(repository);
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
    const service = new DocumentService(repository);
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
    const service = new DocumentService(new InMemoryDocumentRepository());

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
    const service = new DocumentService(repository);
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
    const service = new DocumentService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    await repository.save(Document.create({
      id: 'upper' as never,
      workspaceId: actor.workspaceId,
      title: 'Uppercase key',
      content: createEmptyDocument('block-upper'),
      sortOrder: 'aZ',
      now,
    }), null);
    await repository.save(Document.create({
      id: 'lower' as never,
      workspaceId: actor.workspaceId,
      title: 'Lowercase key',
      content: createEmptyDocument('block-lower'),
      sortOrder: 'aa',
      now,
    }), null);

    expect('aZ' < 'aa').toBe(true);
    expect((await service.listTree(actor)).map(({ id }) => id)).toEqual(['upper', 'lower']);
  });

  it('moves a page before a root sibling with an earlier fractional key', async () => {
    const repository = new InMemoryDocumentRepository();
    const service = new DocumentService(repository);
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

    const result = await service.move(actor, childId, {
      baseRevision: 1,
      targetParentId: null,
      beforeDocumentId: parentId,
      now,
    });

    expect(result.parentId).toBeNull();
    expect(result.sortOrder < tree[0]!.sortOrder).toBe(true);
  });

  it('rejects an unknown target parent in the actor workspace', async () => {
    const service = new DocumentService(new InMemoryDocumentRepository());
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
    const service = new DocumentService(new InMemoryDocumentRepository());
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
    const service = new DocumentService(repository);
    const now = new Date('2026-09-05T00:00:00Z');
    await service.create(actor, { id: 'moving' as never, title: 'Moving', content: createEmptyDocument('block-moving'), now });
    await repository.save(Document.create({
      id: 'other-workspace-parent' as never,
      workspaceId: 'ws-2' as never,
      title: 'Other workspace parent',
      content: createEmptyDocument('block-other'),
      now,
    }), null);

    await expect(service.move(actor, 'moving' as never, {
      baseRevision: 1,
      targetParentId: 'other-workspace-parent' as never,
      beforeDocumentId: null,
      now,
    })).rejects.toThrow(DocumentNotFoundError);
  });

  it('rejects a move beneath a descendant', async () => {
    const service = new DocumentService(new InMemoryDocumentRepository());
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
    const service = new DocumentService(new InMemoryDocumentRepository());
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
