import type { DocumentId } from '@dontskb/shared';

import type { DocumentSnapshot } from './document';

export type DocumentTreeItem = Pick<DocumentSnapshot,
  'id' | 'workspaceId' | 'title' | 'parentId' | 'sortOrder' | 'revision' | 'status' | 'updatedAt'
>;

export class DocumentTreeCycleError extends Error {
  constructor() {
    super('Document tree move would create a cycle.');
    this.name = 'DocumentTreeCycleError';
  }
}

export function assertValidTreeMove(input: {
  documentId: DocumentId;
  targetParentId: DocumentId | null;
  documents: readonly DocumentTreeItem[];
}): void {
  if (input.targetParentId === null) {
    return;
  }

  const parents = new Map(input.documents.map((document) => [document.id, document.parentId]));
  const visited = new Set<DocumentId>();
  let currentId: DocumentId | null = input.targetParentId;

  while (currentId !== null) {
    if (currentId === input.documentId || visited.has(currentId)) {
      throw new DocumentTreeCycleError();
    }
    visited.add(currentId);
    currentId = parents.get(currentId) ?? null;
  }
}
