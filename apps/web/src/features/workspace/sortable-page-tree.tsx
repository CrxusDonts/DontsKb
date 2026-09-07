import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import {
  sortableKeyboardCoordinates,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CaretDown, CaretRight, DotsSixVertical, Plus } from '@phosphor-icons/react';
import { PageNameButton } from './page-name-button';
import { type CSSProperties, useLayoutEffect, useMemo, useState } from 'react';
import { hotkeysCoreFeature, syncDataLoaderFeature, type ItemInstance } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';

import {
  flattenDocumentTree,
  projectDocumentDrop,
  type DocumentTreeItem,
  type DocumentTreeNode,
} from './document-tree';
import type { DocumentTreeMoveRequest } from './use-document-tree';

interface SortablePageTreeProps {
  items: readonly DocumentTreeItem[];
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onMoveDocument: (input: DocumentTreeMoveRequest) => Promise<void>;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}

function compareTreeItems(left: DocumentTreeItem, right: DocumentTreeItem): number {
  if (left.sortOrder < right.sortOrder) {
    return -1;
  }
  if (left.sortOrder > right.sortOrder) {
    return 1;
  }
  if (left.id < right.id) {
    return -1;
  }
  return left.id > right.id ? 1 : 0;
}

function optimisticTreeItems(
  items: readonly DocumentTreeItem[],
  activeId: string,
  targetParentId: string | null,
  beforeDocumentId: string | null,
): DocumentTreeItem[] {
  const active = items.find((item) => item.id === activeId);
  if (active === undefined) {
    return [...items];
  }
  const targetSiblings = items
    .filter((item) => item.parentId === targetParentId && item.id !== activeId)
    .sort(compareTreeItems);
  const beforeIndex = beforeDocumentId === null
    ? targetSiblings.length
    : targetSiblings.findIndex((item) => item.id === beforeDocumentId);
  targetSiblings.splice(beforeIndex < 0 ? targetSiblings.length : beforeIndex, 0, {
    ...active,
    parentId: targetParentId,
  });
  const optimisticOrder = new Map(targetSiblings.map((item, index) => [
    item.id,
    `optimistic-${String(index).padStart(8, '0')}`,
  ]));

  return items.map((item) => {
    const sortOrder = optimisticOrder.get(item.id);
    if (sortOrder === undefined) {
      return item;
    }
    return {
      ...item,
      ...(item.id === activeId ? { parentId: targetParentId } : {}),
      sortOrder,
    };
  });
}

function SortablePageRow({
  item,
  treeItem,
  dropTarget,
  hasChildren,
  collapsed,
  currentDocumentId,
  onOpenDocument,
  onToggle,
  onCreatePage,
  createPageBusy,
}: {
  item: DocumentTreeNode;
  treeItem: ItemInstance<DocumentTreeItem>;
  dropTarget?: 'inside' | 'before' | undefined;
  hasChildren: boolean;
  collapsed: boolean;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onToggle: (documentId: string) => void;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });
  const title = item.title || '未命名页面';
  // Horizontal intent changes hierarchy, not scroll width: translating the row
  // sideways lets auto-scroll add a second horizontal delta near the edge.
  return (
    <li
      {...treeItem.getProps()}
      ref={element => { setNodeRef(element); treeItem.registerElement(element); }}
      aria-selected={item.id === currentDocumentId}
      onClick={() => treeItem.setFocused()}
      onFocus={() => treeItem.setFocused()}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); treeItem.primaryAction(); }
      }}
      data-page-id={item.id}
      data-drop-target={dropTarget}
      className={`sortable-page-row${isDragging ? ' is-dragging' : ''}${item.id === currentDocumentId ? ' is-current' : ''}`}
      style={{ transform: CSS.Transform.toString(transform === null ? null : { ...transform, x: 0 }), transition, '--page-depth': Math.min(item.depth, 6) } as CSSProperties}
    >
      <div className="sortable-page-row-content">
        {hasChildren ? (
          <button
            type="button"
            className="page-collapse-button"
            aria-label={`${collapsed ? '展开' : '折叠'}页面：${title}`}
            aria-expanded={!collapsed}
            onClick={() => onToggle(item.id)}
          >
            {collapsed
              ? <CaretRight aria-hidden="true" size={12} weight="bold" />
              : <CaretDown aria-hidden="true" size={12} weight="bold" />}
          </button>
        ) : <span className="page-collapse-spacer" aria-hidden="true" />}
        <PageNameButton title={title} depth={item.depth} current={item.id === currentDocumentId}
          onOpen={() => { void onOpenDocument?.(item.id); }} />
        {onCreatePage === undefined ? null : (
          <button type="button" className="page-add-child"
            aria-label={`在「${title}」下新建子页面`} title="新建子页面"
            disabled={createPageBusy}
            onClick={() => { if (collapsed) onToggle(item.id); onCreatePage(item.id); }}>
            <Plus aria-hidden="true" size={16} />
          </button>
        )}
        <button
          type="button"
          className="page-drag-handle"
          aria-label={`移动页面：${title}`}
          {...attributes}
          {...listeners}
        >
          <DotsSixVertical aria-hidden="true" size={16} weight="bold" />
        </button>
      </div>
    </li>
  );
}

export function SortablePageTree({
  items,
  currentDocumentId,
  onOpenDocument,
  onMoveDocument,
  onCreatePage,
  createPageBusy,
}: SortablePageTreeProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const [dropProjection, setDropProjection] = useState<ReturnType<typeof projectDocumentDrop>>(null);
  const flattened = useMemo(() => flattenDocumentTree(items, collapsed), [collapsed, items]);
  const parentIds = useMemo(
    () => new Set(items.map((item) => item.parentId).filter((id) => id !== null)),
    [items],
  );
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const children = useMemo(() => {
    const result = new Map<string | null, string[]>();
    for (const item of [...items].sort(compareTreeItems)) {
      const siblings = result.get(item.parentId) ?? [];
      siblings.push(item.id);
      result.set(item.parentId, siblings);
    }
    return result;
  }, [items]);
  const expandedItems = useMemo(() => [...parentIds].filter(id => !collapsed.has(id)), [parentIds, collapsed]);
  const rootId = '__workspace_root__';
  const keyboardNavigationEnabled = () => !document.activeElement?.closest('.page-drag-handle, .page-add-child, .page-collapse-button');
  const tree = useTree<DocumentTreeItem>({
    rootItemId: rootId,
    dataLoader: {
      getItem: id => byId.get(id)!,
      getChildren: id => children.get(id === rootId ? null : id) ?? [],
    },
    getItemName: item => item.getItemData()?.title || '未命名页面',
    isItemFolder: item => parentIds.has(item.getId()),
    initialState: { focusedItem: items[0]?.id ?? null },
    state: { expandedItems },
    setExpandedItems: updater => {
      setCollapsed(previous => {
        const expanded = [...parentIds].filter(id => !previous.has(id));
        const next = typeof updater === 'function' ? updater(expanded) : updater;
        return new Set([...parentIds].filter(id => !next.includes(id)));
      });
    },
    onPrimaryAction: item => { void onOpenDocument?.(item.getId()); },
    hotkeys: {
      focusNextItem: { hotkey: 'ArrowDown', isEnabled: keyboardNavigationEnabled, preventDefault: true, canRepeat: true, handler: (_event, instance) => { instance.focusNextItem(); instance.updateDomFocus(); } },
      focusPreviousItem: { hotkey: 'ArrowUp', isEnabled: keyboardNavigationEnabled, preventDefault: true, canRepeat: true, handler: (_event, instance) => { instance.focusPreviousItem(); instance.updateDomFocus(); } },
      focusFirstItem: { hotkey: 'Home', isEnabled: keyboardNavigationEnabled, preventDefault: true, handler: (_event, instance) => { instance.getItems()[0]?.setFocused(); instance.updateDomFocus(); } },
      focusLastItem: { hotkey: 'End', isEnabled: keyboardNavigationEnabled, preventDefault: true, handler: (_event, instance) => { instance.getItems().at(-1)?.setFocused(); instance.updateDomFocus(); } },
      expandOrDown: { hotkey: 'ArrowRight', isEnabled: keyboardNavigationEnabled, preventDefault: true,
        handler: (_event, instance) => {
          const item = instance.getFocusedItem();
          if (!item.isFolder()) return;
          if (item.isExpanded()) { instance.focusNextItem(); instance.updateDomFocus(); }
          else item.expand();
        } },
      collapseOrUp: { hotkey: 'ArrowLeft', isEnabled: keyboardNavigationEnabled, preventDefault: true,
        handler: (_event, instance) => {
          const item = instance.getFocusedItem();
          if (item.isFolder() && item.isExpanded()) item.collapse();
          else if (item.getItemMeta().level > 0) { item.getParent()?.setFocused(); instance.updateDomFocus(); }
        } },
    },
    features: [syncDataLoaderFeature, hotkeysCoreFeature],
  });
  useLayoutEffect(() => { tree.rebuildTree(); }, [tree, items, collapsed]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const toggle = (documentId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(documentId)) {
        next.delete(documentId);
      } else {
        next.add(documentId);
      }
      return next;
    });
  };

  const finishDrag = (event: DragEndEvent) => {
    setDropProjection(null);
    const activeId = String(event.active.id);
    const overId = event.over === null ? null : String(event.over.id);
    if (overId === null) {
      setHorizontalOffset(0);
      return;
    }
    const projection = projectDocumentDrop({
      items: flattened,
      activeId,
      overId,
      horizontalOffset,
      indentationWidth: 18,
    });
    setHorizontalOffset(0);
    if (projection === null) {
      return;
    }
    const active = flattened.find((item) => item.id === activeId);
    if (active === undefined) {
      return;
    }
    void onMoveDocument({
      documentId: active.id,
      baseRevision: active.revision,
      ...projection,
      optimisticItems: optimisticTreeItems(
        items,
        active.id,
        projection.targetParentId,
        projection.beforeDocumentId,
      ),
    });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragMove={(event: DragMoveEvent) => {
        setHorizontalOffset(event.delta.x);
        setDropProjection(event.over === null ? null : projectDocumentDrop({
          items: flattened, activeId: String(event.active.id), overId: String(event.over.id),
          horizontalOffset: event.delta.x, indentationWidth: 18,
        }));
      }}
      onDragCancel={() => { setHorizontalOffset(0); setDropProjection(null); }}
      onDragEnd={finishDrag}
    >
      <SortableContext items={flattened.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        <ul {...tree.getContainerProps("工作区页面")} className="page-list">
          {tree.getItems().map((treeItem) => {
            const item = { ...treeItem.getItemData(), depth: treeItem.getItemMeta().level };
            return (
            <SortablePageRow
              key={item.id}
              item={item}
              treeItem={treeItem}
              dropTarget={dropProjection?.beforeDocumentId === item.id ? 'before'
                : dropProjection?.beforeDocumentId === null && dropProjection.targetParentId === item.id ? 'inside' : undefined}
              hasChildren={parentIds.has(item.id)}
              collapsed={collapsed.has(item.id)}
              currentDocumentId={currentDocumentId}
              onOpenDocument={onOpenDocument}
              onToggle={toggle}
              onCreatePage={onCreatePage}
              createPageBusy={createPageBusy}
            />
          ); })}
        </ul>
      </SortableContext>
      {dropProjection === null ? null : <span className="sr-only" role="status">松开以移动到{dropProjection.targetParentId === null ? '工作区顶层' : byId.get(dropProjection.targetParentId)?.title || '未命名页面'}</span>}
    </DndContext>
  );
}
