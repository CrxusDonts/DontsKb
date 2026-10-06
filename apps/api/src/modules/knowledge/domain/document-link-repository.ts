import type { DocumentId, WorkspaceId } from '@dontskb/shared';

export type Backlink = {
  sourceDocumentId: DocumentId;
  sourceTitle: string;
  sourceExcerpt?: string;
  sourceBlockId: string;
  targetBlockId: string | null;
};

export interface DocumentLinkRepository {
  listBacklinks(workspaceId: WorkspaceId, targetDocumentId: DocumentId): Promise<readonly Backlink[]>;
}
