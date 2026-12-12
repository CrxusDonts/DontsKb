import type { DocumentTreeItem } from './document-contract';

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

type SiblingOrder = (items: DocumentTreeItem[]) => DocumentTreeItem[];

// 侧栏只走可见根。路径列表还需保留父页面缺失的子树，并为不完整的缓存快照防环。
export function* walkDocumentTree(
  items: readonly DocumentTreeItem[],
  {
    orderSiblings,
    collapsed,
    includeDetached = false,
  }: {
    orderSiblings?: SiblingOrder | undefined;
    collapsed?: ReadonlySet<string>;
    includeDetached?: boolean;
  },
) {
  const ids = includeDetached ? new Set(items.map(item => item.id)) : undefined;
  const children = new Map<string | null, DocumentTreeItem[]>();
  for (const item of items) {
    const parentId = ids && item.parentId !== null && !ids.has(item.parentId) ? null : item.parentId;
    const group = children.get(parentId) ?? [];
    group.push(item);
    children.set(parentId, group);
  }

  const pending: { item: DocumentTreeItem; depth: number }[] = [];
  const visited = new Set<string>();
  const push = (group: DocumentTreeItem[], depth: number) => {
    const ordered = orderSiblings && group.length > 1 ? orderSiblings(group) : group;
    for (let i = ordered.length - 1; i >= 0; i--) pending.push({ item: ordered[i]!, depth });
  };
  function* drain() {
    while (pending.length) {
      const node = pending.pop()!;
      if (visited.has(node.item.id)) continue;
      visited.add(node.item.id);
      yield node;
      const group = children.get(node.item.id);
      if (group && !collapsed?.has(node.item.id)) push(group, node.depth + 1);
    }
  }
  push(children.get(null) ?? [], 0);
  yield* drain();
  if (includeDetached && !collapsed && visited.size < items.length) {
    push(
      items.filter(item => !visited.has(item.id)),
      0,
    );
    yield* drain();
  }
}

// 按先父后子的顺序共享已计算的父路径，避免为每一行重新建立索引并回溯整条父链。
export function documentPaths(
  items: readonly DocumentTreeItem[],
  labelOf: (item: DocumentTreeItem) => string,
  orderSiblings?: SiblingOrder,
) {
  const paths = new Map<string, { id: string; title: string; depth: number; path: string; parentPath: string }>();
  for (const { item, depth } of walkDocumentTree(items, { orderSiblings, includeDetached: true })) {
    const title = labelOf(item);
    const parentPath = depth > 0 && item.parentId !== null ? paths.get(item.parentId)!.path : '';
    const path = depth ? `${parentPath} / ${title}` : title;
    paths.set(item.id, { id: item.id, title, depth, path, parentPath });
  }
  return paths;
}
