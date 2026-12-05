import { Button } from '@dontskb/ui/kit/button';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { type InfiniteData, keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Inbox, Shuffle, Sparkles, Star, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { InlineNotice } from '../../../ui/inline-notice';
import {
  type CaptureApi,
  type CaptureCard,
  type CaptureDetail,
  type CaptureFilters,
  type CapturePage,
  type CaptureView,
  captureCreatedEvent,
  useCaptureApi,
} from '../capture-api';
import { updateCaptureCaches } from '../capture-cache';
import type { CaptureCardActions } from './capture-card';
import { CaptureMasonryWall } from './capture-masonry-wall';

function emptyCopyFor(filters: CaptureFilters) {
  if (filters.q || filters.kind || filters.tag) {
    return {
      icon: Sparkles,
      title: '没有匹配的收藏',
      description: '尝试调整关键词、类型或标签筛选。',
    };
  }
  switch (filters.view) {
    case 'pinned':
      return {
        icon: Star,
        title: '还没有星标置顶',
        description: '悬停任意卡片点亮星标，随时快速置顶常用参考。',
      };
    case 'random':
      return {
        icon: Shuffle,
        title: '暂无可供漫步的收藏',
        description: '先随手收集几条想法或网页，再来随机回顾。',
      };
    case 'archived':
      return {
        icon: Archive,
        title: '归档列表是空的',
        description: '已经消化完的网页和灵感可以一键归档，留出专注视野。',
      };
    case 'trashed':
      return {
        icon: Trash2,
        title: '收集回收站是空的',
        description: '移入回收站的卡片会在这里暂存，可随时恢复或永久删除。',
      };
    default:
      return {
        icon: Inbox,
        title: '收集箱还是空的',
        description: '随时在上方输入想法、粘贴网页链接或拖入截图，Enter 即刻入库。',
      };
  }
}

export function CaptureInbox({
  api: override,
  filters,
  layout,
  activeId,
  randomNonce = 0,
  waitingForSearch = false,
  actions,
  onOpen,
  onFiltersChange,
  onItemsChange,
  onCollect,
}: {
  api?: CaptureApi | undefined;
  filters: CaptureFilters;
  layout: 'masonry' | 'list';
  activeId?: string | undefined;
  randomNonce?: number;
  waitingForSearch?: boolean;
  actions?: CaptureCardActions | undefined;
  onOpen: (capture: CaptureCard) => void;
  onFiltersChange: (next: CaptureFilters) => void;
  onItemsChange?: (items: CaptureCard[]) => void;
  onCollect?: () => void;
}) {
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const baseKey = useMemo(() => queryKeys.captures.list(filters), [filters]);
  const queryKey = useMemo(
    () => (filters.view === 'random' ? [...baseKey, randomNonce] : baseKey),
    [baseKey, filters.view, randomNonce],
  );

  const listQuery = useInfiniteQuery<
    CapturePage,
    Error,
    InfiniteData<CapturePage, string | undefined>,
    readonly unknown[],
    string | undefined
  >({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      api.list({ ...filters, ...(pageParam ? { cursor: pageParam } : {}), limit: 24 }, signal),
    initialPageParam: undefined,
    getNextPageParam: last => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const items = useMemo(() => listQuery.data?.pages.flatMap(page => page.items) ?? [], [listQuery.data]);
  const refreshing = waitingForSearch || listQuery.isPlaceholderData;

  useEffect(() => {
    onItemsChange?.(items);
  }, [items, onItemsChange]);

  // 本地新建卡片时即刻插入列表（未置顶卡片排在星标置顶之后），并同步失效其余受影响视图缓存。
  useEffect(() => {
    const onCreated = (event: Event) => {
      const created = (event as CustomEvent<CaptureCard | undefined>).detail;
      const view = filters.view ?? 'all';
      const acceptsAll = view === 'all' && !filters.kind && !filters.tag && !filters.q;
      const serializedCurrentKey = JSON.stringify(queryKey);
      if (created && acceptsAll) {
        client.setQueryData<InfiniteData<CapturePage, string | undefined>>(queryKey, old => {
          if (!old || old.pages.length === 0) return old;
          const first = old.pages[0]!;
          if (first.items.some(item => item.id === created.id)) return old;
          const insertIndex = created.pinned ? 0 : first.items.findIndex(item => !item.pinned);
          const nextItems = [...first.items];
          nextItems.splice(insertIndex === -1 ? nextItems.length : insertIndex, 0, created);
          return {
            ...old,
            pages: [{ ...first, items: nextItems }, ...old.pages.slice(1)],
          };
        });
      }
      void client.invalidateQueries({ queryKey: queryKeys.captures.recentRoot });
      void client.invalidateQueries({
        queryKey: queryKeys.captures.listRoot,
        predicate: query => {
          const filter = query.queryKey[2] as { view?: CaptureView } | undefined;
          const queryView = filter?.view ?? 'all';
          if (queryView === 'random' || queryView === 'trashed') return false;
          if (created && acceptsAll && JSON.stringify(query.queryKey) === serializedCurrentKey) return false;
          return true;
        },
      });
    };
    window.addEventListener(captureCreatedEvent, onCreated);
    return () => window.removeEventListener(captureCreatedEvent, onCreated);
  }, [client, filters.kind, filters.q, filters.tag, filters.view, queryKey]);

  // 有卡片仍在后台抓快照或做 AI 理解时，按单卡轻量轮询刷新状态，避免打乱当前列表顺序。
  const pollCountRef = useRef(0);
  const pendingIds = useMemo(
    () =>
      listQuery.isPlaceholderData
        ? []
        : items
            .filter(item => item.snapshot?.status === 'pending' || item.enrichment?.status === 'pending')
            .slice(0, 5)
            .map(item => item.id),
    [items, listQuery.isPlaceholderData],
  );
  const pendingKey = pendingIds.join(',');
  const pendingIdsRef = useRef(pendingIds);
  pendingIdsRef.current = pendingIds;

  useEffect(() => {
    pollCountRef.current = 0;
  }, [pendingKey]);

  useEffect(() => {
    if (!pendingKey) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (pollCountRef.current >= 16) {
        window.clearInterval(timer);
        return;
      }
      pollCountRef.current += 1;
      for (const id of pendingIdsRef.current) {
        void api
          .get(id, controller.signal)
          .then(fresh => {
            if (controller.signal.aborted) return;
            const cached = client.getQueryData<CaptureDetail>(queryKeys.captures.detail(id));
            if (cached && fresh.revision < cached.revision) return;
            updateCaptureCaches(client, fresh);
          })
          .catch(() => undefined);
      }
    }, 2500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [api, client, pendingKey]);

  if (items.length === 0 && (waitingForSearch || listQuery.isPending)) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="正在加载收集内容">
        <Skeleton className="h-44 rounded-kb-panel" />
        <Skeleton className="h-32 rounded-kb-panel" />
        <Skeleton className="h-52 rounded-kb-panel" />
      </div>
    );
  }

  if (listQuery.isError && !listQuery.isFetchNextPageError) {
    return (
      <InlineNotice
        tone="error"
        action={
          <Button size="sm" variant="secondary" onClick={() => void listQuery.refetch()}>
            重试
          </Button>
        }
      >
        收集列表加载失败：{listQuery.error?.message || '请稍后重试。'}
      </InlineNotice>
    );
  }

  if (items.length === 0) {
    const empty = emptyCopyFor(filters);
    const Icon = empty.icon;
    const hasSubFilter = Boolean(filters.q || filters.kind || filters.tag);
    return (
      <div className="kb-glass-panel mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-kb-panel px-7 py-14 text-center text-kb-ink">
        <Icon size={24} className="text-kb-ink-2" aria-hidden />
        <h3 className="m-0 font-kb-ui text-[17px] font-semibold text-kb-ink">{empty.title}</h3>
        <p className="m-0 text-[13.5px] leading-relaxed text-kb-ink-2">{empty.description}</p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {hasSubFilter && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onFiltersChange({ ...(filters.view ? { view: filters.view } : { view: 'all' }) })}
            >
              清空筛选
            </Button>
          )}
          {!hasSubFilter && filters.view !== 'trashed' && filters.view !== 'random' && onCollect && (
            <Button size="sm" variant="primary" onClick={onCollect}>
              新建收集
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col gap-5 transition-opacity duration-150 ${refreshing ? 'opacity-75' : ''}`}
      aria-busy={refreshing || undefined}
    >
      {refreshing && <span role="status" aria-label="正在加载收集内容" className="sr-only" />}
      <CaptureMasonryWall items={items} layout={layout} activeId={activeId} actions={actions} onOpen={onOpen} />

      {listQuery.hasNextPage && filters.view !== 'random' && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          {listQuery.isFetchNextPageError && (
            <span role="alert" className="text-xs text-kb-danger">
              加载更多收藏失败：{listQuery.error?.message || '请稍后重试。'}
            </span>
          )}
          <Button
            aria-label={listQuery.isFetchingNextPage ? '加载中…' : undefined}
            variant="secondary"
            size="sm"
            busy={listQuery.isFetchingNextPage}
            onClick={() => void listQuery.fetchNextPage()}
          >
            {listQuery.isFetchNextPageError ? '重试加载更多' : '加载更多'}
          </Button>
        </div>
      )}
    </div>
  );
}
