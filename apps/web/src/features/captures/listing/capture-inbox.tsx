import { Button } from '@dontskb/ui/kit/button';
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox as TrayIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaptureCardsSkeleton } from '../../../app/route-shell-skeleton';
import { getPlatform } from '../../../platform/runtime';
import {
  type Capture,
  type CaptureApi,
  type CaptureFilters,
  type CapturePage,
  captureCreatedEvent,
  captureKeys,
  useCaptureApi,
} from '../capture-api';
import { CaptureCard, type CaptureQuickActions } from './capture-card';
import '../../../styles/base.css';
import { CaptureUndoNotice } from '../workflow/capture-undo';
import { useCaptureListMotion } from './use-capture-list-motion';

function timeGroupLabel(iso: string, now: Date): string {
  const created = new Date(iso);
  if (Number.isNaN(created.getTime())) return '更早';
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ts = created.getTime();
  if (ts >= startOfToday) return '今天';
  const startOfYesterday = startOfToday - 86_400_000;
  if (ts >= startOfYesterday) return '昨天';
  const dayOfWeek = (now.getDay() + 6) % 7; // Monday = 0
  const startOfWeek = startOfToday - dayOfWeek * 86_400_000;
  if (ts >= startOfWeek) return '本周';
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (ts >= startOfMonth) return '本月';
  return '更早';
}

export interface CaptureInboxProps {
  workbench?:
    | {
        disabled: boolean;
        checked: readonly string[];
        activeId: string | null;
        toggle: (id: string) => void;
        inspect: (capture: Capture) => void;
        onItems: (items: Capture[]) => void;
        onTagClick?: ((tag: string) => void) | undefined;
        quickActions?: CaptureQuickActions | undefined;
      }
    | undefined;
  api?: CaptureApi | undefined;
  filters: CaptureFilters;
  onFiltersChange: (filters: CaptureFilters) => void;
  onCollect: () => void;
  restorePosition?: boolean;
}
export const CaptureInbox = memo(function CaptureInbox({
  api: override,
  workbench,
  filters,
  onFiltersChange,
  onCollect,
  restorePosition = true,
}: CaptureInboxProps) {
  const nativeMobile = getPlatform().kind === 'mobile';
  const collect = () => {
    window.dispatchEvent(new Event('dontskb:capture-compose'));
    onCollect();
  };
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const onlyUnorganized = workbench
    ? !filters.trashed && (filters.organizationState ?? 'pending') === 'pending'
    : (filters.unorganized ?? false);
  const key = captureKeys.list(filters);
  const filterKey = JSON.stringify(key);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [membershipChangeKey, setMembershipChangeKey] = useState<string | null>(null);
  const hasContentFilters = Boolean(filters.query?.trim() || filters.kind || filters.source || filters.tag);
  const clearContentFilters = () => {
    const { query: _query, kind: _kind, source: _source, tag: _tag, ...rest } = filters;
    onFiltersChange(rest);
  };
  const hasFilters = Boolean(
    (filters.organizationState && filters.organizationState !== 'pending') ||
      filters.query?.trim() ||
      filters.kind ||
      filters.source ||
      filters.tag ||
      filters.trashed ||
      filters.unorganized,
  );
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
    refetchOnMount: query => query.state.isInvalidated,
    staleTime: Infinity,
  });
  const restored = useRef<string | null>(null);
  useEffect(() => {
    if (!restorePosition || !listing.data || restored.current === filterKey) return;
    const position = client.getQueryData<{ scrollTop: number; mainScrollTop?: number; activeCaptureId: string }>([
      'captures',
      'position',
      filterKey,
    ]);
    if (!position) return;
    const frame = requestAnimationFrame(() => {
      restored.current = filterKey;
      window.scrollTo({ top: position.scrollTop, behavior: 'instant' });
      const main = listRoot.current?.closest('main');
      if (main && position.mainScrollTop !== undefined) main.scrollTop = position.mainScrollTop;
      const card = document.querySelector<HTMLElement>(
        `[data-capture-id="${CSS.escape(position.activeCaptureId)}"] .capture-card-detail`,
      );
      (card ?? document.querySelector<HTMLElement>('.capture-search input'))?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [client, filterKey, restorePosition, Boolean(listing.data)]);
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
    let lastProbe = Date.now();
    let enrichmentOffset = 0;
    const scheduledProbe = () => {
      const active = snapshot.current?.pages.some(page =>
        page.items.some(
          item =>
            !item.trashedAt &&
            item.enrichment &&
            ['pending', 'extracting', 'summarizing'].includes(item.enrichment.status),
        ),
      );
      if (Date.now() - lastProbe >= (active ? 3000 : 30_000)) void probe();
    };
    const probe = async () => {
      if (busy || document.visibilityState === 'hidden' || !snapshot.current) return;
      busy = true;
      lastProbe = Date.now();
      try {
        const latest = await api.list({ ...filters, limit: 20 }, controller.signal);
        if (controller.signal.aborted) return;
        const current = snapshot.current;
        if (!current) return;
        const known = new Set(current.pages.flatMap(page => page.items.map(item => item.id)));
        const firstIds = current.pages[0]?.items.slice(0, 20).map(item => item.id) ?? [];
        const latestIds = new Set(latest.items.map(item => item.id));
        const missing = firstIds.some(id => !latestIds.has(id));
        const added = latest.items.filter(item => !known.has(item.id));
        const surviving = latest.items.filter(item => firstIds.includes(item.id)).map(item => item.id);
        // A full newer page may push only the old suffix out of its 20 slots.
        // Empty/short pages and gaps within the old prefix instead signal removal
        // or lost filter membership. Never remove/reorder cached pages on a probe.
        const pushedSuffix =
          latest.items.length === 20 &&
          added.length > 0 &&
          surviving.every((id, index) => id === firstIds[index]) &&
          surviving.length + added.length === 20;
        if (missing && !pushedSuffix) {
          setNoticeKey(filterKey);
          setMembershipChangeKey(filterKey);
        } else if (added.length) setNoticeKey(filterKey);
        // Preview enrichment is allowed in place; item order and membership stay fixed.
        const updates = new Map(latest.items.map(item => [item.id, item]));
        const pending = current.pages
          .flatMap(page => page.items)
          .filter(
            item =>
              !updates.has(item.id) &&
              !item.trashedAt &&
              item.enrichment &&
              ['pending', 'extracting', 'summarizing'].includes(item.enrichment.status),
          );
        // Later loaded pages are outside the first-page probe. Bound reads to five cards per tick.
        if (api.get && pending.length) {
          const selected = Array.from(
            { length: Math.min(5, pending.length) },
            (_, index) => pending[(enrichmentOffset + index) % pending.length]!,
          );
          enrichmentOffset = (enrichmentOffset + selected.length) % pending.length;
          const results = await Promise.allSettled(selected.map(item => api.get!(item.id, controller.signal)));
          if (controller.signal.aborted) return;
          for (const result of results)
            if (result.status === 'fulfilled' && !result.value.trashedAt) updates.set(result.value.id, result.value);
        }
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
    const timer = window.setInterval(scheduledProbe, 3000);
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
    if (result.isSuccess) {
      setNoticeKey(null);
      setMembershipChangeKey(null);
    }
  };
  const items = useMemo(
    () => [...new Map((listing.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.id, item])).values()],
    [listing.data],
  );
  const visibleItems = items;
  const itemVersionKey = useMemo(
    () =>
      items
        .map(
          item =>
            `${item.id}:${item.revision}:${item.organizationState}:${item.enrichment?.status}:${item.enrichment?.title}:${(item.tags ?? []).join(',')}`,
        )
        .join('|'),
    [items],
  );
  const onWorkbenchItems = workbench?.onItems;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => {
    onWorkbenchItems?.(itemsRef.current);
  }, [itemVersionKey, onWorkbenchItems]);
  const listRoot = useRef<HTMLDivElement>(null);
  const listOrderKey = useMemo(() => items.map(item => item.id).join('|'), [items]);
  useCaptureListMotion(listRoot, listOrderKey);
  const groupedItems = useMemo(() => {
    const now = new Date();
    let lastGroup: string | null = null;
    return visibleItems.map(capture => {
      const group = timeGroupLabel(capture.createdAt, now);
      const showHeader = group !== lastGroup;
      lastGroup = group;
      return { capture, group, showHeader };
    });
  }, [visibleItems]);
  const checkedSet = useMemo(() => new Set(workbench?.checked ?? []), [workbench?.checked]);
  const handleCardOpen = useCallback(
    (captureId: string) => {
      client.setQueryDefaults(['captures', 'position'], { gcTime: Infinity });
      client.setQueryData(['captures', 'position', filterKey], {
        scrollTop: window.scrollY,
        activeCaptureId: captureId,
      });
    },
    [client, filterKey],
  );
  return (
    <section
      className="capture-inbox min-w-0 px-[18px] py-2"
      data-native-mobile={nativeMobile}
      data-workbench={Boolean(workbench)}
      aria-label="收集箱列表"
    >
      {restorePosition ? <CaptureUndoNotice /> : null}
      <div className="flex justify-center" role="status" aria-label="收集更新">
        {noticeKey === filterKey ? (
          <Button
            variant="secondary"
            size="sm"
            className="mb-2"
            onClick={() => void refresh()}
            disabled={listing.isFetching}
            aria-label={membershipChangeKey === filterKey ? '内容有更新，点击刷新' : '有新内容，点击刷新'}
          >
            {membershipChangeKey === filterKey ? '内容有更新' : '有新内容'}
          </Button>
        ) : null}
      </div>
      {listing.error ? (
        <div
          className="capture-list-error my-4 rounded-xl border border-solid border-kb-danger/30 bg-kb-surface p-4 text-sm text-kb-danger"
          role="alert"
        >
          <p>{listing.error.message}</p>
          {!listing.isFetchNextPageError ? (
            <Button className="min-h-11 leading-normal" type="button" onClick={() => void listing.refetch()}>
              重试
            </Button>
          ) : null}
        </div>
      ) : null}
      {listing.isPending ? (
        <div role="status" aria-label="正在加载收集箱" aria-busy="true" className="py-1">
          <span className="sr-only">正在加载收集箱</span>
          <CaptureCardsSkeleton count={4} />
        </div>
      ) : null}
      {visibleItems.length > 0 ? (
        <div ref={listRoot} className="flex flex-col gap-2" aria-busy={listing.isFetching}>
          {groupedItems.map(({ capture, group, showHeader }) => (
            <div key={capture.id} className="contents">
              {showHeader && (
                <div
                  className="mt-2 px-1 text-[11.5px] font-medium text-kb-fg-faint first:mt-0"
                  role="heading"
                  aria-level={3}
                >
                  {group}
                </div>
              )}
              <CaptureCard
                capture={capture}
                current={workbench?.activeId === capture.id}
                onTagClick={workbench?.onTagClick}
                quickActions={workbench?.quickActions}
                selection={
                  workbench
                    ? {
                        checked: checkedSet.has(capture.id),
                        anyChecked: checkedSet.size > 0,
                        disabled: workbench.disabled || (checkedSet.size >= 50 && !checkedSet.has(capture.id)),
                        limitReached: checkedSet.size >= 50 && !checkedSet.has(capture.id),
                        onToggle: workbench.toggle,
                      }
                    : undefined
                }
                onInspect={workbench?.inspect}
                filters={filters}
                onOpen={handleCardOpen}
              />
            </div>
          ))}
        </div>
      ) : listing.isSuccess ? (
        <div className="capture-empty flex flex-col items-center gap-4 rounded-xl px-4 py-14 text-center">
          <TrayIcon size={32} aria-hidden="true" className="text-kb-fg-muted" />
          <p className="m-0 text-base font-medium text-kb-fg">
            {hasContentFilters
              ? '没有找到匹配的卡片'
              : filters.trashed
                ? '收集回收站为空'
                : onlyUnorganized
                  ? '没有未整理的卡片'
                  : workbench && filters.organizationState === 'organized'
                    ? '还没有已整理的卡片'
                    : workbench && filters.organizationState === 'archived'
                      ? '还没有已归档的卡片'
                      : '把值得留下的内容放在这里'}
          </p>
          {hasContentFilters || onlyUnorganized || (!workbench && hasFilters) ? (
            <Button
              className="min-h-11 leading-normal"
              type="button"
              onClick={
                hasContentFilters
                  ? clearContentFilters
                  : onlyUnorganized
                    ? workbench
                      ? () => onFiltersChange({ ...filters, organizationState: 'organized' })
                      : () => {
                          const { unorganized: _unorganized, ...rest } = filters;
                          onFiltersChange(rest);
                        }
                    : () => onFiltersChange({})
              }
            >
              {hasContentFilters
                ? '清除筛选'
                : onlyUnorganized
                  ? workbench
                    ? '查看已整理'
                    : '查看全部卡片'
                  : '清除筛选'}
            </Button>
          ) : workbench && !filters.trashed && filters.organizationState && filters.organizationState !== 'pending' ? (
            <Button
              className="min-h-11 leading-normal"
              type="button"
              onClick={() => onFiltersChange({ ...filters, organizationState: 'pending' })}
            >
              查看未整理
            </Button>
          ) : (
            <Button className="min-h-11 leading-normal" type="button" onClick={collect}>
              收集一张卡片
            </Button>
          )}
        </div>
      ) : null}
      {listing.hasNextPage ? (
        <div className="capture-pagination mt-6 flex justify-center">
          <Button
            className="min-h-11 leading-normal"
            type="button"
            disabled={listing.isFetching}
            onClick={() => void listing.fetchNextPage()}
          >
            {listing.isFetchingNextPage ? '正在加载…' : listing.isFetchNextPageError ? '重试加载更多' : '加载更多'}
          </Button>
        </div>
      ) : null}
    </section>
  );
});
