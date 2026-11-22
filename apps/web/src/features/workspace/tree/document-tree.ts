import { getPlatform } from '../../../platform/runtime';

export interface DocumentTreeItem {
  id: string;
  workspaceId?: string;
  ownerId?: string;
  title: string;
  displayTitle?: string;
  previewText?: string;
  parentId: string | null;
  sortOrder: string;
  position?: number;
  manualSortOrder?: boolean;
  revision?: number;
}

export interface DocumentTreeNode {
  id: string;
  title: string;
  displayTitle?: string;
  previewText?: string;
  parentId: string | null;
  sortOrder: string;
  position?: number;
  revision?: number;
  depth: number;
}

const documentTitleCollator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base',
});

function compareManualDocumentOrder(left: DocumentTreeItem, right: DocumentTreeItem): number {
  if (left.sortOrder !== right.sortOrder) return left.sortOrder < right.sortOrder ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function orderDocumentTreeSiblings<T extends DocumentTreeItem>(siblings: readonly T[]): T[] {
  if (siblings.some(document => document.manualSortOrder === true)) {
    return [...siblings].sort(compareManualDocumentOrder);
  }
  return [...siblings].sort((left, right) => {
    const titleDifference = documentTitleCollator.compare(left.title, right.title);
    if (titleDifference !== 0) return titleDifference;
    if (left.title !== right.title) return left.title < right.title ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

export function flattenDocumentTree(
  items: readonly DocumentTreeItem[],
  collapsed: ReadonlySet<string>,
): DocumentTreeNode[] {
  const children = new Map<string | null, DocumentTreeItem[]>();
  for (const item of items) {
    const siblings = children.get(item.parentId) ?? [];
    siblings.push(item);
    children.set(item.parentId, siblings);
  }
  for (const [parentId, siblings] of children) {
    children.set(parentId, orderDocumentTreeSiblings(siblings));
  }

  const flattened: DocumentTreeNode[] = [];
  const append = (parentId: string | null, depth: number) => {
    for (const item of children.get(parentId) ?? []) {
      flattened.push({
        id: item.id,
        title: item.title,
        ...(item.displayTitle === undefined ? {} : { displayTitle: item.displayTitle }),
        parentId: item.parentId,
        sortOrder: item.sortOrder,
        ...(item.revision === undefined ? {} : { revision: item.revision }),
        depth,
      });
      if (!collapsed.has(item.id)) {
        append(item.id, depth + 1);
      }
    }
  };
  append(null, 0);
  return flattened;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

export function projectDocumentDrop(input: {
  items: readonly DocumentTreeNode[];
  activeId: string;
  overId: string;
  horizontalOffset: number;
  indentationWidth: number;
}): { targetParentId: string | null; beforeDocumentId: string | null } | null {
  const { items, activeId, overId, horizontalOffset, indentationWidth } = input;
  const activeIndex = items.findIndex(item => item.id === activeId);
  const overIndex = items.findIndex(item => item.id === overId);
  if (activeIndex < 0 || overIndex < 0 || indentationWidth <= 0) {
    return null;
  }

  const active = items[activeIndex]!;
  let subtreeEnd = activeIndex + 1;
  while (subtreeEnd < items.length && items[subtreeEnd]!.depth > active.depth) {
    subtreeEnd += 1;
  }
  const descendantIds = new Set(items.slice(activeIndex + 1, subtreeEnd).map(item => item.id));
  if (descendantIds.has(overId)) {
    return null;
  }

  const movingIds = new Set(items.slice(activeIndex, subtreeEnd).map(item => item.id));
  const remaining = items.filter(item => !movingIds.has(item.id));
  const remainingOverIndex = remaining.findIndex(item => item.id === overId);
  if (activeId !== overId && remainingOverIndex < 0) {
    return null;
  }
  const insertionIndex =
    activeId === overId ? activeIndex : activeIndex < overIndex ? remainingOverIndex + 1 : remainingOverIndex;
  const previous = remaining[insertionIndex - 1];
  const next = remaining[insertionIndex];
  const dragDepth = Math.round(horizontalOffset / indentationWidth);
  const maximumDepth = previous === undefined ? 0 : previous.depth + 1;
  const minimumDepth = next?.depth ?? 0;
  const depth = clamp(active.depth + dragDepth, minimumDepth, maximumDepth);

  let targetParentId: string | null = null;
  if (depth > 0 && previous !== undefined) {
    if (previous.depth === depth - 1) {
      targetParentId = previous.id;
    } else if (previous.depth === depth) {
      targetParentId = previous.parentId;
    } else {
      for (let index = insertionIndex - 1; index >= 0; index -= 1) {
        const candidate = remaining[index]!;
        if (candidate.depth === depth - 1) {
          targetParentId = candidate.id;
          break;
        }
        if (candidate.depth === depth) {
          targetParentId = candidate.parentId;
          break;
        }
      }
    }
  }

  if (targetParentId === activeId || (targetParentId !== null && descendantIds.has(targetParentId))) {
    return null;
  }

  let beforeDocumentId: string | null = null;
  for (let index = insertionIndex; index < remaining.length; index += 1) {
    const candidate = remaining[index]!;
    if (candidate.depth < depth) {
      break;
    }
    if (candidate.depth === depth && candidate.parentId === targetParentId) {
      beforeDocumentId = candidate.id;
      break;
    }
  }

  const currentNextSibling = items.slice(subtreeEnd).find(item => item.parentId === active.parentId);
  if (targetParentId === active.parentId && beforeDocumentId === (currentNextSibling?.id ?? null)) {
    return null;
  }

  return { targetParentId, beforeDocumentId };
}

export function documentMoveTargets(items: readonly DocumentTreeItem[], documentId: string): DocumentTreeNode[] {
  const all = flattenDocumentTree(items, new Set());
  const index = all.findIndex(item => item.id === documentId);
  if (index < 0) return [];
  let end = index + 1;
  while (end < all.length && all[end]!.depth > all[index]!.depth) end++;
  return all.filter((_item, position) => position < index || position >= end);
}

export async function copyDocumentPageLink(documentId: string): Promise<void> {
  await navigator.clipboard.writeText(new URL(`/documents/${documentId}`, getPlatform().apiOrigin).href);
}
