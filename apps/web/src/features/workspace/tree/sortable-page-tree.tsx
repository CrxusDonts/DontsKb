import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { hotkeysCoreFeature, syncDataLoaderFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { collectDocumentAncestors, type DocumentTreeItem } from '../../documents/document-contract';
import { orderDocumentTreeSiblings } from '../../documents/document-tree';
import { documentMoveTargets, flattenDocumentTree, projectDocumentDrop } from './document-tree';
import { expandPages, optimisticTreeItems, pageLabel, parentPath } from './optimistic-tree';
import { type PageMenuState, PageTreeMenu } from './page-tree-menu';
import { SortablePageRow } from './sortable-page-row';
import type { DocumentTreeMoveRequest } from './use-page-tree';
import { usePageTreeMotion } from './use-page-tree-motion';

// Let touch gestures scroll the tree; moving on touch uses the page menu.
class PageRowPointerSensor extends PointerSensor {
  static activators: typeof PointerSensor.activators = [
    {
      eventName: 'onPointerDown',
      handler: (event, options) => {
        if (
          event.nativeEvent.pointerType === 'touch' ||
          (event.target instanceof Element &&
            event.target.closest('.page-collapse-button, .page-more-actions, .page-drag-reference'))
        )
          return false;
        return PointerSensor.activators[0]!.handler(event, options);
      },
    },
  ];
}

interface SortablePageTreeProps {
  items: readonly DocumentTreeItem[];
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onPrefetchDocument?: ((documentId: string) => void) | undefined;
  onMoveDocument: (input: DocumentTreeMoveRequest) => Promise<void>;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}

export function SortablePageTree({
  items,
  currentDocumentId,
  onOpenDocument,
  onPrefetchDocument,
  onMoveDocument,
  onCreatePage,
  createPageBusy,
}: SortablePageTreeProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const revealed = useRef('');
  const located = useRef('');
  const [expandedItems, setExpandedItems] = useState<string[]>([]);
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const [dropProjection, setDropProjection] = useState<ReturnType<typeof projectDocumentDrop>>(null);
  const [menu, setMenu] = useState<PageMenuState | null>(null);
  const [dragging, setDragging] = useState(false);
  const parentIds = useMemo(() => new Set(items.map(item => item.parentId).filter(id => id !== null)), [items]);
  const collapsed = useMemo(() => {
    const ids = new Set(parentIds);
    for (const id of expandedItems) ids.delete(id);
    return ids;
  }, [parentIds, expandedItems]);
  const flattened = useMemo(() => flattenDocumentTree(items, collapsed), [collapsed, items]);
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const ancestry = useMemo(
    () => collectDocumentAncestors(byId, currentDocumentId).map(item => item.id),
    [byId, currentDocumentId],
  );
  const locationKey =
    currentDocumentId && byId.has(currentDocumentId) ? `${currentDocumentId}:${ancestry.join('/')}` : '';
  useLayoutEffect(() => {
    if (!locationKey) {
      revealed.current = '';
      return;
    }
    if (revealed.current === locationKey) return;
    revealed.current = locationKey;
    setExpandedItems(previous => expandPages(previous, ancestry));
  }, [ancestry, locationKey]);
  const currentRowVisible = flattened.some(item => item.id === currentDocumentId);
  useLayoutEffect(() => {
    if (!currentDocumentId || !locationKey) {
      located.current = '';
      return;
    }
    if (located.current === locationKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let row: HTMLElement | null = null;
    const frame = requestAnimationFrame(() => {
      row =
        Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-page-id]') ?? []).find(
          element => element.dataset.pageId === currentDocumentId,
        ) ?? null;
      const scroll = row?.closest<HTMLElement>('.page-tree-scroll');
      if (!row || !scroll) return;
      const bounds = row.getBoundingClientRect();
      const viewport = scroll.getBoundingClientRect();
      if (bounds.top < viewport.top) scroll.scrollTop += bounds.top - viewport.top;
      else if (bounds.bottom > viewport.bottom) scroll.scrollTop += bounds.bottom - viewport.bottom;
      located.current = locationKey;
      row.classList.add('page-target-flash');
      timer = setTimeout(() => row?.classList.remove('page-target-flash'), 1200);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer) clearTimeout(timer);
      row?.classList.remove('page-target-flash');
    };
  }, [currentDocumentId, locationKey, currentRowVisible]);
  const children = useMemo(() => {
    const result = new Map<string | null, string[]>();
    for (const item of items) {
      const siblings = result.get(item.parentId) ?? [];
      siblings.push(item.id);
      result.set(item.parentId, siblings);
    }
    for (const [parentId, siblingIds] of result) {
      const siblings = siblingIds.map(id => byId.get(id)!);
      result.set(
        parentId,
        orderDocumentTreeSiblings(siblings).map(item => item.id),
      );
    }
    return result;
  }, [byId, items]);
  const rootId = '__workspace_root__';
  const keyboardNavigationEnabled = () =>
    !dragging && !document.activeElement?.closest('.page-collapse-button, .page-more-actions');
  const tree = useTree<DocumentTreeItem>({
    rootItemId: rootId,
    dataLoader: {
      getItem: id => byId.get(id)!,
      getChildren: id => children.get(id === rootId ? null : id) ?? [],
    },
    getItemName: item => (item.getItemData() ? pageLabel(item.getItemData()) : '未命名页面'),
    isItemFolder: item => parentIds.has(item.getId()),
    initialState: { focusedItem: flattened[0]?.id ?? null },
    state: { expandedItems },
    setExpandedItems,
    onPrimaryAction: item => {
      void onOpenDocument?.(item.getId());
    },
    hotkeys: {
      focusNextItem: {
        hotkey: 'ArrowDown',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        canRepeat: true,
        handler: (_event, instance) => {
          instance.focusNextItem();
          instance.updateDomFocus();
        },
      },
      focusPreviousItem: {
        hotkey: 'ArrowUp',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        canRepeat: true,
        handler: (_event, instance) => {
          instance.focusPreviousItem();
          instance.updateDomFocus();
        },
      },
      focusFirstItem: {
        hotkey: 'Home',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        handler: (_event, instance) => {
          instance.getItems()[0]?.setFocused();
          instance.updateDomFocus();
        },
      },
      focusLastItem: {
        hotkey: 'End',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        handler: (_event, instance) => {
          instance.getItems().at(-1)?.setFocused();
          instance.updateDomFocus();
        },
      },
      expandOrDown: {
        hotkey: 'ArrowRight',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        handler: (_event, instance) => {
          const item = instance.getFocusedItem();
          if (!item.isFolder()) return;
          if (item.isExpanded()) {
            instance.focusNextItem();
            instance.updateDomFocus();
          } else item.expand();
        },
      },
      collapseOrUp: {
        hotkey: 'ArrowLeft',
        isEnabled: keyboardNavigationEnabled,
        preventDefault: true,
        handler: (_event, instance) => {
          const item = instance.getFocusedItem();
          if (item.isFolder() && item.isExpanded()) item.collapse();
          else if (item.getItemMeta().level > 0) {
            item.getParent()?.setFocused();
            instance.updateDomFocus();
          }
        },
      },
    },
    features: [syncDataLoaderFeature, hotkeysCoreFeature],
  });
  useLayoutEffect(() => {
    tree.rebuildTree();
  }, [tree, items, collapsed]);
  usePageTreeMotion(
    rootRef,
    tree
      .getItems()
      .map(item => item.getId())
      .join('\0'),
    dragging,
  );
  const sensors = useSensors(
    useSensor(PageRowPointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      scrollBehavior: 'auto',
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  );

  const expandDestination = (parentId: string | null) => {
    if (parentId === null) return;
    const path = collectDocumentAncestors(byId, parentId).map(item => item.id);
    setExpandedItems(previous => expandPages(previous, [...path, parentId]));
  };
  const closeMenu = (restoreFocus = true) => {
    const anchor = menu?.anchor;
    setMenu(null);
    if (restoreFocus) requestAnimationFrame(() => anchor?.isConnected && anchor.focus({ preventScroll: true }));
  };

  const finishDrag = (event: DragEndEvent) => {
    setDragging(false);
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
    const active = flattened.find(item => item.id === activeId);
    if (active === undefined) {
      return;
    }
    if (projection.targetParentId !== active.parentId) expandDestination(projection.targetParentId);
    void onMoveDocument({
      documentId: active.id,
      ...projection,
      optimisticItems: optimisticTreeItems(items, active.id, projection.targetParentId, projection.beforeDocumentId),
    });
  };

  const updateDropProjection = (event: DragMoveEvent | DragOverEvent) => {
    setHorizontalOffset(event.delta.x);
    setDropProjection(
      event.over === null
        ? null
        : projectDocumentDrop({
            items: flattened,
            activeId: String(event.active.id),
            overId: String(event.over.id),
            horizontalOffset: event.delta.x,
            indentationWidth: 18,
          }),
    );
  };

  return (
    <div ref={rootRef} className="contents">
      <DndContext
        sensors={sensors}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              '聚焦页面后按空格开始移动，使用上下方向键调整位置，再按空格完成；按 Escape 取消。触屏可通过页面菜单选择移动目标。',
          },
        }}
        collisionDetection={closestCenter}
        onDragStart={() => setDragging(true)}
        onDragMove={updateDropProjection}
        onDragOver={updateDropProjection}
        onDragCancel={() => {
          setDragging(false);
          setHorizontalOffset(0);
          setDropProjection(null);
        }}
        onDragEnd={finishDrag}
      >
        <SortableContext items={flattened.map(item => item.id)} strategy={verticalListSortingStrategy}>
          <ul {...tree.getContainerProps('工作区页面')} className="page-list w-max min-w-full mt-1 mb-0 list-none p-0">
            {tree.getItems().map(treeItem => {
              // Headless Tree rebuilds in the layout effect. Deleted rows can
              // still be in its previous ordering during this render.
              const page = byId.get(treeItem.getId());
              if (!page) return null;
              const item = { ...page, depth: treeItem.getItemMeta().level };
              return (
                <SortablePageRow
                  key={item.id}
                  item={item}
                  path={parentPath(item, byId)}
                  treeItem={treeItem}
                  dropTarget={
                    dropProjection?.beforeDocumentId === item.id
                      ? 'before'
                      : dropProjection?.beforeDocumentId === null && dropProjection.targetParentId === item.id
                        ? 'inside'
                        : undefined
                  }
                  hasChildren={parentIds.has(item.id)}
                  collapsed={collapsed.has(item.id)}
                  currentDocumentId={currentDocumentId}
                  onOpenDocument={onOpenDocument}
                  onPrefetchDocument={onPrefetchDocument}
                  onToggle={() => (treeItem.isExpanded() ? treeItem.collapse() : treeItem.expand())}
                  onOpenMenu={(target, anchor, x, y) => setMenu({ item: target, anchor, x, y })}
                />
              );
            })}
          </ul>
        </SortableContext>
        {dropProjection === null ? null : (
          <span className="sr-only" role="status">
            松开以移动到
            {dropProjection.targetParentId === null
              ? '工作区顶层'
              : byId.get(dropProjection.targetParentId)?.title || '未命名页面'}
          </span>
        )}
        {menu ? (
          <PageTreeMenu
            state={menu}
            moveTargets={documentMoveTargets(items, menu.item.id)}
            onMove={targetParentId => {
              if (targetParentId === menu.item.parentId) return;
              const active = menu.item;
              closeMenu();
              expandDestination(targetParentId);
              void onMoveDocument({
                documentId: active.id,
                targetParentId,
                beforeDocumentId: null,
                optimisticItems: optimisticTreeItems(items, active.id, targetParentId, null),
              });
            }}
            createPageBusy={createPageBusy}
            onClose={closeMenu}
            onOpen={onOpenDocument}
            onCreate={
              onCreatePage
                ? parentId => {
                    expandDestination(parentId);
                    onCreatePage(parentId);
                  }
                : undefined
            }
          />
        ) : null}
      </DndContext>
    </div>
  );
}
