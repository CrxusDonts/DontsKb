import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { Document } from './document';

export interface DocumentRepository {
  findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null>;
  save(document: Document, expectedRevision: number | null): Promise<void>;
}
