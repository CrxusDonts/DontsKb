export type DocumentId = string & { readonly __brand: 'DocumentId' };
export type WorkspaceId = string & { readonly __brand: 'WorkspaceId' };
export type UserId = string & { readonly __brand: 'UserId' };

export type ActorContext = {
  userId: UserId;
  workspaceId: WorkspaceId;
};

export type OrderableDocument = {
  id: string;
  title: string;
  sortOrder: string;
  manualSortOrder?: boolean;
};

const documentTitleCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

export function compareManualDocumentOrder(left: OrderableDocument, right: OrderableDocument): number {
  if (left.sortOrder !== right.sortOrder) return left.sortOrder < right.sortOrder ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function hasManualDocumentOrder(documents: readonly OrderableDocument[]): boolean {
  return documents.some((document) => document.manualSortOrder === true);
}

export function orderDocumentSiblings<T extends OrderableDocument>(documents: readonly T[]): T[] {
  if (hasManualDocumentOrder(documents)) {
    return [...documents].sort(compareManualDocumentOrder);
  }
  return [...documents].sort((left, right) => {
    const titleDifference = documentTitleCollator.compare(left.title, right.title);
    if (titleDifference !== 0) return titleDifference;
    if (left.title !== right.title) return left.title < right.title ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}
