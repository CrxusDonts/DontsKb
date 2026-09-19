import { useQuery } from '@tanstack/react-query';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import type { DocumentApi } from '../documents/use-document';
import type { DocumentTreeItem } from '../workspace/document-tree';
import { containModalFocus } from '../workspace/modal-focus';
import { documentTreeQueryKey } from '../workspace/use-document-tree';
import { createWorkspaceExportApi, type WorkspaceExportApi } from './export-api';

type ExportTreeApi = Pick<DocumentApi, 'listDocumentTree'>;

type ExportTreeRow = {
  id: string;
  title: string;
  path: string;
  depth: number;
};

function compareItems(left: DocumentTreeItem, right: DocumentTreeItem): number {
  return left.sortOrder.localeCompare(right.sortOrder) || left.id.localeCompare(right.id);
}

function exportTreeRows(items: readonly DocumentTreeItem[]): ExportTreeRow[] {
  const byId = new Map(items.map(item => [item.id, item]));
  const children = new Map<string | null, DocumentTreeItem[]>();
  for (const item of items) {
    const parentId = item.parentId !== null && byId.has(item.parentId) ? item.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(item);
    children.set(parentId, siblings);
  }
  for (const siblings of children.values()) siblings.sort(compareItems);

  const rows: ExportTreeRow[] = [];
  const visited = new Set<string>();
  const append = (item: DocumentTreeItem, ancestors: readonly string[]) => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    const path = [...ancestors, item.title];
    rows.push({ id: item.id, title: item.title, path: path.join(' / '), depth: ancestors.length });
    for (const child of children.get(item.id) ?? []) append(child, path);
  };
  for (const root of children.get(null) ?? []) append(root, []);
  for (const item of [...items].sort(compareItems)) append(item, []);
  return rows;
}

function effectiveSelection(
  selected: ReadonlySet<string>,
  items: readonly DocumentTreeItem[],
  includeDescendants: boolean,
): Set<string> {
  const effective = new Set(selected);
  if (!includeDescendants) return effective;
  const children = new Map<string, string[]>();
  for (const item of items) {
    if (item.parentId === null) continue;
    const ids = children.get(item.parentId) ?? [];
    ids.push(item.id);
    children.set(item.parentId, ids);
  }
  const pending = [...selected];
  while (pending.length > 0) {
    const parentId = pending.pop()!;
    for (const childId of children.get(parentId) ?? []) {
      if (effective.has(childId)) continue;
      effective.add(childId);
      pending.push(childId);
    }
  }
  return effective;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : '导出失败，请重试。';
}

export function ExportDialog({
  api,
  treeApi,
  workspaceId,
  beforeExport,
  disabledReason,
  onClose,
  onExported,
}: {
  api?: WorkspaceExportApi | undefined;
  treeApi: ExportTreeApi;
  workspaceId?: string | undefined;
  beforeExport?: (() => Promise<void>) | undefined;
  disabledReason?: string | undefined;
  onClose: () => void;
  onExported?: ((count: number) => void) | undefined;
}) {
  const apiClient = useApiClient();
  const exportApi = useMemo(() => api ?? createWorkspaceExportApi(apiClient), [api, apiClient]);
  const treeQuery = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => treeApi.listDocumentTree(),
    select: items => (workspaceId === undefined ? items : items.filter(item => item.workspaceId === workspaceId)),
  });
  const items = treeQuery.data ?? [];
  const rows = useMemo(() => exportTreeRows(items), [items]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [includeDescendants, setIncludeDescendants] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const returnFocus = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null,
  );
  const objectUrls = useRef(new Set<string>());
  const releaseTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const onCloseRef = useRef(onClose);
  const onExportedRef = useRef(onExported);
  onCloseRef.current = onClose;
  onExportedRef.current = onExported;

  const effective = useMemo(
    () => effectiveSelection(selected, items, includeDescendants),
    [includeDescendants, items, selected],
  );
  const currentIds = useMemo(() => new Set(rows.map(row => row.id)), [rows]);
  const missingSelectedCount = [...selected].filter(id => !currentIds.has(id)).length;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleRows =
    normalizedQuery.length === 0
      ? rows
      : rows.filter(
          row =>
            row.title.toLocaleLowerCase().includes(normalizedQuery) ||
            row.path.toLocaleLowerCase().includes(normalizedQuery),
        );
  const overLimit = selected.size > 100 || effective.size > 100;
  const unavailable = treeQuery.isPending || treeQuery.error !== null || rows.length === 0;
  const blocked =
    busy || unavailable || selected.size === 0 || overLimit || missingSelectedCount > 0 || disabledReason !== undefined;

  const releaseObjectUrl = (url: string) => {
    if (!objectUrls.current.delete(url)) return;
    URL.revokeObjectURL(url);
  };

  const close = () => {
    active.current?.abort();
    onCloseRef.current();
  };

  useEffect(() => {
    mounted.current = true;
    search.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mounted.current = false;
      active.current?.abort();
      for (const timer of releaseTimers.current) clearTimeout(timer);
      releaseTimers.current.clear();
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current.clear();
      window.removeEventListener('keydown', onKeyDown);
      if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
    };
  }, []);

  const toggle = (id: string) => {
    if (busyRef.current) return;
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setError(null);
  };

  const download = async () => {
    if (busyRef.current || blocked) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    dialog.current?.focus({ preventScroll: true });
    const controller = new AbortController();
    active.current = controller;
    const documentIds = rows.filter(row => selected.has(row.id)).map(row => row.id);
    for (const id of selected) {
      if (!currentIds.has(id)) documentIds.push(id);
    }
    const exportedCount = effective.size;
    try {
      await beforeExport?.();
      controller.signal.throwIfAborted();
      const result = await exportApi.download({ documentIds, includeDescendants }, controller.signal);
      controller.signal.throwIfAborted();
      if (!mounted.current) return;
      if (getPlatform().kind === 'desktop') {
        const { saveDesktopFile } = await import('../../platform/desktop');
        const saved = await saveDesktopFile(result.blob, result.filename);
        if (saved && !controller.signal.aborted && mounted.current) {
          onExportedRef.current?.(exportedCount);
          onCloseRef.current();
        }
        return;
      }
      const url = URL.createObjectURL(result.blob);
      objectUrls.current.add(url);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.filename;
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        const timer = setTimeout(() => {
          releaseTimers.current.delete(timer);
          releaseObjectUrl(url);
          if (mounted.current) onCloseRef.current();
        }, 0);
        releaseTimers.current.add(timer);
      }
      onExportedRef.current?.(exportedCount);
    } catch (caught) {
      if (!controller.signal.aborted && mounted.current) setError(errorMessage(caught));
    } finally {
      if (active.current === controller) active.current = null;
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="document-dialog-backdrop">
      <section
        ref={dialog}
        className="document-dialog export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
        tabIndex={-1}
        onKeyDown={event => {
          if (
            !event.nativeEvent.isComposing &&
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            event.key.toLocaleLowerCase() === 'k'
          ) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          containModalFocus(event);
        }}
      >
        <div className="dialog-heading">
          <div>
            <div className="document-dialog-kicker">Markdown 交换格式</div>
            <h2 id="export-dialog-title">导出 Markdown 与附件</h2>
          </div>
          <button className="dialog-close" type="button" onClick={close}>
            关闭
          </button>
        </div>
        <p>选择要打包的页面。归档只包含所选范围引用的附件，最多 100 个页面，最终 ZIP 不超过 20 MiB。</p>
        <label className="export-search-field">
          <span>搜索页面</span>
          <input
            ref={search}
            type="search"
            value={query}
            disabled={busy}
            onChange={event => setQuery(event.currentTarget.value)}
            placeholder="按标题或路径搜索"
          />
        </label>
        <label className="export-descendants-option">
          <input
            type="checkbox"
            aria-label="包含子页面"
            checked={includeDescendants}
            disabled={busy}
            onChange={event => {
              setIncludeDescendants(event.currentTarget.checked);
              setError(null);
            }}
          />
          <span>
            <strong>包含子页面</strong>
            <small>将每个已选页面下的全部子页面一起导出</small>
          </span>
        </label>
        <p className="export-selection-summary" role="status">
          已选择 {selected.size} 个页面，将导出 {effective.size} 个页面
        </p>
        <div className="export-page-list" role="group" aria-label="可导出页面">
          {treeQuery.isPending ? <LoadingPlaceholder compact label="正在加载页面列表…" /> : null}
          {treeQuery.error !== null ? (
            <p className="dialog-error" role="alert">
              无法加载页面列表，请重试。
            </p>
          ) : null}
          {!treeQuery.isPending && treeQuery.error === null && rows.length === 0 ? <p>当前没有可导出的页面。</p> : null}
          {visibleRows.map(row => (
            <label key={row.id} className="export-page-option" style={{ '--export-depth': row.depth } as CSSProperties}>
              <input
                type="checkbox"
                aria-label={row.path}
                checked={selected.has(row.id)}
                disabled={busy}
                onChange={() => toggle(row.id)}
              />
              <span>
                <strong>{row.title}</strong>
                <small>{row.path}</small>
              </span>
            </label>
          ))}
          {!treeQuery.isPending && rows.length > 0 && visibleRows.length === 0 ? (
            <p>没有匹配的页面。已选择的其他页面会继续保留。</p>
          ) : null}
        </div>
        {overLimit ? (
          <p className="dialog-error" role="alert">
            实际会导出 {effective.size} 个页面，超过 100 个上限。请减少选择或关闭“包含子页面”。
          </p>
        ) : null}
        {missingSelectedCount > 0 ? (
          <p className="dialog-error" role="alert">
            有 {missingSelectedCount} 个已选页面已不在当前列表，请取消后重新打开导出并重新选择。
          </p>
        ) : null}
        {disabledReason === undefined ? null : (
          <p className="dialog-error" role="alert">
            {disabledReason}
          </p>
        )}
        {error === null ? null : (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        <div className="document-dialog-actions export-dialog-actions">
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary-button" type="button" disabled={blocked} onClick={() => void download()}>
            {busy ? '正在导出…' : '下载 ZIP'}
          </button>
        </div>
      </section>
    </div>
  );
}
