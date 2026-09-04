import { createEmptyDocument } from '@dontskb/editor';
import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import type { Document } from '../domain/document';
import type { DocumentRepository } from '../domain/document-repository';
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
});
