import type { ContentOperation } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';
import type { DocumentSnapshot } from '../domain/document';

export type DocumentChangeRequest = {
  baseRevision: number;
  idempotencyKey: string;
  operations: ContentOperation[];
  title?: string;
};

export type DocumentChangeResult = {
  document: DocumentSnapshot;
  changedBlockIds: string[];
  replayed: boolean;
  preview: boolean;
};

export interface DocumentChangesPort {
  change(input: {
    workspaceId: WorkspaceId;
    documentId: DocumentId;
    actorId: UserId;
    request: DocumentChangeRequest;
    preview: boolean;
    now: Date;
  }): Promise<DocumentChangeResult>;
}
