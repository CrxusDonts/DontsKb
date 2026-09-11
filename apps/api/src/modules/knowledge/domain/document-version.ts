import { parseVersionedDocument, type ContentSchemaVersion, type EditorDocument } from '@dontskb/editor';
import type { DocumentId, UserId, WorkspaceId } from '@dontskb/shared';

import type { DocumentSnapshot } from './document';

export type DocumentVersionId = string & { readonly __brand: 'DocumentVersionId' };
export type DocumentVersionSource = 'web' | 'api';
export type DocumentVersionReason =
  | 'initial'
  | 'interval'
  | 'checkpoint'
  | 'before-restore'
  | 'restore'
  | 'before-change'
  | 'change';

export type DocumentVersionMetadata = {
  id: DocumentVersionId;
  documentId: DocumentId;
  revision: number;
  contentSchemaVersion: ContentSchemaVersion;
  title: string;
  actorId: UserId;
  source: DocumentVersionSource;
  reason: DocumentVersionReason;
  summary: string;
  createdAt: Date;
};

export type DocumentVersionSnapshot = DocumentVersionMetadata & {
  workspaceId: WorkspaceId;
  content: EditorDocument;
};

type CreateDocumentVersionInput = {
  id: string;
  document: DocumentSnapshot;
  actorId: UserId;
  source: DocumentVersionSource;
  reason: DocumentVersionReason;
  summary: string;
  createdAt: Date;
};

function cloneSnapshot(snapshot: DocumentVersionSnapshot): DocumentVersionSnapshot {
  return {
    ...snapshot,
    content: structuredClone(snapshot.content),
    createdAt: new Date(snapshot.createdAt),
  };
}

export class DocumentVersion {
  private constructor(private readonly state: DocumentVersionSnapshot) {}

  static create(input: CreateDocumentVersionInput): DocumentVersion {
    return new DocumentVersion(
      cloneSnapshot({
        id: input.id as DocumentVersionId,
        documentId: input.document.id,
        workspaceId: input.document.workspaceId,
        revision: input.document.revision,
        contentSchemaVersion: input.document.contentSchemaVersion,
        title: input.document.title,
        content: input.document.content,
        actorId: input.actorId,
        source: input.source,
        reason: input.reason,
        summary: input.summary,
        createdAt: input.createdAt,
      }),
    );
  }

  static hydrate(snapshot: DocumentVersionSnapshot): DocumentVersion {
    return new DocumentVersion(cloneSnapshot(snapshot));
  }

  metadata(): DocumentVersionMetadata {
    const { workspaceId: _workspaceId, content: _content, ...metadata } = cloneSnapshot(this.state);
    return metadata;
  }

  snapshot(): DocumentVersionSnapshot {
    return cloneSnapshot(this.state);
  }
}

export function createDocumentVersion(input: CreateDocumentVersionInput): DocumentVersion {
  return DocumentVersion.create(input);
}

export function hasSameVersionContent(
  version: Pick<DocumentVersionSnapshot, 'title' | 'content' | 'contentSchemaVersion'>,
  document: DocumentSnapshot,
): boolean {
  return (
    version.title === document.title &&
    version.contentSchemaVersion === document.contentSchemaVersion &&
    JSON.stringify(parseVersionedDocument(version.content, version.contentSchemaVersion)) ===
      JSON.stringify(parseVersionedDocument(document.content, document.contentSchemaVersion))
  );
}
