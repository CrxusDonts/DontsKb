import type { AssetReference, InternalDocumentLink, SearchBlock } from '@dontskb/editor';
import type { WorkspaceId } from '@dontskb/shared';

import type { Document, DocumentSnapshot } from '../domain/document';

export type DocumentWrite = {
  document: Document;
  expectedRevision: number | null;
  links: readonly InternalDocumentLink[];
  assetReferences?: readonly AssetReference[];
  searchBlocks: readonly SearchBlock[];
};

export type DocumentTreeMutation = (current: readonly DocumentSnapshot[]) => {
  document: DocumentSnapshot;
  writes: readonly DocumentWrite[];
};

export interface DocumentWritePort {
  persist(input: DocumentWrite): Promise<void>;

  /** Serialize same-workspace tree writes, read fresh state, then atomically apply every CAS and projection. */
  mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation): Promise<DocumentSnapshot>;
}
