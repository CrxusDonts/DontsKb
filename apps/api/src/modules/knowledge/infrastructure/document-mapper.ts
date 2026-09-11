import { parseVersionedDocument, requireSupportedContentSchemaVersion } from '@dontskb/editor';
import type { DocumentId, WorkspaceId } from '@dontskb/shared';

import type { documents } from '../../../db/schema';
import { Document, type DocumentSnapshot } from '../domain/document';

type DocumentRow = typeof documents.$inferSelect;
type NewDocumentRow = typeof documents.$inferInsert;

export function toNewDocumentRow(snapshot: DocumentSnapshot): NewDocumentRow {
  return {
    id: snapshot.id,
    workspaceId: snapshot.workspaceId,
    title: snapshot.title,
    parentId: snapshot.parentId,
    sortOrder: snapshot.sortOrder,
    manualSortOrder: snapshot.manualSortOrder,
    content: snapshot.content,
    contentSchemaVersion: snapshot.contentSchemaVersion,
    revision: snapshot.revision,
    status: snapshot.status,
    trashedAt: snapshot.trashedAt,
    trashBatchId: snapshot.trashBatchId,
    createdAt: snapshot.createdAt,
    updatedAt: snapshot.updatedAt,
  };
}

export function toDocument(documentRow: DocumentRow): Document {
  const contentSchemaVersion = requireSupportedContentSchemaVersion(documentRow.contentSchemaVersion);
  return Document.hydrate({
    id: documentRow.id as DocumentId,
    workspaceId: documentRow.workspaceId as WorkspaceId,
    title: documentRow.title,
    parentId: documentRow.parentId as DocumentId | null,
    sortOrder: documentRow.sortOrder,
    manualSortOrder: documentRow.manualSortOrder,
    content: parseVersionedDocument(documentRow.content, contentSchemaVersion),
    contentSchemaVersion,
    revision: documentRow.revision,
    status: documentRow.status as DocumentSnapshot['status'],
    trashedAt: documentRow.trashedAt,
    trashBatchId: documentRow.trashBatchId,
    createdAt: documentRow.createdAt,
    updatedAt: documentRow.updatedAt,
  });
}
