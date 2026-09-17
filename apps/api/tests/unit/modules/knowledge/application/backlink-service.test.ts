import type { ActorContext, DocumentId, WorkspaceId } from '@dontskb/shared';
import { describe, expect, it } from 'vitest';

import type { Document } from '../../../../../src/modules/knowledge/domain/document';
import type {
  Backlink,
  DocumentLinkRepository,
} from '../../../../../src/modules/knowledge/domain/document-link-repository';
import type { DocumentRepository } from '../../../../../src/modules/knowledge/domain/document-repository';
import { DocumentNotFoundError } from '../../../../../src/modules/knowledge/application/knowledge-errors';
import { BacklinkService } from '../../../../../src/modules/knowledge/application/backlink-service';

const actor = {
  userId: 'user-1' as never,
  workspaceId: 'workspace-1' as never,
} satisfies ActorContext;

const targetDocumentId = 'target-document' as DocumentId;

class StubDocumentRepository implements DocumentRepository {
  constructor(private readonly target: Document | null) {}

  async findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null> {
    return workspaceId === actor.workspaceId && id === targetDocumentId ? this.target : null;
  }

  async listTree() {
    return [];
  }

  async listActive(): Promise<readonly Document[]> {
    return [];
  }

  async listTrashed(): Promise<readonly Document[]> {
    return [];
  }
}

class RecordingDocumentLinkRepository implements DocumentLinkRepository {
  requested: { workspaceId: WorkspaceId; targetDocumentId: DocumentId } | undefined;

  constructor(private readonly backlinks: readonly Backlink[]) {}

  async listBacklinks(workspaceId: WorkspaceId, requestedTargetId: DocumentId): Promise<readonly Backlink[]> {
    this.requested = { workspaceId, targetDocumentId: requestedTargetId };
    return this.backlinks;
  }
}

describe('BacklinkService', () => {
  it('lists active source backlinks scoped by the actor workspace with block locations', async () => {
    const backlinks = [
      {
        sourceDocumentId: 'source-document' as DocumentId,
        sourceTitle: 'Source title',
        sourceBlockId: 'source-block',
        targetBlockId: 'target-block',
      },
    ] satisfies readonly Backlink[];
    const links = new RecordingDocumentLinkRepository(backlinks);
    const target = {} as Document;
    const service = new BacklinkService(new StubDocumentRepository(target), links);

    await expect(service.list(actor, targetDocumentId)).resolves.toEqual(backlinks);
    expect(links.requested).toEqual({ workspaceId: actor.workspaceId, targetDocumentId });
  });

  it('does not query backlinks when the target is absent from the actor workspace', async () => {
    const links = new RecordingDocumentLinkRepository([]);
    const service = new BacklinkService(new StubDocumentRepository(null), links);

    await expect(service.list(actor, targetDocumentId)).rejects.toThrow(DocumentNotFoundError);
    expect(links.requested).toBeUndefined();
  });
});
