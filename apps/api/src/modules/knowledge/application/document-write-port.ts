import type { AssetReference, InternalDocumentLink, SearchBlock } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';

import type { Document, DocumentSnapshot } from '../domain/document';
import type { DocumentVersionId, DocumentVersionMetadata, DocumentVersionSource } from '../domain/document-version';

export type DocumentWrite = {
  document: Document;
  expectedRevision: number | null;
  links: readonly InternalDocumentLink[];
  assetReferences?: readonly AssetReference[];
  searchBlocks: readonly SearchBlock[];
  tags?: readonly string[];
  history?: {
    actorId: UserId;
    source: DocumentVersionSource;
    reason: 'initial' | 'interval';
    now: Date;
  };
};

export type DocumentTreeMutation = (current: readonly DocumentSnapshot[]) => {
  document: DocumentSnapshot;
  writes: readonly DocumentWrite[];
};

export type DocumentTreeMutationOptions = {
  includeTrashed?: boolean;
};

export interface DocumentWritePort {
  persist(input: DocumentWrite): Promise<void>;

  /** Serialize same-workspace tree writes, read fresh state, then atomically apply every CAS and projection. */
  mutateTree(workspaceId: WorkspaceId, mutation: DocumentTreeMutation, options?: DocumentTreeMutationOptions): Promise<DocumentSnapshot>;
}

export interface DocumentVersionWritePort {
  checkpoint(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    actorId: UserId;
    baseRevision: number;
    now: Date;
  }): Promise<DocumentVersionMetadata>;

  restore(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    versionId: DocumentVersionId;
    actorId: UserId;
    baseRevision: number;
    now: Date;
  }): Promise<DocumentSnapshot>;
}
