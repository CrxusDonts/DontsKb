import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Search, Inbox as TrayIcon } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { isImeComposing } from '../../ui/ime';
import { ToastNotice } from '../../ui/toast-notice';
import { ContextAgentSidebar } from '../personal-agent/agent-panel';
import { CollectionPanelSlotContext } from '../shell/collection-panel-slot';
import { type Capture, type CaptureApi, type CaptureFilters, captureKeys, useCaptureDetailApi } from './capture-api';
import { CaptureComposerHost } from './composing/capture-compose-surface';
import { CaptureContextSurface } from './detail/capture-context-surface';
import { CaptureDetail } from './detail/capture-detail';
import { CaptureDetailPanel, CaptureDetailSurface } from './detail/capture-detail-panel';
import {
  CaptureFilterNavigationContext,
  captureFiltersFromState,
  captureKindNames,
  captureSourceNames,
  captureStateNames as captureStateLabels,
  filtersFromSearch,
  searchFromFilters,
} from './listing/capture-filter-model';
import { CaptureInbox } from './listing/capture-inbox';
import { CaptureBatchBar } from './workflow/capture-batch-bar';
import { CaptureBatchDialog } from './workflow/capture-batch-dialog';
import { type CaptureWorkflowApi, createCaptureWorkflowApi } from './workflow/capture-workflow-api';
import { useCaptureBatch } from './workflow/use-capture-batch';
export function CaptureWorkbench({
  filters: rawFilters,
  onFiltersChange,
  api: captureApi,
  workflowApi: override,
  initialId,
  inlineNavigation = false,
  compactFilters = false,
}: {
  filters: CaptureFilters;
  onFiltersChange: (value: CaptureFilters) => void;
  api?: CaptureApi | undefined;
  workflowApi?: CaptureWorkflowApi | undefined;
  initialId?: string | undefined;
  inlineNavigation?: boolean | undefined;
  compactFilters?: boolean | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const panelSlot = useContext(CollectionPanelSlotContext);
  const [desktopQuery] = useState(() => globalThis.matchMedia?.('(min-width: 768px)'));
  const [desktop, setDesktop] = useState(desktopQuery?.matches ?? true);
  useEffect(() => {
    const update = () => setDesktop(desktopQuery?.matches ?? true);
    desktopQuery?.addEventListener('change', update);
    return () => desktopQuery?.removeEventListener('change', update);
  }, [desktopQuery]);
  const nativeMobile = getPlatform().kind === 'mobile';
  const [agentOpen, setAgentOpen] = useState(false);
  const filterState = useMemo(() => filtersFromSearch({ ...rawFilters }), [rawFilters]);
  const filters = useMemo(() => captureFiltersFromState(filterState), [filterState]);
  const filterController = useContext(CaptureFilterNavigationContext);
  const [searchInput, setSearchInput] = useState(filters.query ?? '');
  const composingSearch = useRef(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);
  const client = useBackendClient();
  const api = useMemo(
    () => override ?? createCaptureWorkflowApi(client, Boolean(filters.trashed)),
    [override, client, filters.trashed],
  );
  const detailApi = useCaptureDetailApi();
  const cache = useQueryClient();
  const [items, setItems] = useState<Capture[]>([]);
  const selectionScope = JSON.stringify(captureKeys.list(filters));
  const selectionCacheKey = ['captures', 'workbench', 'selection'] as const;
  const [checked, setChecked] = useState<string[]>(() => {
    const saved = cache.getQueryData<{
      scope: string;
      checked: string[];
    }>(selectionCacheKey);
    return saved?.scope === selectionScope ? saved.checked : [];
  });
  const [activeId, setActiveId] = useState<string | null>(initialId ?? null);
  const router = useRouter({ warn: false });
  const readingPosition = useRef<{
    top: number;
    mainTop: number;
    id: string;
  } | null>(null);
  const current = useQuery({
    queryKey: captureKeys.detail(activeId ?? ''),
    queryFn: () => detailApi.get(activeId!),
    enabled: !!activeId,
    refetchOnWindowFocus: false,
  });
  const pages = useQuery({
    queryKey: ['capture-workbench', 'page-paths'],
    queryFn: () => api.pages(),
    enabled: checked.length > 0 && !filters.trashed,
    refetchOnWindowFocus: false,
  });
  const onItems = useCallback((next: Capture[]) => setItems(next), []);
  const selected = checked
    .map(id => cache.getQueryData<Capture>(captureKeys.detail(id)) ?? items.find(item => item.id === id))
    .filter((item): item is Capture => !!item);
  const batchState = useCaptureBatch({
    api,
    selected,
    onComplete: kind => {
      setChecked([]);
      setActiveId(null);
      if (kind !== 'confirm') {
        setDialogMode(null);
      }
    },
  });
  const {
    setMode,
    busy,
    error,
    status,
    command,
    needsRefresh,
    frozen,
    batch,
    refresh,
    resetReview,
    guard,
    registerDeparture,
    setNeedsRefresh,
  } = batchState;
  const [dialogMode, setDialogMode] = useState<'merge' | 'append' | 'link' | null>(null);
  const openBatch = async (mode: 'merge' | 'append' | 'link') => {
    if (!(await guard())) return;
    setActiveId(null);
    resetReview();
    setMode(mode);
    setDialogMode(mode);
  };
  const clearSelection = async () => {
    if (!(await guard())) return;
    setChecked([]);
    resetReview();
    setDialogMode(null);
  };

  useEffect(() => {
    clearTimeout(searchTimer.current);
    if (!composingSearch.current) setSearchInput(filters.query ?? '');
  }, [selectionScope, frozen, filters.query]);
  const setSidebarFrozen = filterController?.setFrozen;
  useEffect(() => {
    setSidebarFrozen?.(frozen);
    return () => setSidebarFrozen?.(false);
  }, [setSidebarFrozen, frozen]);
  const toggle = async (id: string) => {
    if (!(await guard())) return;
    resetReview();
    setActiveId(null);
    setChecked(previous =>
      previous.includes(id)
        ? previous.filter(item => item !== id)
        : previous.length < 50
          ? [...previous, id]
          : previous,
    );
  };
  const inspect = async (capture: Capture) => {
    if (!(await guard())) return;
    readingPosition.current = {
      top: window.scrollY,
      mainTop: root.current?.closest('main')?.scrollTop ?? 0,
      id: capture.id,
    };
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    cache.setQueryDefaults(['captures', 'position'], { gcTime: Infinity });
    cache.setQueryData(['captures', 'position', selectionScope], {
      scrollTop: window.scrollY,
      mainScrollTop: readingPosition.current.mainTop,
      activeCaptureId: capture.id,
    });
    // Keep the live list and its focus/scroll context mounted. The full-page link
    // remains available for browser navigation and direct URLs.
    setActiveId(capture.id);
    if (!desktop) root.current?.closest('main')?.scrollTo?.({ top: 0, behavior: 'instant' });
  };
  const changeFilters = async (value: CaptureFilters) => {
    if (!(await guard())) return false;
    resetReview();
    setChecked([]);
    setActiveId(null);
    setNeedsRefresh(false);
    onFiltersChange(value);
    return true;
  };
  const changeSearch = async (query: string) => {
    if (!(await changeFilters({ ...filters, query }))) setSearchInput(filters.query ?? '');
  };
  useEffect(() =>
    filterController?.register(async next => {
      await changeFilters(captureFiltersFromState(next));
    }),
  );
  const filterKey = JSON.stringify(filters);
  const previousInitialId = useRef(initialId);
  useEffect(() => {
    if (previousInitialId.current !== initialId) {
      previousInitialId.current = initialId;
      setActiveId(initialId ?? null);
      resetReview();
    }
  }, [initialId]);
  const previousFilterKey = useRef(filterKey);
  useEffect(() => {
    if (previousFilterKey.current !== filterKey) {
      previousFilterKey.current = filterKey;
      setChecked([]);
      setActiveId(null);
      cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked: [] });
      resetReview();
    } else cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
  }, [filterKey, checked]);
  const appendSingle = async () => {
    if (!current.data || !(await guard())) return;
    const capture = current.data;
    resetReview();
    setActiveId(null);
    setChecked([capture.id]);
    setMode('append');
    setDialogMode('append');
  };
  const selectLoaded = async () => {
    if (!(await guard())) return;
    resetReview();
    setActiveId(null);
    setChecked(items.slice(0, 50).map(item => item.id));
  };
  const closeDetail = async () => {
    if (!(await guard())) return;
    setActiveId(null);
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    if (initialId && router && !inlineNavigation)
      await router.navigate({ to: '/captures', search: searchFromFilters(filterState), resetScroll: false });
    const position = readingPosition.current;
    if (position)
      requestAnimationFrame(() => {
        const main = root.current?.closest('main');
        if (main) main.scrollTop = position.mainTop;
        else window.scrollTo({ top: position.top, behavior: 'instant' });
        document
          .querySelector<HTMLElement>(`[data-capture-id="${CSS.escape(position.id)}"] .capture-card-detail`)
          ?.focus({ preventScroll: true });
      });
  };
  const detail = activeId ? (
    <CaptureDetailPanel
      landmark={!desktop || !panelSlot}
      id={activeId}
      capture={current.data}
      disabled={frozen}
      fullPage={!desktop}
      onClose={() => void closeDetail()}
    >
      <CaptureDetail
        id={activeId}
        compact
        workflowDisabled={frozen}
        preserveScroll
        registerDeparture={registerDeparture}
        onBack={() => void closeDetail()}
        onAppend={api.appendPreview ? () => void appendSingle() : undefined}
        onAgent={() => {
          void guard().then(ok => {
            if (ok) setAgentOpen(true);
          });
        }}
        onArchive={() => {
          void guard().then(ok => {
            if (ok && current.data) void batch('archive', [current.data]);
          });
        }}
        onRestore={() => {
          void guard().then(ok => {
            if (ok && current.data) void batch('restore', [current.data]);
          });
        }}
      />
    </CaptureDetailPanel>
  ) : null;

  return (
    <div
      ref={root}
      className="inbox-workspace has-[.capture-batch-bar]:[&>.inbox-content]:pb-[100px] data-[full-page=true]:[&>.capture-list-topbar]:hidden data-[full-page=true]:[&>.inbox-composer]:hidden relative flex min-w-0 flex-1 flex-col text-kb-fg"
      data-native-mobile={nativeMobile}
      data-full-page={!desktop && Boolean(activeId)}
      data-detail-open={Boolean(activeId)}
      data-testid="capture-workbench"
    >
      <div className="capture-list-topbar flex flex-col gap-3 border-0 border-b border-solid border-kb-line px-[18px] py-3">
        <div className="inbox-composer min-w-0 w-full empty:hidden [&>div]:m-0">
          <CaptureComposerHost quick={!filters.trashed && filters.organizationState !== 'archived'} disabled={frozen} />
        </div>
        <div className="capture-heading-actions flex min-w-0 items-center gap-2">
          <label className="inbox-search relative ml-auto block w-full min-w-0 max-w-[280px] max-md:max-w-none">
            <span className="sr-only">搜索收集</span>
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-kb-fg-faint"
            />
            <Input
              className="pl-9"
              aria-label="搜索收集"
              type="search"
              value={searchInput}
              disabled={frozen}
              placeholder="搜索收集…"
              onCompositionStart={() => {
                clearTimeout(searchTimer.current);
                composingSearch.current = true;
              }}
              onCompositionEnd={event => {
                clearTimeout(searchTimer.current);
                composingSearch.current = false;
                void changeSearch(event.currentTarget.value);
              }}
              onChange={event => {
                setSearchInput(event.target.value);
                clearTimeout(searchTimer.current);
                if (!composingSearch.current && !(event.nativeEvent as InputEvent).isComposing) {
                  const value = event.target.value;
                  searchTimer.current = setTimeout(() => void changeSearch(value), 250);
                }
              }}
            />
          </label>
          {nativeMobile && (
            <IconButton
              variant="ghost"
              label="手机分享队列"
              icon={<TrayIcon size={20} aria-hidden="true" />}
              title="手机分享队列"
              onClick={() => window.dispatchEvent(new Event('dontskb:mobile-shares-open'))}
            />
          )}
        </div>
      </div>

      <div className={compactFilters ? 'flex flex-wrap items-center gap-2 px-[18px] py-2' : 'hidden'}>
        {compactFilters && (
          <>
            <Select
              value={filterState.trashed ? 'trashed' : filterState.state}
              disabled={frozen}
              onValueChange={state =>
                void changeFilters(
                  captureFiltersFromState({
                    ...filterState,
                    trashed: state === 'trashed',
                    state: state === 'trashed' ? filterState.state : (state as typeof filterState.state),
                  }),
                )
              }
            >
              <SelectTrigger aria-label="整理状态">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries({ ...captureStateLabels, trashed: '收集回收站' }).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filterState.kind ?? 'all'}
              disabled={frozen}
              onValueChange={kind => {
                const { kind: _kind, ...rest } = filters;
                void changeFilters(kind === 'all' ? rest : { ...rest, kind: kind as Capture['kind'] });
              }}
            >
              <SelectTrigger aria-label="按种类筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries({ all: '全部种类', ...captureKindNames }).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filterState.source ?? 'all'}
              disabled={frozen}
              onValueChange={source => {
                const { source: _source, ...rest } = filters;
                void changeFilters(source === 'all' ? rest : { ...rest, source: source as Capture['source'] });
              }}
            >
              <SelectTrigger aria-label="按来源筛选">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries({ all: '全部来源', ...captureSourceNames }).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
      </div>
      {dialogMode && (
        <CaptureBatchDialog
          batch={batchState}
          selected={selected}
          onSelectionChange={setChecked}
          pages={pages.data ?? []}
          pagesLoading={pages.isPending}
          pagesError={Boolean(pages.error)}
          onReloadPages={() => void pages.refetch()}
          onClose={() => {
            setDialogMode(null);
            resetReview();
            setChecked([]);
          }}
        />
      )}
      {!dialogMode && (error || status) && (
        <ToastNotice
          tone={error ? 'error' : 'info'}
          action={
            error ? (
              needsRefresh ? (
                <Button onClick={() => void refresh()}>刷新并重新选择</Button>
              ) : command ? (
                <Button disabled={busy} onClick={() => void batch(command.action)}>
                  重试同一操作
                </Button>
              ) : undefined
            ) : undefined
          }
        >
          {error || status}
        </ToastNotice>
      )}
      <div data-detail-open={Boolean(activeId)} className="inbox-content flex min-w-0 flex-1 flex-col">
        <section
          className="inbox-stream min-w-0"
          hidden={!desktop && Boolean(activeId)}
          aria-label="整理卡片流"
          onKeyDown={event => {
            if (event.key === 'Escape' && !isImeComposing(event)) {
              event.preventDefault();
              void clearSelection();
            }
          }}
        >
          <CaptureInbox
            restorePosition={!initialId}
            api={captureApi}
            filters={filters}
            onFiltersChange={value => void changeFilters(value)}
            onCollect={() => window.dispatchEvent(new Event('dontskb:capture-compose'))}
            workbench={{
              disabled: frozen,
              checked,
              activeId,
              toggle: id => {
                void toggle(id);
              },
              inspect: capture => void inspect(capture),
              onItems,
            }}
          />
        </section>
        <CaptureDetailSurface
          inPanel={desktop && Boolean(panelSlot)}
          request={
            activeId
              ? { label: '收集详情', onClose: () => (agentOpen ? setAgentOpen(false) : void closeDetail()) }
              : null
          }
        >
          <CaptureContextSurface
            showAgent={agentOpen}
            detail={detail}
            onBack={() => setAgentOpen(false)}
            agent={
              agentOpen && current.data ? (
                <ContextAgentSidebar
                  embedded
                  capture={{ id: current.data.id, title: current.data.displayTitle, revision: current.data.revision }}
                  onClose={() => setAgentOpen(false)}
                />
              ) : null
            }
          />
        </CaptureDetailSurface>
      </div>
      <div className="capture-batch-anchor sticky bottom-0 z-40 h-0">
        <CaptureBatchBar
          count={checked.length}
          archived={Boolean(filters.trashed) || selected.some(item => item.organizationState === 'archived')}
          frozen={frozen || needsRefresh}
          append={Boolean(api.appendPreview)}
          onMode={mode => void openBatch(mode)}
          onBatch={action => {
            void guard().then(ok => {
              if (ok) void batch(action);
            });
          }}
          onClear={() => void clearSelection()}
          onSelectLoaded={() => void selectLoaded()}
        />
      </div>
    </div>
  );
}
