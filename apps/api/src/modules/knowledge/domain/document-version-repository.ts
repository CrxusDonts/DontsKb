import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { DocumentVersion, DocumentVersionId, DocumentVersionMetadata } from './document-version';

export type DocumentVersionCursor = {
  createdAt: Date;
  id: DocumentVersionId;
};

export type DocumentVersionPage = {
  items: readonly DocumentVersionMetadata[];
  nextCursor: string | null;
};

export interface DocumentVersionRepository {
  list(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
    options: { limit: number; cursor?: DocumentVersionCursor },
  ): Promise<DocumentVersionPage>;

  findVersion(
    workspaceId: WorkspaceId,
    documentId: DocumentId,
    versionId: DocumentVersionId,
  ): Promise<DocumentVersion | null>;
}
