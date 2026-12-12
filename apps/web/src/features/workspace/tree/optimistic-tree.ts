import { type DocumentTreeItem, formatDocumentAncestorPath } from '../../documents/document-contract';
import { orderDocumentTreeSiblings } from '../../documents/document-tree';
import type { DocumentTreeNode } from './document-tree';

export function optimisticTreeItems(
  items: readonly DocumentTreeItem[],
  activeId: string,
  targetParentId: string | null,
  beforeDocumentId: string | null,
): DocumentTreeItem[] {
  const active = items.find(item => item.id === activeId);
  if (active === undefined) {
    return [...items];
  }
  const targetSiblings = items.filter(item => item.parentId === targetParentId && item.id !== activeId);
  const orderedTargetSiblings = orderDocumentTreeSiblings(targetSiblings);
  const beforeIndex =
    beforeDocumentId === null
      ? orderedTargetSiblings.length
      : orderedTargetSiblings.findIndex(item => item.id === beforeDocumentId);
  orderedTargetSiblings.splice(beforeIndex < 0 ? orderedTargetSiblings.length : beforeIndex, 0, {
    ...active,
    parentId: targetParentId,
  });
  const optimisticOrder = new Map(
    orderedTargetSiblings.map((item, index) => [item.id, `optimistic-${String(index).padStart(8, '0')}`]),
  );

  return items.map(item => {
    const sortOrder = optimisticOrder.get(item.id);
    if (sortOrder === undefined) {
      return item;
    }
    return {
      ...item,
      ...(item.id === activeId ? { parentId: targetParentId } : {}),
      sortOrder,
      manualSortOrder: true,
    };
  });
}

export function pageLabel(item: { title: string; displayTitle?: string }): string {
  return item.displayTitle ?? (item.title || '未命名页面');
}

export function expandPages(previous: string[], ids: string[]): string[] {
  const next = new Set([...previous, ...ids]);
  return next.size === previous.length ? previous : [...next];
}

export function parentPath(item: DocumentTreeNode, byId: ReadonlyMap<string, DocumentTreeItem>): string {
  const path = formatDocumentAncestorPath(byId, item.id, pageLabel);
  return path ? `工作区 / ${path}` : '工作区顶层';
}
