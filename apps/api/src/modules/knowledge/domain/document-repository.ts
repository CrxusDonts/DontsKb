import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { Document } from './document';

export interface DocumentRepository {
  findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null>;
  listActive(workspaceId: WorkspaceId): Promise<readonly Document[]>;
  save(document: Document, expectedRevision: number | null): Promise<void>;
}
