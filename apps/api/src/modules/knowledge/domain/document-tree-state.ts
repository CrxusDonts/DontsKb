import type { DocumentSnapshot } from './document';
import { RevisionConflictError } from './document';

export type DocumentTreeSnapshot = Omit<DocumentSnapshot, 'content' | 'contentSchemaVersion'> & {
  previewText?: string;
};
export function changeDocumentTree(
  current: DocumentTreeSnapshot,
  patch: Partial<
    Pick<DocumentTreeSnapshot, 'parentId' | 'sortOrder' | 'manualSortOrder' | 'status' | 'trashedAt' | 'trashBatchId'>
  >,
  baseRevision: number,
  now: Date,
): DocumentTreeSnapshot {
  if (current.revision !== baseRevision) throw new RevisionConflictError(baseRevision, current.revision);
  return { ...current, ...patch, revision: current.revision + 1, updatedAt: new Date(now) };
}
