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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem as MenuItem,
} from '@dontskb/ui/kit/dropdown-menu';
import { hotkeysCoreFeature, type ItemInstance, syncDataLoaderFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { ChevronRight, Ellipsis, Folder, FolderOpen, GripVertical } from 'lucide-react';
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { isUnnamedDocument } from '../../navigation/document-display-title';
import { PageNameButton } from '../navigation/page-name-button';
import {
  copyDocumentPageLink,
  type DocumentTreeItem,
  type DocumentTreeNode,
  documentMoveTargets,
  flattenDocumentTree,
  orderDocumentTreeSiblings,
  projectDocumentDrop,
} from './document-tree';
import type { DocumentTreeMoveRequest } from './use-document-tree';
import { usePageTreeMotion } from './use-page-tree-motion';
import '../../../styles/base.css';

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
  const returnFocusRef = useRef<HTMLElement | null>(state.anchor);
  returnFocusRef.current = state.anchor;
  const menuRef = useRef<HTMLDivElement>(null);
  const restoreMenuFocus = useRef(true);
  const [copyStatus, setCopyStatus] = useState('');
  const [choosingDestination, setChoosingDestination] = useState(false);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() =>
      menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [choosingDestination]);
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={open => {
        if (!open) onClose(false);
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none fixed size-0 border-0 p-0"
          style={{ left: state.x, top: state.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={menuRef}
        sideOffset={0}
        align="start"
        collisionPadding={8}
        className="min-w-[210px] max-w-[min(300px,calc(100vw-16px))]"
        aria-labelledby={undefined}
        aria-label={`页面操作：${pageLabel(state.item)}`}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (restoreMenuFocus.current) returnFocusRef.current?.focus({ preventScroll: true });
        }}
      >
        <p className="page-tree-menu-title m-0 truncate px-[9px] pt-[7px] pb-1.5 text-[13px] leading-[1.35] text-kb-fg-muted">
          {pageLabel(state.item)}
        </p>
        {choosingDestination ? (
          <>
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                setChoosingDestination(false);
              }}
            >
              返回页面操作
            </MenuItem>
            <MenuItem role="menuitem" disabled={state.item.parentId === null} onClick={() => onMove(null)}>
              工作区顶层
            </MenuItem>
            {moveTargets.map(target => (
              <MenuItem
                key={target.id}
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
              role="menuitem"
              onClick={() => {
                restoreMenuFocus.current = false;
                onClose(false);
                void onOpen?.(state.item.id);
              }}
            >
              打开页面
            </MenuItem>
            {onCreate ? (
              <MenuItem
                role="menuitem"
                disabled={createPageBusy}
                onClick={() => {
                  restoreMenuFocus.current = false;
                  onClose(false);
                  onCreate(state.item.id);
                }}
              >
                新建子页面
              </MenuItem>
            ) : null}
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                setChoosingDestination(true);
              }}
            >
              移动页面
            </MenuItem>
            <MenuItem
              role="menuitem"
              onSelect={event => {
                event.preventDefault();
                void copyDocumentPageLink(state.item.id)
                  .then(() => setCopyStatus('页面链接已复制'))
                  .catch(() => setCopyStatus('无法复制链接，请检查浏览器剪贴板权限'));
              }}
            >
              复制页面链接
            </MenuItem>
          </>
        )}
        {copyStatus ? (
          <p
            className="page-tree-menu-status mx-[9px] mt-1 mb-[5px] text-[13px] leading-[1.4] text-kb-fg-muted"
            role={copyStatus.startsWith('无法') ? 'alert' : 'status'}
          >
            {copyStatus}
          </p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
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
  onPrefetchDocument,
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
  onPrefetchDocument?: ((documentId: string) => void) | undefined;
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
      onDragStart={event => {
        const payload = JSON.stringify({ id: item.id, title });
        event.dataTransfer?.setData('application/x-dontskb-document', payload);
        event.dataTransfer?.setData('text/plain', title);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
      }}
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
      data-folder={hasChildren}
      data-drop-target={dropTarget}
      className={`sortable-page-row group relative my-px min-w-0 rounded-[9px]! border-0! bg-transparent! text-kb-fg! hover:bg-white/45! aria-selected:bg-white/85! aria-selected:font-semibold aria-selected:shadow-[0_1px_2px_rgb(30_60_40/0.06)] [[data-theme=dark]_&]:hover:bg-white/5! [[data-theme=dark]_&]:aria-selected:bg-white/10! before:pointer-events-none before:absolute before:left-0.5 before:top-1.5 before:bottom-1.5 before:w-[2.5px] before:rounded-full before:bg-kb-primary before:opacity-0 aria-selected:before:opacity-100 before:transition-opacity before:duration-150 transition-colors duration-(--kb-dur-fast) motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-kb-primary focus-visible:outline-offset-[-2px] [&.is-dragging]:relative [&.is-dragging]:z-4 [&.is-dragging]:opacity-70 data-[drop-target=inside]:bg-kb-tint!${isUnnamedDocument(item.title) ? ' [&_.page-link]:italic' : ''}${isDragging ? ' is-dragging' : ''}${item.id === currentDocumentId ? ' is-current' : ''}`}
      style={
        {
          transform: CSS.Transform.toString(transform === null ? null : { ...transform, x: 0 }),
          transition,
          '--page-depth': item.depth,
        } as CSSProperties
      }
    >
      {dropTarget && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 h-0.5 bg-kb-primary ${dropTarget === 'before' ? 'top-0' : 'bottom-0'}`}
        />
      )}
      <div className="sortable-page-row-content flex min-w-0 min-h-8 items-center pointer-coarse:min-h-11">
        <div className="flex min-w-0 flex-1 items-center" style={{ paddingInlineStart: item.depth * 18 }}>
          {hasChildren ? (
            <button
              type="button"
              className="page-collapse-button inline-grid h-8 w-[18px] shrink-0 cursor-pointer place-items-center rounded-[9px] border-0 bg-transparent p-0 text-kb-fg-muted hover:bg-white/45 [[data-theme=dark]_&]:hover:bg-white/5 focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11 pointer-coarse:min-w-6"
              aria-label={`${collapsed ? '展开' : '折叠'}页面：${title}`}
              aria-expanded={!collapsed}
              onClick={() => onToggle(item.id)}
            >
              <ChevronRight
                aria-hidden="true"
                size={12}
                className={
                  collapsed
                    ? 'transition-transform duration-150 ease-(--kb-ease-out) motion-reduce:transition-none'
                    : 'rotate-90 transition-transform duration-150 ease-(--kb-ease-out) motion-reduce:transition-none'
                }
              />
            </button>
          ) : (
            <span className="w-[18px] shrink-0 pointer-coarse:min-w-6" aria-hidden="true" />
          )}
          {hasChildren ? (
            collapsed ? (
              <Folder className="mr-1 shrink-0 text-kb-fg-muted" aria-hidden="true" size={15} />
            ) : (
              <FolderOpen className="mr-1 shrink-0 text-kb-fg-muted" aria-hidden="true" size={15} />
            )
          ) : null}
          <PageNameButton
            title={title}
            path={path}
            showIcon={!hasChildren}
            depth={item.depth}
            current={item.id === currentDocumentId}
            onPrefetch={
              onPrefetchDocument && item.id !== currentDocumentId ? () => onPrefetchDocument(item.id) : undefined
            }
            onOpen={() => {
              void onOpenDocument?.(item.id);
            }}
          />
        </div>
        <span className="page-row-actions sticky right-0 z-2 self-stretch ml-auto flex shrink-0 items-center bg-inherit! before:hidden">
          <span
            draggable
            aria-hidden="true"
            title="拖拽到 Agent 输入框引用此页面"
            className="page-drag-reference inline-grid h-8 w-4 shrink-0 cursor-grab place-items-center rounded-[7px] text-kb-fg-faint opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-75 hover:opacity-100 hover:bg-white/45 active:cursor-grabbing [[data-theme=dark]_&]:hover:bg-white/5"
          >
            <GripVertical size={12} aria-hidden="true" />
          </span>
          <button
            type="button"
            className="page-more-actions inline-grid h-8 w-6 shrink-0 cursor-pointer place-items-center rounded-[9px] border-0 bg-transparent p-0 text-kb-fg-muted opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-100 group-focus-within:opacity-100 group-aria-selected:opacity-100 hover:bg-white/45 [[data-theme=dark]_&]:hover:bg-white/5 focus-visible:ring-[3px] focus-visible:ring-kb-ring [@media(hover:none)]:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
            aria-label={`页面操作：${title}`}
            aria-haspopup="menu"
            onClick={event => {
              event.stopPropagation();
              const bounds = event.currentTarget.getBoundingClientRect();
              onOpenMenu(item, event.currentTarget, bounds.right, bounds.bottom);
            }}
          >
            <Ellipsis aria-hidden="true" size={17} />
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
  onPrefetchDocument,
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
                  onPrefetchDocument={onPrefetchDocument}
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
            moveTargets={documentMoveTargets(items, menu.item.id)}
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
