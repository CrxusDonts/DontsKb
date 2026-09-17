import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { Document } from './document';

import type { DocumentTreeSnapshot } from './document-tree-state';

export interface DocumentRepository {
  listTree(workspaceId: WorkspaceId, includeTrashed?: boolean): Promise<readonly DocumentTreeSnapshot[]>;
  findById(workspaceId: WorkspaceId, id: DocumentId): Promise<Document | null>;
  listActive(workspaceId: WorkspaceId): Promise<readonly Document[]>;
  listTrashed(workspaceId: WorkspaceId): Promise<readonly Document[]>;
}
