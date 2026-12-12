import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { ItemInstance } from '@headless-tree/core';
import { ChevronRight, Ellipsis, Folder, FolderOpen, GripVertical } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { DocumentTreeItem } from '../../documents/document-contract';
import { isUnnamedDocument } from '../../navigation/document-display-title';
import { PageNameButton } from '../navigation/page-name-button';
import type { DocumentTreeNode } from './document-tree';
import { pageLabel } from './optimistic-tree';

export function SortablePageRow({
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
  onToggle: () => void;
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
      className={`sortable-page-row group relative my-px min-w-0 rounded-full! border-0! bg-transparent! text-kb-ink-2! hover:bg-kb-hover! hover:text-kb-ink! aria-selected:bg-kb-well! aria-selected:font-semibold aria-selected:text-kb-ink! transition-colors duration-(--kb-dur-fast) motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-kb-amber focus-visible:outline-offset-[-2px] [&.is-dragging]:relative [&.is-dragging]:z-4 [&.is-dragging]:opacity-70 data-[drop-target=inside]:bg-kb-well!${isUnnamedDocument(item.title) ? ' [&_.page-link]:italic' : ''}${isDragging ? ' is-dragging' : ''}${item.id === currentDocumentId ? ' is-current' : ''}`}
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
          className={`pointer-events-none absolute inset-x-0 h-0.5 bg-kb-amber ${dropTarget === 'before' ? 'top-0' : 'bottom-0'}`}
        />
      )}
      <div className="sortable-page-row-content flex min-w-0 min-h-8 items-center pointer-coarse:min-h-11">
        <div className="flex min-w-0 flex-1 items-center" style={{ paddingInlineStart: item.depth * 18 }}>
          {hasChildren ? (
            <button
              type="button"
              className="page-collapse-button inline-grid h-8 w-[18px] shrink-0 cursor-pointer place-items-center rounded-kb-ribbon border-0 bg-transparent p-0 text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring pointer-coarse:min-h-11 pointer-coarse:min-w-6"
              aria-label={`${collapsed ? '展开' : '折叠'}页面：${title}`}
              aria-expanded={!collapsed}
              onClick={onToggle}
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
              <Folder
                className={
                  item.id === currentDocumentId ? 'mr-1 shrink-0 text-kb-amber' : 'mr-1 shrink-0 text-kb-ink-2'
                }
                aria-hidden="true"
                size={15}
              />
            ) : (
              <FolderOpen
                className={
                  item.id === currentDocumentId ? 'mr-1 shrink-0 text-kb-amber' : 'mr-1 shrink-0 text-kb-ink-2'
                }
                aria-hidden="true"
                size={15}
              />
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
        <span className="page-row-actions sticky right-0 z-2 self-stretch ml-auto flex shrink-0 items-center pr-2 pointer-coarse:pr-0 bg-inherit! before:hidden">
          <span
            draggable
            aria-hidden="true"
            title="拖拽到 Agent 输入框引用此页面"
            className="page-drag-reference inline-grid h-8 w-4 shrink-0 cursor-grab place-items-center rounded-kb-ribbon text-kb-fg-faint opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-75 hover:opacity-100 hover:bg-kb-hover active:cursor-grabbing"
          >
            <GripVertical size={12} aria-hidden="true" />
          </span>
          <button
            type="button"
            className="page-more-actions inline-grid h-8 w-6 shrink-0 cursor-pointer place-items-center rounded-kb-ribbon border-0 bg-transparent p-0 text-kb-fg-muted opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-100 group-focus-within:opacity-100 group-aria-selected:opacity-100 hover:bg-kb-hover hover:text-kb-fg focus-visible:ring-[3px] focus-visible:ring-kb-ring [@media(hover:none)]:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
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
