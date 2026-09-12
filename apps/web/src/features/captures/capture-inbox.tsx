import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  type Capture,
  type CaptureApi,
  type CaptureFilters,
  type CapturePage,
  captureCreatedEvent,
  captureKeys,
  useCaptureApi,
} from './capture-api';
import { CaptureCard, captureKindLabels, captureSourceLabels } from './capture-card';
import { CaptureComposer } from './capture-composer';
import './capture-inbox.css';

export interface CaptureInboxProps {
  api?: CaptureApi | undefined;
  filters: CaptureFilters;
  onFiltersChange: (filters: CaptureFilters) => void;
  onCollect: () => void;
}
export function CaptureInbox({ api: override, filters, onFiltersChange, onCollect }: CaptureInboxProps) {
  const [composing, setComposing] = useState(false);
  useEffect(() => {
    const open = () => setComposing(true);
    window.addEventListener('dontskb:capture-compose', open);
    return () => window.removeEventListener('dontskb:capture-compose', open);
  }, []);
  const collect = () => {
    setComposing(true);
    onCollect();
  };
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const key = captureKeys.list(filters);
  const filterKey = JSON.stringify(key);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const hasFilters = Boolean(filters.query?.trim() || filters.kind || filters.source || filters.trashed);
  const listing = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.list(
        {
          ...filters,
          ...(filters.query === undefined ? {} : { query: filters.query.trim() }),
          ...(pageParam === undefined ? {} : { cursor: pageParam }),
          limit: 20,
        },
        signal,
      ),
    getNextPageParam: page => page.nextCursor ?? undefined,
    // Revalidation must never insert external arrivals into a reading session.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    staleTime: Infinity,
  });
  const snapshot = useRef(listing.data);
  snapshot.current = listing.data;
  useEffect(() => {
    const receive = (event: Event) => {
      const created = (event as CustomEvent<Capture | undefined>).detail;
      if (created && !hasFilters && window.scrollY <= 0 && snapshot.current) {
        // Fence pending pages before insertion so an older response cannot erase it.
        void client.cancelQueries({ queryKey: key, exact: true });
        client.setQueryData<InfiniteData<CapturePage, string | undefined>>(key, current => {
          if (!current) return current;
          const pages = current.pages.map(page => ({
            ...page,
            items: page.items.filter(item => item.id !== created.id),
          }));
          return {
            ...current,
            pages: pages.map((page, index) => (index === 0 ? { ...page, items: [created, ...page.items] } : page)),
          };
        });
      } else setNoticeKey(filterKey);
    };
    window.addEventListener(captureCreatedEvent, receive);
    return () => window.removeEventListener(captureCreatedEvent, receive);
  }, [client, filterKey, hasFilters]);

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const probe = async () => {
      if (busy || document.visibilityState === 'hidden' || !snapshot.current) return;
      busy = true;
      try {
        const latest = await api.list({ ...filters, limit: 20 }, controller.signal);
        if (controller.signal.aborted) return;
        const current = snapshot.current;
        if (!current) return;
        const known = new Set(current.pages.flatMap(page => page.items.map(item => item.id)));
        if (latest.items.some(item => !known.has(item.id))) setNoticeKey(filterKey);
        // Preview enrichment is allowed in place; item order and membership stay fixed.
        const updates = new Map(latest.items.map(item => [item.id, item]));
        client.setQueryData<InfiniteData<CapturePage, string | undefined>>(
          key,
          data =>
            data && {
              ...data,
              pages: data.pages.map(page => ({
                ...page,
                items: page.items.map(item => {
                  const update = updates.get(item.id);
                  return update && update.revision >= item.revision ? update : item;
                }),
              })),
            },
        );
      } catch {
        /* A background probe never replaces the usable list with an error. */
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(() => void probe(), 30_000);
    window.addEventListener('focus', probe);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', probe);
    };
  }, [api, client, filterKey]);

  const refresh = async () => {
    await client.cancelQueries({ queryKey: key, exact: true });
    client.setQueryData<InfiniteData<CapturePage, string | undefined>>(
      key,
      data => data && { pages: data.pages.slice(0, 1), pageParams: [undefined] },
    );
    const result = await listing.refetch();
    if (result.isSuccess) setNoticeKey(null);
  };
  const items = [
    ...new Map((listing.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.id, item])).values(),
  ];
  return (
    <section className="capture-inbox" aria-label="收集箱列表">
      <CaptureComposer open={composing} onClose={() => setComposing(false)} />
      <div className="capture-inbox-toolbar">
        <label className="capture-search">
          <span className="sr-only">搜索收集</span>
          <input
            type="search"
            value={filters.query ?? ''}
            onChange={event => onFiltersChange({ ...filters, query: event.target.value })}
            placeholder="搜索链接、文字、想法"
          />
        </label>
        <label>
          <span className="sr-only">内容类型</span>
          <select
            aria-label="内容类型"
            value={filters.kind ?? ''}
            onChange={event => {
              const next = { ...filters };
              if (event.target.value) next.kind = event.target.value as Capture['kind'];
              else delete next.kind;
              onFiltersChange(next);
            }}
          >
            <option value="">全部类型</option>
            {Object.entries(captureKindLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">来源入口</span>
          <select
            aria-label="来源入口"
            value={filters.source ?? ''}
            onChange={event => {
              const next = { ...filters };
              if (event.target.value) next.source = event.target.value as Capture['source'];
              else delete next.source;
              onFiltersChange(next);
            }}
          >
            <option value="">全部来源</option>
            {Object.entries(captureSourceLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="capture-primary" onClick={collect}>
          收集
        </button>
      </div>
      <div className="capture-list-heading">
        <span>最近收集</span>
        <div className="capture-new-content" role="status" aria-label="收集更新">
          {noticeKey === filterKey ? (
            <button type="button" onClick={() => void refresh()} disabled={listing.isFetching}>
              有新内容，点击刷新
            </button>
          ) : null}
        </div>
      </div>
      {listing.isPending ? (
        <div role="status" className="capture-list-loading">
          正在加载收集箱…
        </div>
      ) : null}
      {listing.error ? (
        <div className="capture-list-error" role="alert">
          <p>{listing.error.message}</p>
          {!listing.isFetchNextPageError ? (
            <button type="button" onClick={() => void listing.refetch()}>
              重试
            </button>
          ) : null}
        </div>
      ) : null}
      {items.length > 0 ? (
        <div className="capture-grid" aria-busy={listing.isFetching}>
          <>
            {items.map(capture => (
              <CaptureCard key={capture.id} capture={capture} />
            ))}
          </>
        </div>
      ) : listing.isSuccess ? (
        <div className="capture-empty">
          <p>{hasFilters ? '没有找到匹配的卡片' : '把值得留下的内容放在这里'}</p>
          <span>{hasFilters ? '试试其他关键词，或放宽筛选条件。' : '链接、摘录，或一个还没想完整的念头。'}</span>
          <button type="button" onClick={hasFilters ? () => onFiltersChange({}) : collect}>
            {hasFilters ? '清除筛选' : '收集一张卡片'}
          </button>
        </div>
      ) : null}
      {listing.hasNextPage ? (
        <div className="capture-pagination">
          <button type="button" disabled={listing.isFetching} onClick={() => void listing.fetchNextPage()}>
            {listing.isFetchingNextPage ? '正在加载…' : listing.isFetchNextPageError ? '重试加载更多' : '加载更多'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
