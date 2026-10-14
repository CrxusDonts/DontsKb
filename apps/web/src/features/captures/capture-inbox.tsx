import { FunnelSimpleIcon, MagnifyingGlassIcon, PlusIcon, TrayIcon, XIcon } from '@phosphor-icons/react';
import { type InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { type MouseEvent, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { LoadingPlaceholder } from '../../ui/loading-placeholder';
import { Select } from '../../ui/select';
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
import './capture-workbench.css';
import { CaptureComposerHost, CaptureMobileCollectButton } from './capture-compose-surface';
import { CaptureUndoNotice } from './capture-undo';
import { useCaptureListMotion } from './use-capture-list-motion';

export interface CaptureInboxProps {
  workbench?:
    | {
        disabled: boolean;
        checked: readonly string[];
        activeId: string | null;
        toggle: (id: string) => void;
        inspect: (capture: Capture) => void;
        onItems: (items: Capture[]) => void;
      }
    | undefined;
  api?: CaptureApi | undefined;
  filters: CaptureFilters;
  onFiltersChange: (filters: CaptureFilters) => void;
  onCollect: () => void;
  restorePosition?: boolean;
}
export function CaptureInbox({
  api: override,
  workbench,
  filters,
  onFiltersChange,
  onCollect,
  restorePosition = true,
}: CaptureInboxProps) {
  const nativeMobile = getPlatform().kind === 'mobile';
  const collect = (event: MouseEvent<HTMLButtonElement>) => {
    // Safari does not focus buttons on pointer clicks; preserve the actual opener.
    event.currentTarget.focus({ preventScroll: true });
    if (!workbench) window.dispatchEvent(new Event('dontskb:capture-compose'));
    onCollect();
  };
  const api = useCaptureApi(override);
  const client = useQueryClient();
  const onlyUnorganized = workbench
    ? !filters.trashed && (filters.organizationState ?? 'pending') === 'pending'
    : (filters.unorganized ?? false);
  const toggleOrganization = () => onFiltersChange({ ...filters, unorganized: !onlyUnorganized });
  const key = captureKeys.list(filters);
  const filterKey = JSON.stringify(key);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [membershipChangeKey, setMembershipChangeKey] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterControl = useRef<HTMLDivElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!filtersOpen) return;
    const dismiss = (event: PointerEvent) => {
      // Select options live in a portal; choosing one is still part of this filter surface.
      if (event.target instanceof Element && event.target.closest('.brand-select-content')) return;
      if (event.target instanceof Node && !filterControl.current?.contains(event.target)) setFiltersOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        const focusWasInside = filterControl.current?.contains(document.activeElement);
        setFiltersOpen(false);
        if (focusWasInside) filterTrigger.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [filtersOpen]);
  const hasContentFilters = Boolean(filters.query?.trim() || filters.kind || filters.source);
  const clearContentFilters = () => {
    const { query: _query, kind: _kind, source: _source, ...rest } = filters;
    onFiltersChange(rest);
  };
  const hasFilters = Boolean(
    (filters.organizationState && filters.organizationState !== 'pending') ||
      filters.query?.trim() ||
      filters.kind ||
      filters.source ||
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
    const position = client.getQueryData<{ scrollTop: number; activeCaptureId: string }>([
      'captures',
      'position',
      filterKey,
    ]);
    if (!position) return;
    const frame = requestAnimationFrame(() => {
      restored.current = filterKey;
      window.scrollTo({ top: position.scrollTop, behavior: 'instant' });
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
  const items = [
    ...new Map((listing.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.id, item])).values(),
  ];
  const visibleItems = items;
  const itemVersionKey = items
    .map(
      item =>
        `${item.id}:${item.revision}:${item.organizationState}:${item.enrichment?.status}:${item.enrichment?.title}`,
    )
    .join('|');
  useEffect(() => {
    workbench?.onItems(items);
  }, [itemVersionKey, workbench?.onItems]);
  const listRoot = useRef<HTMLDivElement>(null);
  useCaptureListMotion(listRoot, items.map(item => item.id).join('|'));
  const clearFilter = (key: keyof CaptureFilters) => {
    const next = { ...filters };
    delete next[key];
    onFiltersChange(next);
  };
  return (
    <section
      className="capture-inbox min-w-0"
      data-native-mobile={nativeMobile}
      data-workbench={Boolean(workbench)}
      aria-label="收集箱列表"
    >
      {nativeMobile && !workbench ? (
        <h2 className="capture-workbench-title mb-4">{filters.trashed ? '收集回收站' : '收集箱'}</h2>
      ) : null}
      {nativeMobile && !filters.trashed && !workbench ? <CaptureMobileCollectButton onCollect={onCollect} /> : null}
      {restorePosition ? <CaptureUndoNotice /> : null}
      {!workbench ? <CaptureComposerHost /> : null}
      <div
        className="capture-list-heading"
        data-workbench={Boolean(workbench)}
        data-has-notice={noticeKey === filterKey}
      >
        {filters.trashed ? <p className="m-0 flex-1 text-sm font-medium text-muted">收集回收站</p> : null}
        <div className="capture-inbox-toolbar" hidden={Boolean(workbench)}>
          <label className="capture-search">
            <span className="sr-only">搜索收集</span>
            <MagnifyingGlassIcon
              size={18}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <Input
              className="min-h-11 pl-10 text-base sm:text-sm"
              type="search"
              value={filters.query ?? ''}
              onChange={event => onFiltersChange({ ...filters, query: event.target.value })}
              placeholder="搜索链接、文字、想法"
            />
          </label>
          {!workbench ? (
            <>
              <Button
                className="min-h-11 leading-normal"
                type="button"
                aria-pressed={onlyUnorganized}
                onClick={toggleOrganization}
              >
                只看未整理
              </Button>
              <div className="capture-filter-control relative" ref={filterControl}>
                <Button
                  className="min-h-11 leading-normal"
                  ref={filterTrigger}
                  type="button"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen(value => !value)}
                >
                  <FunnelSimpleIcon size={18} aria-hidden="true" />
                  筛选{hasFilters ? '（已启用）' : ''}
                </Button>
                {filtersOpen ? (
                  <div
                    className="capture-filter-popover absolute box-border right-0 top-[calc(100%+8px)] z-30 grid w-[min(280px,calc(100vw-32px))] gap-4 rounded-xl border border-solid border-subtle bg-raised p-4 shadow-[var(--shadow-float)]"
                    role="group"
                    aria-label="收集筛选"
                  >
                    <label className="grid gap-2 text-sm text-muted">
                      <span>内容类型</span>
                      <Select
                        aria-label="内容类型"
                        value={filters.kind ?? ''}
                        onValueChange={value => {
                          const next = { ...filters };
                          if (value) next.kind = value as Capture['kind'];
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
                      </Select>
                    </label>
                    <label className="grid gap-2 text-sm text-muted">
                      <span>来源入口</span>
                      <Select
                        aria-label="来源入口"
                        value={filters.source ?? ''}
                        onValueChange={value => {
                          const next = { ...filters };
                          if (value) next.source = value as Capture['source'];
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
                      </Select>
                    </label>
                    <Button
                      className="min-h-11 leading-normal"
                      type="button"
                      aria-pressed={Boolean(filters.trashed)}
                      onClick={() => onFiltersChange({ ...filters, trashed: !filters.trashed })}
                    >
                      {filters.trashed ? '查看正常收集' : '查看收集回收站'}
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
        <div
          className={`capture-new-content flex min-h-11 w-32 shrink-0 items-center justify-end max-[599px]:order-3 max-[599px]:w-full max-[599px]:justify-start ${noticeKey === filterKey ? '' : 'max-[599px]:min-h-0 max-[599px]:h-0 max-[599px]:overflow-hidden'}`}
          role="status"
          aria-label="收集更新"
        >
          {noticeKey === filterKey ? (
            <Button
              className="box-border min-h-11 whitespace-nowrap leading-normal"
              type="button"
              onClick={() => void refresh()}
              disabled={listing.isFetching}
              aria-label={membershipChangeKey === filterKey ? '内容有更新，点击刷新' : '有新内容，点击刷新'}
            >
              {membershipChangeKey === filterKey ? '内容有更新' : '有新内容'}
            </Button>
          ) : null}
        </div>
        <Button
          hidden={Boolean(workbench) || nativeMobile}
          className="min-h-11 leading-normal"
          type="button"
          variant="primary"
          onClick={collect}
        >
          <PlusIcon size={18} aria-hidden="true" />
          新建收集
        </Button>
      </div>
      {hasFilters && !workbench ? (
        <div
          className="capture-filter-chips mb-5 flex flex-wrap gap-2 [&>button]:min-h-9 pointer-coarse:[&>button]:min-h-11 [&>button]:max-w-full [&>button]:bg-accent-soft [&>button]:text-accent"
          aria-label="当前筛选"
        >
          {filters.query?.trim() ? (
            <Button className="min-h-11 leading-normal" type="button" onClick={() => clearFilter('query')}>
              关键词：{filters.query.trim()}
              <XIcon size={14} aria-hidden="true" />
            </Button>
          ) : null}
          {filters.kind ? (
            <Button className="min-h-11 leading-normal" type="button" onClick={() => clearFilter('kind')}>
              类型：{captureKindLabels[filters.kind]}
              <XIcon size={14} aria-hidden="true" />
            </Button>
          ) : null}
          {filters.source ? (
            <Button className="min-h-11 leading-normal" type="button" onClick={() => clearFilter('source')}>
              来源：{captureSourceLabels[filters.source]}
              <XIcon size={14} aria-hidden="true" />
            </Button>
          ) : null}
          {filters.trashed ? (
            <Button className="min-h-11 leading-normal" type="button" onClick={() => clearFilter('trashed')}>
              收集回收站
              <XIcon size={14} aria-hidden="true" />
            </Button>
          ) : null}
          <Button className="min-h-11 leading-normal" type="button" onClick={() => onFiltersChange({})}>
            <XIcon size={14} aria-hidden="true" />
            清除筛选
          </Button>
        </div>
      ) : null}
      {listing.error ? (
        <div
          className="capture-list-error my-4 rounded-xl border border-solid border-danger/30 bg-panel p-4 text-sm text-danger"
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
      {listing.isPending ? <LoadingPlaceholder label="正在加载收集箱" list compact /> : null}
      {visibleItems.length > 0 ? (
        <div ref={listRoot} className="capture-grid" aria-busy={listing.isFetching}>
          <>
            {visibleItems.map(capture => (
              <div
                key={capture.id}
                className="capture-workbench-row"
                data-active={workbench?.activeId === capture.id}
                data-selected={workbench?.checked.includes(capture.id)}
              >
                {workbench ? (
                  <div className="capture-card-selector">
                    <Checkbox
                      aria-label={`选择卡片：${capture.displayTitle}`}
                      checked={workbench.checked.includes(capture.id)}
                      disabled={
                        workbench.disabled ||
                        (workbench.checked.length >= 50 && !workbench.checked.includes(capture.id))
                      }
                      onChange={() => workbench.toggle(capture.id)}
                    />
                    <span className="sr-only">选择</span>
                  </div>
                ) : null}
                <CaptureCard
                  key={capture.id}
                  capture={capture}
                  onInspect={workbench?.inspect}
                  filters={filters}
                  onOpen={() => {
                    client.setQueryDefaults(['captures', 'position'], { gcTime: Infinity });
                    client.setQueryData(['captures', 'position', filterKey], {
                      scrollTop: window.scrollY,
                      activeCaptureId: capture.id,
                    });
                  }}
                />
              </div>
            ))}
          </>
        </div>
      ) : listing.isSuccess ? (
        <div className="capture-empty flex flex-col items-center gap-4 rounded-xl px-4 py-14 text-center">
          <TrayIcon size={32} aria-hidden="true" className="text-muted" />
          <p className="m-0 text-base font-medium text-foreground">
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
                      : toggleOrganization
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
}
