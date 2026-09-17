import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { Document } from '../../src/modules/knowledge/domain/document';

export class InMemoryDocumentStore {
  readonly documents = new Map<DocumentId, Document>();

  seed(document: Document): void {
    this.documents.set(document.snapshot().id, document);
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
}
