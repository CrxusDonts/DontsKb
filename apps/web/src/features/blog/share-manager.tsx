import { Badge } from '@dontskb/ui/kit/badge';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { Tooltip } from '@dontskb/ui/kit/tooltip';
import { QueryClientContext } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Copy, ExternalLink, FileText, Link2, Search, Settings2, Trash2 } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { confirmAction } from '../../ui/confirm-action';
import { EmptyState } from '../../ui/empty-state';
import { Field } from '../../ui/field';
import { formatLocalDateTime24 } from '../../ui/format-utils';
import { InlineNotice } from '../../ui/inline-notice';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { notify } from '../../ui/notifications';
import {
  createShareApi,
  type DocumentShareItem,
  documentShareQueryKey,
  documentSharesQueryKey,
  isShareLive,
  resolveShareUrl,
  type ShareApi,
} from './share-api';
import { DocumentShareDialog } from './share-dialog';

type ShareFilter = 'all' | 'live' | 'disabled' | 'expired';

function matchesFilter(item: DocumentShareItem, filter: ShareFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'live') return isShareLive(item) && item.documentActive;
  if (filter === 'expired') return item.expired;
  return !item.enabled && !item.expired;
}

function itemBadge(item: DocumentShareItem): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (!item.documentActive) return { label: '原文档在回收站', tone: 'neutral' };
  if (item.expired) return { label: '已过期', tone: 'warning' };
  if (item.enabled) return { label: '分享中', tone: 'success' };
  return { label: '已关闭', tone: 'neutral' };
}

export function ShareManager({ enabled, apiOverride }: { enabled: boolean; apiOverride?: ShareApi | undefined }) {
  const client = useBackendClient();
  const queryClient = useContext(QueryClientContext);
  const api = useMemo(() => apiOverride ?? createShareApi(client), [apiOverride, client]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ShareFilter>('all');
  const [items, setItems] = useState<DocumentShareItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [editing, setEditing] = useState<DocumentShareItem | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(() => setReloadNonce(n => n + 1), []);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void api
      .list(controller.signal)
      .then(value => {
        if (!controller.signal.aborted) setItems(value);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : '无法读取分享列表');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, enabled, reloadNonce]);
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return items.filter(item => {
      if (!matchesFilter(item, filter)) return false;
      if (!keyword) return true;
      const title = (item.documentTitle || '未命名页面').toLowerCase();
      return title.includes(keyword) || item.token.toLowerCase().includes(keyword);
    });
  }, [items, filter, query]);

  const handleCopy = async (item: DocumentShareItem) => {
    try {
      await navigator.clipboard.writeText(resolveShareUrl(item));
      setCopiedId(item.id);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedId(null), 2000);
      notify({ topic: 'share-list-copy', tone: 'success', message: '分享链接已复制' });
    } catch {
      setActionError('无法复制链接，请检查浏览器剪贴板权限。');
    }
  };

  const handleQuickToggle = async (item: DocumentShareItem) => {
    if (busyId) return;
    if (item.expired && !item.enabled) {
      setEditing(item);
      return;
    }
    setBusyId(item.id);
    setActionError('');
    try {
      const nextEnabled = !item.enabled;
      const saved = await api.upsert(item.documentId, {
        enabled: nextEnabled,
        expirationPolicy: 'keep',
        baseRevision: item.revision,
      });
      queryClient?.setQueryData(documentShareQueryKey(item.documentId), saved);
      void queryClient?.invalidateQueries({ queryKey: documentSharesQueryKey });
      setItems(prev => prev.map(row => (row.id === item.id ? { ...row, ...saved } : row)));
      notify({
        topic: 'share-list-toggle',
        tone: 'success',
        message: nextEnabled ? '已开启分享链接' : '已关闭分享链接',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '切换分享状态失败，请刷新后重试。');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: DocumentShareItem) => {
    if (busyId) return;
    const confirmed = await confirmAction(
      `删除「${item.documentTitle || '未命名页面'}」的分享记录后，原链接将立即失效且无法恢复。`,
      {
        title: '删除分享链接',
        confirmLabel: '删除链接',
        cancelLabel: '取消',
      },
    );
    if (!confirmed) return;
    setBusyId(item.id);
    setActionError('');
    try {
      await api.remove(item.documentId);
      queryClient?.setQueryData(documentShareQueryKey(item.documentId), null);
      void queryClient?.invalidateQueries({ queryKey: documentSharesQueryKey });
      setItems(prev => prev.filter(row => row.id !== item.id));
      notify({ topic: 'share-list-delete', tone: 'success', message: '已删除分享链接' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败，请稍后重试。');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-w-0">
      <h3 className="sr-only">分享链接</h3>
      <p className="mt-0 mb-4 text-[13px] leading-relaxed text-pretty text-kb-fg-muted">
        管理所有单篇文章的私密只读链接。无需配置公开博客，链接自动同步文章最新保存的内容。
      </p>

      <search
        aria-label="筛选分享链接"
        className="kb-glass-panel mb-4 grid items-end gap-3 rounded-kb-panel p-4 min-[640px]:grid-cols-[minmax(0,1fr)_168px]"
      >
        <Field label="搜索已分享文章" className="[&>label]:text-[12.5px] [&>label]:font-medium [&>label]:text-kb-ink">
          {props => (
            <div className="relative flex items-center">
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 text-kb-ink-3" />
              <Input
                {...props}
                type="search"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="pl-8"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="搜索文章标题"
              />
            </div>
          )}
        </Field>
        <div>
          <Select value={filter} onValueChange={value => setFilter(value as ShareFilter)}>
            <SelectTrigger aria-label="分享状态">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              <SelectItem value="live">分享中</SelectItem>
              <SelectItem value="disabled">已关闭</SelectItem>
              <SelectItem value="expired">已过期</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </search>

      {actionError && (
        <div className="mb-3">
          <InlineNotice tone="error">{actionError}</InlineNotice>
        </div>
      )}

      {loading && items.length === 0 ? (
        <LoadingPlaceholder list label="正在读取分享链接…" />
      ) : loadError ? (
        <div className="kb-glass-panel grid gap-3 rounded-kb-panel p-5">
          <InlineNotice tone="error">{loadError}</InlineNotice>
          <div>
            <Button variant="secondary" size="sm" onClick={reload}>
              重新读取
            </Button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState icon={<Link2 size={24} aria-hidden="true" />}>
          {items.length === 0
            ? '还没有分享链接。打开任意文章，点击顶部栏的分享图标即可生成私密只读链接。'
            : '没有匹配的分享链接，尝试清空搜索词或切换状态筛选。'}
        </EmptyState>
      ) : (
        <ul className="m-0 grid list-none gap-2.5 p-0">
          {filtered.map(item => {
            const live = isShareLive(item) && item.documentActive;
            const badge = itemBadge(item);
            const url = resolveShareUrl(item);
            const rowBusy = busyId === item.id;
            const displayTitle = item.documentTitle.trim() || '未命名页面';

            return (
              <li
                key={item.id}
                className="kb-glass-panel flex flex-col gap-3 rounded-kb-panel px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText size={15} aria-hidden="true" className="shrink-0 text-kb-ink-3" />
                    {item.documentActive ? (
                      <Link
                        to="/documents/$documentId"
                        params={{ documentId: item.documentId }}
                        className="truncate text-[14px] font-medium text-kb-ink no-underline hover:text-kb-amber"
                      >
                        {displayTitle}
                      </Link>
                    ) : (
                      <span className="truncate text-[14px] font-medium text-kb-ink-3">{displayTitle}</span>
                    )}
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-kb-ink-2">
                    <span className="max-w-full truncate font-kb-mono text-[11.5px] text-kb-ink-3">
                      /s/{item.token.slice(0, 10)}…
                    </span>
                    <span>
                      {item.expiresAt
                        ? `${item.expired ? '已于' : '有效期至'} ${formatLocalDateTime24(item.expiresAt, 'zh-CN')}`
                        : '永久有效'}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Tooltip content={copiedId === item.id ? '已复制' : '复制分享链接'}>
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!live || rowBusy}
                      label="复制分享链接"
                      icon={
                        copiedId === item.id ? (
                          <Check size={14} aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )
                      }
                      onClick={() => void handleCopy(item)}
                    />
                  </Tooltip>
                  {live && (
                    <Tooltip content="在新标签页打开">
                      <Button asChild size="sm" variant="ghost" className="size-8 shrink-0 p-0">
                        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开分享链接">
                          <ExternalLink size={14} aria-hidden="true" />
                        </a>
                      </Button>
                    </Tooltip>
                  )}
                  {item.documentActive && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={rowBusy}
                      onClick={() => {
                        if (item.expired) setEditing(item);
                        else void handleQuickToggle(item);
                      }}
                    >
                      {item.expired ? '重新设置' : item.enabled ? '关闭' : '开启'}
                    </Button>
                  )}
                  <Tooltip content="有效期与重置链接">
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={rowBusy}
                      label="管理分享设置"
                      icon={<Settings2 size={14} aria-hidden="true" />}
                      onClick={() => setEditing(item)}
                    />
                  </Tooltip>
                  <Tooltip content="删除分享链接">
                    <IconButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-kb-danger hover:text-kb-danger"
                      disabled={rowBusy}
                      label="删除分享链接"
                      icon={<Trash2 size={14} aria-hidden="true" />}
                      onClick={() => void handleDelete(item)}
                    />
                  </Tooltip>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <DocumentShareDialog
          open
          onOpenChange={nextOpen => {
            if (!nextOpen) setEditing(null);
          }}
          documentId={editing.documentId}
          documentTitle={editing.documentTitle}
          disabledReason={editing.documentActive ? undefined : '原文档位于回收站，请先恢复文档后再开启分享。'}
          apiOverride={api}
          onShareChange={updated => {
            setItems(prev =>
              updated
                ? prev.map(row => (row.documentId === editing.documentId ? { ...row, ...updated } : row))
                : prev.filter(row => row.documentId !== editing.documentId),
            );
          }}
        />
      )}
    </div>
  );
}
