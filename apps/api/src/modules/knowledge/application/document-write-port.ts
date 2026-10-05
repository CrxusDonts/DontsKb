import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';

import type { DocumentTreeSnapshot } from '../domain/document-tree-state';

import type { Document, DocumentSnapshot } from '../domain/document';
import type { DocumentVersionId, DocumentVersionMetadata, DocumentVersionSource } from '../domain/document-version';

export type DocumentWrite = {
  document: Document;
  expectedRevision: number | null;
  tags?: readonly string[];
  history?: {
    actorId: UserId;
    source: DocumentVersionSource;
    reason: 'initial' | 'interval';
    now: Date;
  };
};

export type DocumentTreeWrite = { tree: DocumentTreeSnapshot; expectedRevision: number };

export type DocumentTreeMutation = (current: readonly DocumentTreeSnapshot[]) => {
  document: DocumentTreeSnapshot | DocumentSnapshot;
  writes: readonly DocumentWrite[];
  treeWrites?: readonly DocumentTreeWrite[];
};

export type DocumentTreeMutationOptions = {
  includeTrashed?: boolean;
  /** Optional create operation recorded atomically with the initial page and its projections. */
  creation?: { actorId: UserId; operationId: string; requestHash: string };
};

export interface DocumentWritePort {
  persist(input: DocumentWrite): Promise<void>;

  /** Serialize same-workspace tree writes, read fresh state, then atomically apply every CAS and projection. */
  mutateTree(
    workspaceId: WorkspaceId,
    mutation: DocumentTreeMutation,
    options?: DocumentTreeMutationOptions,
  ): Promise<DocumentSnapshot>;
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
