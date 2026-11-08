import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Search, Inbox as TrayIcon } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { personalAgentEnabled } from '../../app/capabilities';
import { useBackendClient } from '../../app/providers';
import { getPlatform } from '../../platform/runtime';
import { ToastNotice } from '../../ui/toast-notice';
import { ContextAgentSidebar } from '../personal-agent/context-sidebar';
import { type Capture, type CaptureApi, type CaptureFilters, captureKeys, useCaptureDetailApi } from './capture-api';
import { CaptureBatchBar } from './capture-batch-bar';
import { CaptureBatchDialog } from './capture-batch-dialog';
import { CaptureComposerHost } from './capture-compose-surface';
import { CaptureDetail } from './capture-detail';
import {
  CaptureFilterNavigationContext,
  captureFiltersFromState,
  captureKindNames,
  captureSourceNames,
  captureStateNames as captureStateLabels,
  filtersFromSearch,
  searchFromFilters,
} from './capture-filter-model';
import { CaptureInbox } from './capture-inbox';
import { type CaptureWorkflowApi, createCaptureWorkflowApi } from './capture-workflow-api';
import { useCaptureBatch } from './use-capture-batch';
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
  const api = useMemo(() => override ?? createCaptureWorkflowApi(client), [override, client]);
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
  const [mobileInspector, setMobileInspector] = useState(Boolean(initialId));
  const [activeId, setActiveId] = useState<string | null>(initialId ?? null);
  const router = useRouter({ warn: false });
  const readingPosition = useRef<{
    top: number;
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
    enabled: checked.length > 0,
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
        setMobileInspector(false);
        setDialogMode(null);
      }
    },
  });
  const {
    setMode,
    setTitle,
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
    setMobileInspector(false);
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
    readingPosition.current = { top: window.scrollY, id: capture.id };
    setMobileInspector(true);
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    cache.setQueryDefaults(['captures', 'position'], { gcTime: Infinity });
    cache.setQueryData(['captures', 'position', selectionScope], {
      scrollTop: window.scrollY,
      activeCaptureId: capture.id,
    });
    if (router && !inlineNavigation)
      await router.navigate({
        to: '/captures/$captureId',
        params: { captureId: capture.id },
        search: searchFromFilters(filterState),
        resetScroll: false,
      });
    else setActiveId(capture.id);
  };
  const changeFilters = async (value: CaptureFilters) => {
    if (!(await guard())) return false;
    setMobileInspector(false);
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
      setMobileInspector(Boolean(initialId));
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
  const beginSingle = async () => {
    if (!current.data || !(await guard())) return;
    resetReview();
    setTitle(current.data.displayTitle);
    setActiveId(null);
    setMobileInspector(true);
    setChecked([current.data.id]);
    setMode('merge');
    setDialogMode('merge');
    setMobileInspector(false);
  };
  const selectLoaded = async () => {
    if (!(await guard())) return;
    resetReview();
    setActiveId(null);
    setChecked(items.slice(0, 50).map(item => item.id));
  };
  const closeDetail = async () => {
    if (!(await guard())) return;
    setMobileInspector(false);
    setActiveId(null);
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    if (initialId && router)
      await router.navigate({ to: '/captures', search: searchFromFilters(filterState), resetScroll: false });
  };
  return (
    <div
      className="capture-workbench-container relative min-w-0 text-kb-fg"
      data-native-mobile={nativeMobile}
      data-detail-open={Boolean(activeId)}
      data-testid="capture-workbench"
    >
      <div className="capture-list-topbar">
        <div>
          <h2 className="capture-workbench-title text-[13px] font-semibold">
            {filters.trashed ? '收集回收站' : captureStateLabels[filters.organizationState ?? 'pending']}
          </h2>
        </div>
        <div className="capture-heading-actions">
          <label className="capture-workbench-search relative ml-auto block w-[220px] min-w-0 max-md:w-full">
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
              placeholder="搜索收集内容或原网址…"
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
      <CaptureComposerHost quick={!filters.trashed && filters.organizationState !== 'archived'} disabled={frozen} />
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
      <div
        data-inspector-open={mobileInspector}
        data-detail-open={Boolean(activeId)}
        className={`capture-workbench grid min-w-0 gap-6 ${activeId ? 'has-inspector' : ''}`}
      >
        <section
          className="capture-workbench-stream min-w-0"
          aria-label="整理卡片流"
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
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
              disabled: frozen || Boolean(filters.trashed),
              checked,
              activeId,
              toggle: id => {
                if (!filters.trashed) void toggle(id);
              },
              inspect: capture => void inspect(capture),
              onItems,
            }}
          />
        </section>
        <aside className="capture-workbench-inspector min-w-0" aria-label="整理操作与详情">
          <div className="capture-inspector-content">
            {activeId ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted">
                    {current.data ? captureStateLabels[current.data.organizationState] : '卡片详情'}
                  </span>
                  {personalAgentEnabled() && current.data && !current.data.trashedAt ? (
                    <Button size="sm" disabled={frozen} onClick={() => setAgentOpen(true)}>
                      在 Agent 中处理
                    </Button>
                  ) : null}
                  {current.data && !current.data.trashedAt ? (
                    <>
                      {nativeMobile && !inlineNavigation && null}
                      <Button
                        size="sm"
                        disabled={frozen}
                        onClick={() => {
                          if (current.data?.organizationState === 'archived') {
                            void guard().then(ok => {
                              if (ok && current.data) void batch('restore', [current.data]);
                            });
                          } else void beginSingle();
                        }}
                      >
                        {current.data.organizationState === 'archived' ? '恢复' : '整理'}
                      </Button>
                      {current.data.organizationState !== 'archived' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={frozen}
                          onClick={() => {
                            void guard().then(ok => {
                              if (ok && current.data) void batch('archive', [current.data]);
                            });
                          }}
                        >
                          归档
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
                <CaptureDetail
                  id={activeId}
                  workflowDisabled={frozen}
                  preserveScroll
                  registerDeparture={registerDeparture}
                  onBack={() => void closeDetail()}
                />
              </div>
            ) : null}
          </div>
        </aside>
        {agentOpen && current.data ? (
          <ContextAgentSidebar
            capture={{ id: current.data.id, title: current.data.displayTitle, revision: current.data.revision }}
            onClose={() => setAgentOpen(false)}
          />
        ) : null}
      </div>
      <div className="capture-batch-anchor">
        <CaptureBatchBar
          count={checked.length}
          archived={selected.some(item => item.organizationState === 'archived')}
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
