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
import { CaretDown, CaretRight, DotsSixVertical, FileText } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';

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
  hasChildren,
  collapsed,
  currentDocumentId,
  onOpenDocument,
  onToggle,
}: {
  item: DocumentTreeNode;
  hasChildren: boolean;
  collapsed: boolean;
  currentDocumentId?: string | undefined;
  onOpenDocument?: ((documentId: string) => void | Promise<void>) | undefined;
  onToggle: (documentId: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });
  const title = item.title || 'Untitled';
  return (
    <li
      ref={setNodeRef}
      className={`sortable-page-row${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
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
        <button
          type="button"
          className="page-link"
          aria-current={item.id === currentDocumentId ? 'page' : undefined}
          style={{ paddingInlineStart: `calc(var(--space-2) + ${item.depth} * 18px)` }}
          onClick={() => onOpenDocument?.(item.id)}
        >
          <FileText aria-hidden="true" size={16} />
          <span>{title}</span>
        </button>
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
}: SortablePageTreeProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const flattened = useMemo(() => flattenDocumentTree(items, collapsed), [collapsed, items]);
  const parentIds = useMemo(
    () => new Set(items.map((item) => item.parentId).filter((id) => id !== null)),
    [items],
  );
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
    const activeId = String(event.active.id);
    const overId = event.over === null ? null : String(event.over.id);
    if (overId === null || activeId === overId) {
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
      onDragMove={(event: DragMoveEvent) => setHorizontalOffset(event.delta.x)}
      onDragCancel={() => setHorizontalOffset(0)}
      onDragEnd={finishDrag}
    >
      <SortableContext items={flattened.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        <ul className="page-list" aria-label="Workspace pages">
          {flattened.map((item) => (
            <SortablePageRow
              key={item.id}
              item={item}
              hasChildren={parentIds.has(item.id)}
              collapsed={collapsed.has(item.id)}
              currentDocumentId={currentDocumentId}
              onOpenDocument={onOpenDocument}
              onToggle={toggle}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
