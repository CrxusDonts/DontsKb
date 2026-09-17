import type { DocumentTreeSnapshot } from '../domain/document-tree-state';
import { documents } from '../../../db/schema';
export const documentTreeColumns = {
  id: documents.id,
  workspaceId: documents.workspaceId,
  title: documents.title,
  parentId: documents.parentId,
  sortOrder: documents.sortOrder,
  manualSortOrder: documents.manualSortOrder,
  revision: documents.revision,
  status: documents.status,
  trashedAt: documents.trashedAt,
  trashBatchId: documents.trashBatchId,
  createdAt: documents.createdAt,
  updatedAt: documents.updatedAt,
};
export function toDocumentTree(
  row: Pick<typeof documents.$inferSelect, keyof typeof documentTreeColumns>,
): DocumentTreeSnapshot {
  return {
    ...row,
    id: row.id as DocumentTreeSnapshot['id'],
    workspaceId: row.workspaceId as DocumentTreeSnapshot['workspaceId'],
    parentId: row.parentId as DocumentTreeSnapshot['parentId'],
    status: row.status as DocumentTreeSnapshot['status'],
  };
}
