import { MenuItem } from '../../ui/menu';
import { MenuSurface } from '../../ui/menu';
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
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { hotkeysCoreFeature, type ItemInstance, syncDataLoaderFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { CaretDownIcon, CaretRightIcon, DotsThreeIcon } from '@phosphor-icons/react';
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPlatform } from '../../platform/runtime';
import { isUnnamedDocument } from '../navigation/document-display-title';
import {
  type DocumentTreeItem,
  type DocumentTreeNode,
  flattenDocumentTree,
  orderDocumentTreeSiblings,
  projectDocumentDrop,
} from './document-tree';
import { PageNameButton } from './page-name-button';
import type { DocumentTreeMoveRequest } from './use-document-tree';
import { usePageTreeMotion } from './use-page-tree-motion';

// Let touch gestures scroll the tree; moving on touch uses the page menu.
class PageRowPointerSensor extends PointerSensor {
  static activators: typeof PointerSensor.activators = [
    {
      eventName: 'onPointerDown',
      handler: (event, options) => {
        if (
          event.nativeEvent.pointerType === 'touch' ||
          (event.target instanceof Element && event.target.closest('.page-collapse-button, .page-more-actions'))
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
  onMoveDocument: (input: DocumentTreeMoveRequest) => Promise<void>;
  onCreatePage?: ((parentId: string | null) => void) | undefined;
  createPageBusy?: boolean | undefined;
}

function optimisticTreeItems(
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

function pageLabel(item: { title: string; displayTitle?: string }): string {
  return item.displayTitle ?? (item.title || '未命名页面');
}
function parentPath(item: DocumentTreeNode, byId: ReadonlyMap<string, DocumentTreeItem>): string {
  const names: string[] = [];
  const visited = new Set([item.id]);
  let parentId = item.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    names.unshift(pageLabel(parent));
    parentId = parent.parentId;
  }
  return names.length ? `工作区 / ${names.join(' / ')}` : '工作区顶层';
}

interface PageMenuState {
  item: DocumentTreeNode;
  anchor: HTMLElement;
  x: number;
  y: number;
}

function PageTreeMenu({
  state,
  createPageBusy,
  onClose,
  onOpen,
  onCreate,
  moveTargets,
  onMove,
}: {
  state: PageMenuState;
  createPageBusy?: boolean | undefined;
  onClose: (restoreFocus?: boolean) => void;
  moveTargets: readonly DocumentTreeNode[];
  onMove: (parentId: string | null) => void;
  onOpen?: ((documentId: string) => void | Promise<void>) | undefined;
  onCreate?: ((parentId: string | null) => void) | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [choosingDestination, setChoosingDestination] = useState(false);
  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(state.x, window.innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(state.y, window.innerHeight - bounds.height - 8))}px`;
    menu.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [state, choosingDestination]);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose(false);
    };
    const closeOnResize = () => onClose(false);
    document.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('resize', closeOnResize);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('resize', closeOnResize);
    };
  }, [onClose]);
  const buttons = () =>
    Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  return createPortal(
    <MenuSurface
      ref={root}
      className="page-tree-menu"
      role="menu"
      aria-label={`页面操作：${pageLabel(state.item)}`}
      style={{ left: state.x, top: state.y }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const items = buttons();
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }}
    >
      <p className="page-tree-menu-title">{pageLabel(state.item)}</p>
      {choosingDestination ? (
        <>
          <MenuItem type="button" role="menuitem" onClick={() => setChoosingDestination(false)}>
            返回页面操作
          </MenuItem>
          <MenuItem type="button" role="menuitem" disabled={state.item.parentId === null} onClick={() => onMove(null)}>
            工作区顶层
          </MenuItem>
          {moveTargets.map(target => (
            <MenuItem
              key={target.id}
              type="button"
              role="menuitem"
              aria-label={`移动到：${pageLabel(target)}`}
              title={pageLabel(target)}
              disabled={target.id === state.item.parentId}
              onClick={() => onMove(target.id)}
              style={{ paddingInlineStart: 9 + Math.min(target.depth, 6) * 12 }}
            >
              {pageLabel(target)}
            </MenuItem>
          ))}
        </>
      ) : (
        <>
          <MenuItem
            type="button"
            role="menuitem"
            onClick={() => {
              onClose(false);
              void onOpen?.(state.item.id);
            }}
          >
            打开页面
          </MenuItem>
          {onCreate ? (
            <MenuItem
              type="button"
              role="menuitem"
              disabled={createPageBusy}
              onClick={() => {
                onClose(false);
                onCreate(state.item.id);
              }}
            >
              新建子页面
            </MenuItem>
          ) : null}
          <MenuItem type="button" role="menuitem" onClick={() => setChoosingDestination(true)}>
            移动页面
          </MenuItem>
          <MenuItem
            type="button"
            role="menuitem"
            onClick={() => {
              void navigator.clipboard
                .writeText(new URL(`/documents/${state.item.id}`, getPlatform().apiOrigin).href)
                .then(() => setCopyStatus('页面链接已复制'))
                .catch(() => setCopyStatus('无法复制链接，请检查浏览器剪贴板权限'));
            }}
          >
            复制页面链接
          </MenuItem>
        </>
      )}
      {copyStatus ? (
        <p className="page-tree-menu-status" role={copyStatus.startsWith('无法') ? 'alert' : 'status'}>
          {copyStatus}
        </p>
      ) : null}
    </MenuSurface>,
    document.body,
  );
}

function SortablePageRow({
  item,
  path,
  treeItem,
  dropTarget,
  hasChildren,
  collapsed,
  currentDocumentId,
  onOpenDocument,
  onToggle,
  onOpenMenu,
}: {
  item: DocumentTreeNode;
  path: string;
  treeItem: ItemInstance<DocumentTreeItem>;
  dropTarget?: 'inside' | 'before' | undefined;
  hasChildren: boolean;
  collapsed: boolean;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onToggle: (documentId: string) => void;
  onOpenMenu: (item: DocumentTreeNode, anchor: HTMLElement, x: number, y: number) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const title = pageLabel(item);
  // Horizontal intent changes hierarchy, not scroll width: translating the row
  // sideways lets auto-scroll add a second horizontal delta near the edge.
  return (
    <li
      {...treeItem.getProps()}
      ref={element => {
        setNodeRef(element);
        setActivatorNodeRef(element);
        treeItem.registerElement(element);
      }}
      aria-selected={item.id === currentDocumentId}
      aria-describedby={attributes['aria-describedby']}
      data-dragging={isDragging}
      onPointerDown={event => listeners?.onPointerDown?.(event)}
      onClick={() => treeItem.setFocused()}
      onFocus={() => treeItem.setFocused()}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        onOpenMenu(item, event.currentTarget, event.clientX, event.clientY);
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.nativeEvent.isComposing) return;
        listeners?.onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault();
          const bounds = event.currentTarget.getBoundingClientRect();
          onOpenMenu(item, event.currentTarget, bounds.left + 24, bounds.top + bounds.height);
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          treeItem.primaryAction();
        }
      }}
      data-page-id={item.id}
      data-drop-target={dropTarget}
      className={`sortable-page-row [&.page-target-flash]:outline [&.page-target-flash]:outline-accent transition-colors duration-[140ms] motion-reduce:transition-none my-px min-w-0 rounded-md focus-visible:outline-offset-[-2px] [&.is-dragging]:relative [&.is-dragging]:z-4 [&.is-dragging]:opacity-70 data-[drop-target=inside]:outline data-[drop-target=inside]:outline-accent data-[drop-target=before]:shadow-[0_-2px_var(--accent)]${isUnnamedDocument(item.title) ? ' [&_.page-link]:italic [&_.page-link]:text-muted' : ''}${isDragging ? ' is-dragging' : ''}${item.id === currentDocumentId ? ' is-current' : ''}`}
      style={
        {
          transform: CSS.Transform.toString(transform === null ? null : { ...transform, x: 0 }),
          transition,
          '--page-depth': item.depth,
        } as CSSProperties
      }
    >
      <div className="sortable-page-row-content group flex min-w-0 min-h-9 items-center [@media(pointer:coarse)]:min-h-11">
        <span className="page-row-edge" aria-hidden="true" />
        <div className="page-row-title flex flex-1 items-center pl-[calc(var(--page-depth,0)*12px)] [@media(pointer:coarse)]:pl-[calc(var(--page-depth,0)*10px)]">
          {hasChildren ? (
            <button
              type="button"
              className="page-collapse-button inline-grid shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-subtle cursor-pointer transition-colors hover:bg-hover hover:text-foreground focus-visible:bg-hover disabled:cursor-default disabled:opacity-50 h-9 w-[18px] [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-6"
              aria-label={`${collapsed ? '展开' : '折叠'}页面：${title}`}
              aria-expanded={!collapsed}
              onClick={() => onToggle(item.id)}
            >
              {collapsed ? (
                <CaretRightIcon aria-hidden="true" size={12} weight="bold" />
              ) : (
                <CaretDownIcon aria-hidden="true" size={12} weight="bold" />
              )}
            </button>
          ) : (
            <span className="page-collapse-spacer w-[18px] shrink-0 [@media(pointer:coarse)]:w-6" aria-hidden="true" />
          )}
          <PageNameButton
            title={title}
            path={path}
            depth={item.depth}
            current={item.id === currentDocumentId}
            onOpen={() => {
              void onOpenDocument?.(item.id);
            }}
          />
        </div>
        <span className="page-row-actions">
          <button
            type="button"
            className="page-more-actions inline-grid shrink-0 place-items-center rounded-md border-0 bg-transparent p-0 text-subtle cursor-pointer transition-colors hover:bg-hover hover:text-foreground focus-visible:bg-hover h-8 w-6 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:opacity-100"
            aria-label={`页面操作：${title}`}
            aria-haspopup="menu"
            onClick={event => {
              event.stopPropagation();
              const bounds = event.currentTarget.getBoundingClientRect();
              onOpenMenu(item, event.currentTarget, bounds.right, bounds.bottom);
            }}
          >
            <DotsThreeIcon aria-hidden="true" size={17} weight="bold" />
          </button>
        </span>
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
  const rootRef = useRef<HTMLDivElement>(null);
  const revealed = useRef('');
  const located = useRef('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const [dropProjection, setDropProjection] = useState<ReturnType<typeof projectDocumentDrop>>(null);
  const [menu, setMenu] = useState<PageMenuState | null>(null);
  const [dragging, setDragging] = useState(false);
  const flattened = useMemo(() => flattenDocumentTree(items, collapsed), [collapsed, items]);
  const parentIds = useMemo(() => new Set(items.map(item => item.parentId).filter(id => id !== null)), [items]);
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const ancestry = useMemo(() => {
    const result: string[] = [];
    const visited = new Set<string>();
    let id = currentDocumentId;
    while (id && !visited.has(id)) {
      visited.add(id);
      const parent = byId.get(id)?.parentId;
      if (!parent) break;
      result.push(parent);
      id = parent;
    }
    return result;
  }, [byId, currentDocumentId]);
  const locationKey =
    currentDocumentId && byId.has(currentDocumentId) ? `${currentDocumentId}:${ancestry.join('/')}` : '';
  useLayoutEffect(() => {
    if (!locationKey) {
      revealed.current = '';
      return;
    }
    if (revealed.current === locationKey) return;
    revealed.current = locationKey;
    setCollapsed(previous => {
      const next = new Set(previous);
      for (const id of ancestry) next.delete(id);
      return next.size === previous.size ? previous : next;
    });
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
  const expandedItems = useMemo(() => [...parentIds].filter(id => !collapsed.has(id)), [parentIds, collapsed]);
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
    initialState: { focusedItem: items[0]?.id ?? null },
    state: { expandedItems },
    setExpandedItems: updater => {
      setCollapsed(previous => {
        const expanded = [...parentIds].filter(id => !previous.has(id));
        const next = typeof updater === 'function' ? updater(expanded) : updater;
        return new Set([...parentIds].filter(id => !next.includes(id)));
      });
    },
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

  const toggle = (documentId: string) => {
    setCollapsed(current => {
      const next = new Set(current);
      if (next.has(documentId)) {
        next.delete(documentId);
      } else {
        next.add(documentId);
      }
      return next;
    });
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
      indentationWidth: 12,
    });
    setHorizontalOffset(0);
    if (projection === null) {
      return;
    }
    const active = flattened.find(item => item.id === activeId);
    if (active === undefined) {
      return;
    }
    void onMoveDocument({
      documentId: active.id,
      baseRevision: active.revision,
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
            indentationWidth: 12,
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
          <ul {...tree.getContainerProps('工作区页面')} className="page-list mt-1 mb-0 list-none p-0">
            {tree.getItems().map(treeItem => {
              const item = { ...treeItem.getItemData(), depth: treeItem.getItemMeta().level };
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
                  onToggle={toggle}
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
            moveTargets={(() => {
              const all = flattenDocumentTree(items, new Set());
              const index = all.findIndex(item => item.id === menu.item.id);
              let end = index + 1;
              while (end < all.length && all[end]!.depth > menu.item.depth) end++;
              return all.filter((_item, position) => position < index || position >= end);
            })()}
            onMove={targetParentId => {
              if (targetParentId === menu.item.parentId) return;
              const active = menu.item;
              closeMenu();
              if (targetParentId && collapsed.has(targetParentId)) toggle(targetParentId);
              void onMoveDocument({
                documentId: active.id,
                baseRevision: active.revision,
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
                    if (parentId && collapsed.has(parentId)) toggle(parentId);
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
