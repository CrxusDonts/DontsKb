import { isImeComposing } from '../../ui/ime';
import { Button } from '@dontskb/ui/kit/button';
import { Checkbox } from '@dontskb/ui/kit/checkbox';
import { Dialog, DialogContent, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { useQuery } from '@tanstack/react-query';
import { Download as FileArrowDownIcon, Search as MagnifyingGlassIcon } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { EmptyState } from '../../ui/empty-state';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { detachNotificationRetry, dismissNotification, notify } from '../../ui/notifications';
import type { DocumentApi } from '../documents/use-document';
import type { DocumentTreeItem } from '../workspace/tree/document-tree';
import { documentTreeQueryKey } from '../workspace/tree/use-document-tree';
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
    const title = item.title.trim() || '未命名页面';
    const path = [...ancestors, title];
    rows.push({ id: item.id, title, path: path.join(' / '), depth: ancestors.length });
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
  initialDocumentIds,
  returnFocusTo,
  beforeExport,
  disabledReason,
  onClose,
  onExported,
}: {
  api?: WorkspaceExportApi | undefined;
  treeApi: ExportTreeApi;
  workspaceId?: string | undefined;
  initialDocumentIds?: string[] | undefined;
  returnFocusTo?: HTMLElement | null | undefined;
  beforeExport?: (() => Promise<void>) | undefined;
  disabledReason?: string | undefined;
  onClose: () => void;
  onExported?: ((count: number) => void) | undefined;
}) {
  const apiClient = useBackendClient();
  const exportApi = useMemo(() => api ?? createWorkspaceExportApi(apiClient), [api, apiClient]);
  const treeQuery = useQuery({
    queryKey: documentTreeQueryKey,
    queryFn: () => treeApi.listDocumentTree(),
    select: items =>
      workspaceId === undefined
        ? items
        : items.filter(
            item =>
              item.ownerId === workspaceId ||
              item.workspaceId === workspaceId ||
              (item.ownerId === undefined && item.workspaceId === undefined),
          ),
  });
  const items = treeQuery.data ?? [];
  const rows = useMemo(() => exportTreeRows(items), [items]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialDocumentIds));
  const [includeDescendants, setIncludeDescendants] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const returnFocus = useRef<HTMLElement | null>(
    returnFocusTo ??
      (document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null),
  );
  const objectUrls = useRef(new Set<string>());
  const preparedArchive = useRef<{
    selectionKey: string;
    blob: Blob;
    filename: string;
    count: number;
    delivered: boolean;
  } | null>(null);
  const resumeDownload = useRef<(reusePrepared: boolean) => Promise<void>>(async () => {});
  const errorNotification = useRef<string | undefined>(undefined);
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
    if (errorNotification.current) dismissNotification('workspace-export', errorNotification.current);
    active.current?.abort();
    onCloseRef.current();
  };

  useEffect(() => {
    mounted.current = true;
    search.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isImeComposing(event) || event.defaultPrevented) return;
      event.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mounted.current = false;
      if (errorNotification.current) detachNotificationRetry('workspace-export', errorNotification.current);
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

  const download = async (reusePrepared = false) => {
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
    const selectionKey = JSON.stringify({ documentIds, includeDescendants });
    if (!reusePrepared || preparedArchive.current?.selectionKey !== selectionKey) preparedArchive.current = null;
    try {
      if (preparedArchive.current?.delivered) {
        onExportedRef.current?.(preparedArchive.current.count);
        notify({ topic: 'workspace-export', tone: 'success', message: '导出结果已更新。' });
        onCloseRef.current();
        return;
      }
      if (preparedArchive.current === null) await beforeExport?.();
      controller.signal.throwIfAborted();
      const result =
        preparedArchive.current ?? (await exportApi.download({ documentIds, includeDescendants }, controller.signal));
      preparedArchive.current = { ...result, selectionKey, count: exportedCount, delivered: false };
      controller.signal.throwIfAborted();
      if (!mounted.current) return;
      if (getPlatform().kind !== 'web') {
        const { saveNativeFile } = await import('../../platform/save-file');
        const saved = await saveNativeFile(result.blob, result.filename);
        if (saved && !controller.signal.aborted && mounted.current) {
          preparedArchive.current.delivered = true;
          notify({ topic: 'workspace-export', tone: 'success', message: `已保存 ${exportedCount} 个页面的 ZIP。` });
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
        preparedArchive.current.delivered = true;
        notify({ topic: 'workspace-export', tone: 'success', message: `已开始下载 ${exportedCount} 个页面的 ZIP。` });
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
      if (!controller.signal.aborted && mounted.current) {
        const message = preparedArchive.current?.delivered
          ? '导出文件已交付，界面更新未完成。重试只会更新界面。'
          : errorMessage(caught);
        setError(message);
        errorNotification.current = notify({
          topic: 'workspace-export',
          tone: 'error',
          message,
          retryLabel: preparedArchive.current?.delivered
            ? '重试更新'
            : preparedArchive.current
              ? '重试保存'
              : '重试导出',
          onRetry: () => resumeDownload.current(true),
        });
      }
    } finally {
      if (active.current === controller) active.current = null;
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  resumeDownload.current = download;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent
        size="md"
        ref={dialog}
        className="gap-0 max-h-[88dvh] max-sm:max-h-[calc(100dvh-1rem)] max-sm:p-5 [&_h2]:mt-2 [&>p]:my-3 [&>p]:text-[13px] [&>p]:leading-7 [&>p]:text-kb-fg-muted"
        aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          search.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={event => {
          if (isImeComposing(event)) event.preventDefault();
        }}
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
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-kb-fg-faint">Markdown 交换格式</div>
            <DialogTitle>导出 Markdown 与附件</DialogTitle>
          </div>
        </div>
        <p>选择要打包的页面。归档只包含所选范围引用的附件，最多 100 个页面，最终 ZIP 不超过 20 MiB。</p>
        <label className="mt-5 mb-4 grid gap-2 text-sm font-medium">
          <span>搜索页面</span>
          <Input
            ref={search}
            type="search"
            value={query}
            disabled={busy}
            onChange={event => setQuery(event.currentTarget.value)}
            placeholder="按标题或路径搜索"
          />
        </label>
        <label className="my-4 flex min-h-11 cursor-pointer items-start gap-3 rounded-kb-card border border-kb-line bg-kb-panel p-3.5 [&>[role=checkbox]]:mt-1 [&>[role=checkbox]]:size-4 [&>[role=checkbox]]:shrink-0 [&>[role=checkbox]]:accent-[var(--kb-primary)] [&>span]:grid [&>span]:min-w-0 [&>span]:gap-1 [&_strong]:text-sm [&_small]:text-xs [&_small]:leading-5 [&_small]:text-kb-fg-muted">
          <Checkbox
            aria-label="包含子页面"
            checked={includeDescendants}
            disabled={busy}
            onCheckedChange={checked => {
              setIncludeDescendants(checked === true);
              setError(null);
            }}
          />
          <span>
            <strong>包含子页面</strong>
            <small>将每个已选页面下的全部子页面一起导出</small>
          </span>
        </label>
        <p className="my-3 text-xs !text-kb-fg-muted" role="status">
          已选择 {selected.size} 个页面，将导出 {effective.size} 个页面
        </p>
        <div
          className="max-h-[36dvh] min-h-28 overflow-y-auto rounded-kb-card border border-kb-line bg-kb-paper p-2 [&>p]:px-2 [&>p]:text-sm [&>p]:leading-6 [&>p]:text-kb-fg-muted"
          role="group"
          aria-label="可导出页面"
        >
          {treeQuery.isPending ? <LoadingPlaceholder compact label="正在加载页面列表…" /> : null}
          {treeQuery.error !== null ? (
            <div
              className="my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 text-kb-danger"
              role="alert"
            >
              <p className="mt-0 mb-2">无法加载页面列表，请重试。</p>
              <Button type="button" disabled={treeQuery.isFetching} onClick={() => void treeQuery.refetch()}>
                {treeQuery.isFetching ? '正在重新加载…' : '重试加载页面'}
              </Button>
            </div>
          ) : null}
          {!treeQuery.isPending && treeQuery.error === null && rows.length === 0 ? (
            <EmptyState icon={<FileArrowDownIcon size={24} />}>写下第一页后，即可把内容与附件打包带走。</EmptyState>
          ) : null}
          {visibleRows.map(row => (
            <label
              key={row.id}
              className="flex min-h-12 cursor-pointer items-start gap-3 rounded-kb-menu-item py-2 pr-3 pl-[calc(0.75rem+min(var(--export-depth),5)*0.75rem)] transition-colors hover:bg-kb-tint/55 focus-within:bg-kb-tint/55 [&>[role=checkbox]]:mt-1 [&>[role=checkbox]]:size-4 [&>[role=checkbox]]:shrink-0 [&>[role=checkbox]]:accent-[var(--kb-primary)] [&>span]:grid [&>span]:min-w-0 [&>span]:gap-0.5 [&_strong]:break-words [&_strong]:text-sm [&_small]:break-words [&_small]:text-xs [&_small]:leading-5 [&_small]:text-kb-fg-muted"
              style={{ '--export-depth': row.depth } as CSSProperties}
            >
              <Checkbox
                aria-label={row.path}
                checked={selected.has(row.id)}
                disabled={busy}
                onCheckedChange={() => toggle(row.id)}
              />
              <span>
                <strong>{row.title}</strong>
                <small>{row.path}</small>
              </span>
            </label>
          ))}
          {!treeQuery.isPending && rows.length > 0 && visibleRows.length === 0 ? (
            <EmptyState
              icon={<MagnifyingGlassIcon size={24} />}
              action={
                <Button type="button" disabled={busy} onClick={() => setQuery('')}>
                  清空搜索
                </Button>
              }
            >
              没有匹配的页面，已选择的其他页面仍会保留。
            </EmptyState>
          ) : null}
        </div>
        {overLimit ? (
          <p
            className="my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 !text-kb-danger"
            role="alert"
          >
            实际会导出 {effective.size} 个页面，超过 100 个上限。请减少选择或关闭“包含子页面”。
          </p>
        ) : null}
        {missingSelectedCount > 0 ? (
          <p
            className="my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 !text-kb-danger"
            role="alert"
          >
            有 {missingSelectedCount} 个已选页面已不在当前列表，请取消后重新打开导出并重新选择。
          </p>
        ) : null}
        {disabledReason === undefined ? null : (
          <p
            className="my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-sm leading-6 !text-kb-danger"
            role="alert"
          >
            {disabledReason}
          </p>
        )}
        {error === null ? null : (
          <div
            className="my-3 rounded-kb-card border border-kb-danger/25 bg-kb-danger-tint px-3.5 py-2.5 text-[13px] leading-6 text-kb-danger"
            role="alert"
          >
            <p className="m-0">{error}</p>
            <Button variant="ghost" disabled={busy} onClick={() => void download(true)}>
              {preparedArchive.current?.delivered ? '重试更新' : preparedArchive.current ? '重试保存' : '重试导出'}
            </Button>
          </div>
        )}
        <div className="sticky -bottom-6 -mx-6 -mb-6 mt-6 flex flex-wrap justify-end gap-2 border-t border-kb-line bg-kb-surface px-6 py-4 max-sm:-bottom-5 max-sm:-mx-5 max-sm:-mb-5 max-sm:px-5">
          <Button type="button" variant="ghost" onClick={close}>
            取消
          </Button>
          <Button
            variant="primary"
            type="button"
            disabled={blocked}
            onClick={() => void download(preparedArchive.current !== null)}
          >
            {busy ? '正在导出…' : '下载 ZIP'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
