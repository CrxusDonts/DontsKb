import {
  compareManualDocumentOrder,
  type DocumentId,
  hasManualDocumentOrder,
  orderDocumentSiblings as orderSharedDocumentSiblings,
} from '@dontskb/shared';
import { generateNKeysBetween } from 'fractional-indexing';

import type { DocumentSnapshot } from './document';

export type DocumentTreeItem = Pick<
  DocumentSnapshot,
  'id' | 'workspaceId' | 'title' | 'parentId' | 'sortOrder' | 'manualSortOrder' | 'revision' | 'status' | 'updatedAt'
> & { previewText?: string };

export function compareDocumentTreeOrder(left: DocumentTreeItem, right: DocumentTreeItem): number {
  return compareManualDocumentOrder(left, right);
}

export function hasManualSiblingOrder(siblings: readonly DocumentTreeItem[]): boolean {
  return hasManualDocumentOrder(siblings);
}

export function orderDocumentSiblings<T extends DocumentTreeItem>(siblings: readonly T[]): T[] {
  return orderSharedDocumentSiblings(siblings);
}

export function normalizeSiblingOrder<T extends DocumentTreeItem>(siblings: readonly T[]): T[] {
  const ordered = [...siblings].sort(compareDocumentTreeOrder);
  if (!ordered.some((item, index) => index > 0 && item.sortOrder === ordered[index - 1]!.sortOrder)) {
    return ordered;
  }
  const keys = generateNKeysBetween(null, null, ordered.length);
  return ordered.map((item, index) => ({ ...item, sortOrder: keys[index]! }));
}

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

  const parents = new Map(input.documents.map(document => [document.id, document.parentId]));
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
