import type { BackendComponents } from '@dontskb/api-client';
import {
  type ContentSchemaVersion,
  CURRENT_CONTENT_SCHEMA_VERSION,
  type EditorDocument,
  extractPlainText,
  parseEditorDocument,
} from '@dontskb/editor';

export interface DocumentSnapshot {
  id: string;
  ownerId?: string;
  title: string;
  content: EditorDocument;
  /** Local editor format, distinct from the Java envelope schema version 4. */
  contentSchemaVersion: ContentSchemaVersion;
  revision: number;
  updatedAt: string;
}

export interface AncestorTreeItem {
  id: string;
  parentId: string | null;
}

export interface DocumentTreeItem extends AncestorTreeItem {
  ownerId?: string;
  title: string;
  displayTitle?: string;
  previewText?: string;
  sortOrder: string;
  position?: number;
  manualSortOrder?: boolean;
  revision?: number;
}

export function collectDocumentAncestors<T extends AncestorTreeItem>(
  items: readonly T[] | ReadonlyMap<string, T>,
  currentId?: string,
): T[] {
  if (currentId === undefined) return [];
  const byId = items instanceof Map ? items : new Map((items as readonly T[]).map(item => [item.id, item]));
  const visited = new Set([currentId]);
  const ancestors: T[] = [];
  let parentId = byId.get(currentId)?.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) break;
    ancestors.push(parent);
    parentId = parent.parentId;
  }
  return ancestors.reverse();
}

export function formatDocumentAncestorPath<T extends AncestorTreeItem>(
  items: readonly T[] | ReadonlyMap<string, T>,
  currentId: string | undefined,
  labelOf: (item: T) => string,
  fallback = '',
): string {
  const ancestors = collectDocumentAncestors(items, currentId);
  return ancestors.length > 0 ? ancestors.map(labelOf).join(' / ') : fallback;
}

const shortDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatShortDateTime(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return shortDateTimeFormatter.format(date);
}

export function formatRelativeDocumentDate(
  value: string | undefined,
  now: Date = new Date(),
  fallback = '未记录时间',
): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) {
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes} 分钟前`;
    return `${Math.floor(minutes / 60)} 小时前`;
  }
  if (date.toDateString() === yesterday.toDateString()) return '昨天';
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function countDocumentCharacters(content: EditorDocument): number {
  return Array.from(extractPlainText(content).replace(/\s/g, '')).length;
}

export function nativeContent(content: EditorDocument): BackendComponents['schemas']['DocumentContent'] {
  // Validate the actual Tiptap format before narrowing its generic TS node shape to the generated contract.
  const editor = parseEditorDocument(content);
  return { schemaVersion: 4, editor: editor as unknown as BackendComponents['schemas']['EditorDocument'] };
}
export function toDocumentSnapshot(document: BackendComponents['schemas']['Document']): DocumentSnapshot {
  if (document.content.schemaVersion !== 4)
    throw new Error('该正文版本尚未接入当前编辑器，请保留原文并使用受支持的文档。');
  return {
    id: document.id,
    ownerId: document.ownerId,
    title: document.title,
    content: parseEditorDocument(document.content.editor),
    contentSchemaVersion: CURRENT_CONTENT_SCHEMA_VERSION,
    revision: document.revision,
    updatedAt: document.updatedAt,
  };
}
