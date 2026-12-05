import { Button, IconButton } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Plus, Search, Shuffle, X } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { queryKeys } from '../../app/query-keys';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { InlineSidePanel } from '../../ui/inline-side-panel';
import { InlineNotice } from '../../ui/inline-notice';
import { useMediaQuery } from '../../ui/use-media-query';
import { ContextAgentSidebar } from '../personal-agent/agent-panel';
import {
  type CaptureApi,
  type CaptureCard,
  type CaptureDetail,
  type CaptureFilters,
  type CaptureKind,
  type CaptureView,
  toCaptureCard,
  useCaptureApi,
} from './capture-api';
import { removeCaptureFromLists, updateCaptureCaches } from './capture-cache';
import { CaptureComposerHost } from './composing/capture-compose-surface';
import type { CaptureComposerProps } from './composing/capture-composer';
import { CaptureDetailDialog } from './detail/capture-detail-dialog';
import { CaptureSplitPane } from './detail/capture-split-pane';
import {
  CaptureFilterNavigationContext,
  type CaptureFilterState,
  captureFiltersFromState,
  captureKindNames,
  captureViewNames,
  filtersFromSearch,
  searchFromFilters,
} from './listing/capture-filter-model';
import { CaptureInbox } from './listing/capture-inbox';
import { CaptureUndoNotice, captureUndoKey, snapshotCapturePositions } from './workflow/capture-undo';

type CaptureLayoutMode = 'masonry' | 'list';
const LAYOUT_STORAGE_KEY = 'dontskb:capture-layout';

function readInitialLayout(): CaptureLayoutMode {
  try {
    const raw = window.localStorage?.getItem(LAYOUT_STORAGE_KEY);
    return raw === 'list' ? 'list' : 'masonry';
  } catch {
    return 'masonry';
  }
}

function useWideSplitBreakpoint(): boolean {
  return useMediaQuery('(min-width: 1024px)', true);
}

export function CaptureWorkbench({
  filters: rawFilters,
  onFiltersChange,
  api: overrideApi,
  initialId,
  inlineNavigation = false,
  compactFilters = false,
  pendingText,
  onPromotedDocument,
}: {
  filters: CaptureFilters;
  onFiltersChange: (value: CaptureFilters) => void;
  api?: CaptureApi | undefined;
  initialId?: string | undefined;
  inlineNavigation?: boolean | undefined;
  compactFilters?: boolean | undefined;
  pendingText?: CaptureComposerProps['pendingText'];
  onPromotedDocument?: ((documentId: string) => void) | undefined;
}) {
  const api = useCaptureApi(overrideApi);
  const client = useQueryClient();
  const router = useRouter({ warn: false });
  const filterController = useContext(CaptureFilterNavigationContext);
  const desktop = useMediaQuery('(min-width: 768px)', true);
  const wideSplit = useWideSplitBreakpoint();

  const filterState = useMemo(() => filtersFromSearch({ ...rawFilters }), [rawFilters]);
  const filters = useMemo(() => captureFiltersFromState(filterState), [filterState]);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const filterStateRef = useRef(filterState);
  filterStateRef.current = filterState;

  const [layout, setLayout] = useState<CaptureLayoutMode>(readInitialLayout);
  const [randomNonce, setRandomNonce] = useState(0);
  const [items, setItems] = useState<CaptureCard[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialId ?? null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [dialogExpanded, setDialogExpanded] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<CaptureCard | null>(null);
  const [agentCapture, setAgentCapture] = useState<{ id: string; title: string; revision: number } | null>(null);
  const promotedNavigationRef = useRef(false);

  const [searchInput, setSearchInput] = useState(filters.q ?? '');
  const [committedSearch, setCommittedSearch] = useState(filters.q ?? '');
  const composingSearch = useRef(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  useEffect(() => {
    setSearchInput(filters.q ?? '');
    setCommittedSearch(filters.q ?? '');
  }, [filters.q]);

  const previousInitialId = useRef(initialId);
  useEffect(() => {
    if (previousInitialId.current !== initialId) {
      previousInitialId.current = initialId;
      setActiveId(initialId ?? null);
      setDialogExpanded(false);
    }
  }, [initialId]);

  const tagsQuery = useQuery({
    queryKey: queryKeys.captures.tags,
    queryFn: ({ signal }) => api.listTags(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
  const existingTags = useMemo(() => (tagsQuery.data ?? []).map(item => item.name), [tagsQuery.data]);

  const applyFilters = useCallback(
    (next: CaptureFilters) => {
      setActionError(null);
      onFiltersChange(next);
    },
    [onFiltersChange],
  );

  useEffect(() => {
    return filterController?.register(async (nextState: CaptureFilterState) => {
      setActiveId(null);
      setDialogExpanded(false);
      setAgentCapture(null);
      applyFilters(captureFiltersFromState(nextState));
    });
  }, [filterController, applyFilters]);

  function handleLayoutChange(next: string) {
    const mode: CaptureLayoutMode = next === 'list' ? 'list' : 'masonry';
    setLayout(mode);
    try {
      window.localStorage?.setItem(LAYOUT_STORAGE_KEY, mode);
    } catch {
      /* 忽略存储受限环境 */
    }
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (composingSearch.current) return;
    const trimmed = value.trim();
    setCommittedSearch(trimmed);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const nextFilters: CaptureFilters = { ...filtersRef.current };
      if (trimmed) nextFilters.q = trimmed;
      else delete nextFilters.q;
      applyFilters(nextFilters);
    }, 220);
  }

  function clearSearch() {
    clearTimeout(searchTimer.current);
    setSearchInput('');
    setCommittedSearch('');
    const nextFilters: CaptureFilters = { ...filtersRef.current };
    delete nextFilters.q;
    applyFilters(nextFilters);
  }

  const closeDetail = useCallback(() => {
    const hadActive = Boolean(activeIdRef.current);
    setActiveId(null);
    setDialogExpanded(false);
    setAgentCapture(null);
    if (!hadActive) return;
    if (promotedNavigationRef.current) {
      promotedNavigationRef.current = false;
      return;
    }
    if (initialId && router && !inlineNavigation) {
      void router.navigate({
        to: '/captures',
        search: searchFromFilters(filterStateRef.current),
        resetScroll: false,
      });
    }
  }, [initialId, inlineNavigation, router]);

  const selectDetail = useCallback(
    (id: string) => {
      setActiveId(id);
      setAgentCapture(prev => (prev && prev.id !== id ? null : prev));
      if (initialId && router && !inlineNavigation) {
        void router.navigate({
          to: '/captures/$captureId',
          params: { captureId: id },
          search: searchFromFilters(filterStateRef.current),
          replace: true,
          resetScroll: false,
        });
      }
    },
    [initialId, inlineNavigation, router],
  );

  async function handlePinToggle(card: CaptureCard) {
    if (actionBusy || card.trashedAt !== null) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const updated = await api.patch(card.id, {
        pinned: !card.pinned,
        baseRevision: card.revision,
      });
      updateCaptureCaches(client, updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '星标操作失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleArchiveToggle(card: CaptureCard) {
    if (actionBusy || card.trashedAt !== null) return;
    setActionBusy(true);
    setActionError(null);
    const positions = snapshotCapturePositions(client, card.id);
    try {
      const updated = await api.patch(card.id, {
        archived: !card.archived,
        baseRevision: card.revision,
      });
      const updatedCard = toCaptureCard(updated);
      updateCaptureCaches(client, updated);
      client.setQueryData(captureUndoKey, {
        action: card.archived ? 'unarchive' : 'archive',
        capture: updatedCard,
        positions,
        expiresAt: Date.now() + 5000,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '归档操作失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleTrash(cardOrDetail: CaptureCard | CaptureDetail, options?: { rethrow?: boolean }) {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const trashed = await api.trash(cardOrDetail.id);
      const positions = removeCaptureFromLists(client, cardOrDetail.id);
      updateCaptureCaches(client, trashed);
      client.setQueryData(captureUndoKey, {
        action: 'trash',
        capture: toCaptureCard(trashed),
        positions,
        expiresAt: Date.now() + 5000,
      });
      if (activeIdRef.current === cardOrDetail.id) closeDetail();
    } catch (error) {
      const message = error instanceof Error ? error.message : '移入回收站失败，请重试。';
      setActionError(message);
      if (options?.rethrow) throw error;
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRestore(card: CaptureCard) {
    if (actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const restored = await api.restore(card.id);
      removeCaptureFromLists(client, card.id);
      updateCaptureCaches(client, restored);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '恢复失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmDeletePermanently() {
    if (!deleteCandidate || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await api.deletePermanently(deleteCandidate.id);
      removeCaptureFromLists(client, deleteCandidate.id);
      client.removeQueries({ queryKey: queryKeys.captures.detail(deleteCandidate.id) });
      void client.invalidateQueries({ queryKey: queryKeys.captures.stats });
      void client.invalidateQueries({ queryKey: queryKeys.captures.tags });
      if (activeIdRef.current === deleteCandidate.id) closeDetail();
      setDeleteCandidate(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '永久删除失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleTagClick(tag: string) {
    const current = filtersRef.current;
    const nextFilters: CaptureFilters = { ...current };
    if (current.tag?.toLocaleLowerCase() === tag.toLocaleLowerCase()) delete nextFilters.tag;
    else nextFilters.tag = tag;
    applyFilters(nextFilters);
  }

  async function handleRemoveTag(card: CaptureCard, tagName: string) {
    if (actionBusy || card.trashedAt !== null) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const updated = await api.removeTag(card.id, tagName);
      updateCaptureCaches(client, updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '移除标签失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  const handlersRef = useRef({
    handlePinToggle,
    handleArchiveToggle,
    handleTrash,
    handleRestore,
    handleTagClick,
    handleRemoveTag,
  });
  handlersRef.current = {
    handlePinToggle,
    handleArchiveToggle,
    handleTrash,
    handleRestore,
    handleTagClick,
    handleRemoveTag,
  };

  const cardActions = useMemo(
    () => ({
      disabled: actionBusy,
      onPinToggle: (card: CaptureCard) => void handlersRef.current.handlePinToggle(card),
      onArchiveToggle: (card: CaptureCard) => void handlersRef.current.handleArchiveToggle(card),
      onTrash: (card: CaptureCard) => void handlersRef.current.handleTrash(card),
      onRestore: (card: CaptureCard) => void handlersRef.current.handleRestore(card),
      onDeletePermanently: (card: CaptureCard) => setDeleteCandidate(card),
      onTagClick: (tag: string) => void handlersRef.current.handleTagClick(tag),
      onRemoveTag: (card: CaptureCard, tagName: string) => void handlersRef.current.handleRemoveTag(card, tagName),
    }),
    [actionBusy],
  );

  const views: CaptureView[] = ['all', 'pinned', 'random', 'archived', 'trashed'];
  const mobileQuickViews: ReadonlyArray<{ view: CaptureView; label: string }> = [
    { view: 'all', label: '全部' },
    { view: 'pinned', label: '星标' },
    { view: 'random', label: '随便看看' },
    { view: 'archived', label: '归档' },
    ...(filterState.view === 'trashed' ? [{ view: 'trashed' as const, label: '回收站' }] : []),
  ];
  const kinds: CaptureKind[] = ['note', 'link', 'quote', 'image'];
  const useInlineSplitPane = Boolean(activeId && wideSplit && !compactFilters && !dialogExpanded);
  const useDialogDetail = Boolean(activeId && !useInlineSplitPane);

  const agentPanel = agentCapture ? (
    <ContextAgentSidebar
      embedded
      capture={agentCapture}
      onOpenFullPage={href => {
        setAgentCapture(null);
        setActiveId(null);
        setDialogExpanded(false);
        void router?.navigate({ href });
      }}
      onClose={() => setAgentCapture(null)}
    />
  ) : null;

  const handleToggleAgent = (detail: CaptureDetail) =>
    setAgentCapture(prev =>
      prev?.id === detail.id
        ? null
        : {
            id: detail.id,
            title: detail.displayTitle,
            revision: detail.revision,
          },
    );

  const handlePromoted = (documentId: string) => {
    promotedNavigationRef.current = true;
    setActiveId(null);
    setDialogExpanded(false);
    setAgentCapture(null);
    if (onPromotedDocument) {
      onPromotedDocument(documentId);
    } else {
      void router?.navigate({ to: '/documents/$documentId', params: { documentId } });
    }
  };

  return (
    <div
      data-capture-workbench
      data-split-open={useInlineSplitPane ? 'true' : 'false'}
      className="inbox-workspace flex min-h-0 w-full flex-1 overflow-hidden bg-kb-paper"
    >
      {/* 主内容流：未选中卡片时居中舒展，点选卡片后流畅让出右侧 440px 精读栏 */}
      <div className="min-w-0 flex-1 overflow-y-auto px-3.5 pt-3.5 pb-24 sm:px-7 sm:pt-5 md:pb-14">
        <div
          className={`mx-auto flex w-full flex-col gap-3.5 sm:gap-4 transition-[max-width] duration-(--kb-dur-panel) ease-(--kb-ease-out) motion-reduce:transition-none ${
            useInlineSplitPane ? 'max-w-none' : layout === 'list' ? 'max-w-[760px]' : 'max-w-[1080px]'
          }`}
        >
          {/* 顶部单行轻捕捉框（移动端收敛到右下角悬浮 + 随手记 FAB，回收站视图仅保留弹窗宿主） */}
          <CaptureComposerHost
            quick={filterState.view !== 'trashed' && (compactFilters || desktop)}
            pendingText={pendingText}
          />

          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative min-w-0 flex-1">
                <Search
                  size={14}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-kb-fg-faint"
                  aria-hidden
                />
                <Input
                  aria-label="搜索收藏"
                  value={searchInput}
                  placeholder="搜索标题、正文或标签…"
                  onCompositionStart={() => {
                    composingSearch.current = true;
                  }}
                  onCompositionEnd={event => {
                    composingSearch.current = false;
                    handleSearchChange(event.currentTarget.value);
                  }}
                  onChange={event => handleSearchChange(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape' && !isImeComposing(event) && searchInput) {
                      event.stopPropagation();
                      clearSearch();
                    }
                  }}
                  className="h-[36px] rounded-kb-control border-0 bg-kb-surface pr-8 pl-8.5 text-[13px] max-md:text-base shadow-kb-card focus-visible:bg-kb-surface"
                />
                {searchInput && (
                  <IconButton
                    size="sm"
                    label="清空搜索"
                    onClick={clearSearch}
                    className="absolute top-1/2 right-1 -translate-y-1/2"
                    icon={<X size={13} aria-hidden />}
                  />
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {filterState.view === 'random' && (
                  <Button size="sm" variant="secondary" onClick={() => setRandomNonce(n => n + 1)}>
                    <Shuffle size={13} aria-hidden />
                    换一批
                  </Button>
                )}

                <div className="hidden sm:inline-flex">
                  <Segmented
                    aria-label="布局视图"
                    size="sm"
                    value={layout}
                    onValueChange={handleLayoutChange}
                    options={[
                      { value: 'masonry', label: '瀑布流' },
                      { value: 'list', label: '时间流' },
                    ]}
                  />
                </div>
              </div>
            </div>

            {/* 移动端单行可横向滚动快速视图切换条 */}
            {!compactFilters && (
              <div
                role="tablist"
                aria-label="收集箱视图筛选"
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {mobileQuickViews.map(({ view, label }) => {
                  const active = filterState.view === view;
                  return (
                    <button
                      key={view}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => applyFilters({ view, ...(filters.q ? { q: filters.q } : {}) })}
                      className={`relative h-7 shrink-0 cursor-pointer rounded-full border-0 px-3 text-xs transition-colors pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-[''] ${
                        active
                          ? 'bg-kb-primary font-medium text-kb-on-primary shadow-xs'
                          : 'bg-kb-surface text-kb-fg-muted shadow-kb-card hover:text-kb-fg'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 紧凑内嵌模式（如扩展端侧工作台）：提供视图与类型快速切换条 */}
            {compactFilters && (
              <div className="flex flex-wrap items-center gap-1.5">
                {views.map(view => (
                  <Button
                    key={view}
                    size="sm"
                    variant={filterState.view === view ? 'primary' : 'ghost'}
                    className={
                      filterState.view === view
                        ? 'rounded-full border-0 bg-kb-primary text-kb-on-primary shadow-xs hover:bg-kb-primary-hover'
                        : 'rounded-full text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg'
                    }
                    onClick={() => applyFilters({ view, ...(filters.q ? { q: filters.q } : {}) })}
                  >
                    {captureViewNames[view]}
                  </Button>
                ))}
                <span className="mx-1 h-4 w-px bg-kb-line" aria-hidden />
                {kinds.map(kind => (
                  <Button
                    key={kind}
                    size="sm"
                    variant={filterState.kind === kind ? 'primary' : 'ghost'}
                    className={
                      filterState.kind === kind
                        ? 'rounded-full border-0 bg-kb-primary text-kb-on-primary shadow-xs hover:bg-kb-primary-hover'
                        : 'rounded-full text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg'
                    }
                    onClick={() => {
                      const next = { ...filters };
                      if (filters.kind === kind) delete next.kind;
                      else next.kind = kind;
                      applyFilters(next);
                    }}
                  >
                    {captureKindNames[kind]}
                  </Button>
                ))}
              </div>
            )}

            {/* 当前激活的筛选芯片 */}
            {(filters.kind || filters.tag) && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-kb-fg-muted">
                <span>当前筛选：</span>
                {filters.kind && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...filters };
                      delete next.kind;
                      applyFilters(next);
                    }}
                    className="inline-flex h-6 cursor-pointer appearance-none items-center gap-1 rounded-full border-0 bg-kb-primary px-2.5 text-[11.5px] font-medium text-kb-on-primary shadow-xs hover:bg-kb-primary-hover"
                  >
                    <span>类型：{captureKindNames[filters.kind]}</span>
                    <X size={11} aria-hidden />
                  </button>
                )}
                {filters.tag && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...filters };
                      delete next.tag;
                      applyFilters(next);
                    }}
                    className="inline-flex h-6 cursor-pointer appearance-none items-center gap-1 rounded-full border-0 bg-kb-primary px-2.5 text-[11.5px] font-medium text-kb-on-primary shadow-xs hover:bg-kb-primary-hover"
                  >
                    <span>#{filters.tag}</span>
                    <X size={11} aria-hidden />
                  </button>
                )}
              </div>
            )}
          </div>

          {actionError && <InlineNotice tone="error">{actionError}</InlineNotice>}

          {/* 卡片墙 / 时间流 */}
          <CaptureInbox
            api={api}
            filters={filters}
            layout={layout}
            activeId={activeId ?? undefined}
            randomNonce={randomNonce}
            waitingForSearch={committedSearch !== (filters.q ?? '')}
            actions={cardActions}
            onOpen={card => selectDetail(card.id)}
            onFiltersChange={applyFilters}
            onItemsChange={setItems}
            onCollect={() => window.dispatchEvent(new Event('dontskb:capture-compose'))}
          />
        </div>
      </div>

      {/* 桌面端 440px 动态分栏精读与整理面板 */}
      {wideSplit && !compactFilters && (
        <InlineSidePanel open={useInlineSplitPane} width={440} className="bg-kb-paper">
          {activeId && (
            <CaptureSplitPane
              api={api}
              captureId={activeId}
              items={items}
              existingTags={existingTags}
              agentOpen={Boolean(agentCapture)}
              agentPanel={agentPanel}
              onClose={closeDetail}
              onSelectId={selectDetail}
              onExpandDialog={() => setDialogExpanded(true)}
              onToggleAgent={handleToggleAgent}
              onPromotedDocument={handlePromoted}
              onTrashed={detail => handleTrash(detail, { rethrow: true })}
            />
          )}
        </InlineSidePanel>
      )}

      {/* 移动端单手高频悬浮「+ 随手记」入口 */}
      {filterState.view !== 'trashed' && !compactFilters && !activeId && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          aria-label="随手记"
          onClick={() => window.dispatchEvent(new Event('dontskb:capture-compose'))}
          className="fixed right-4 bottom-[calc(68px+max(env(safe-area-inset-bottom,0px),var(--mobile-safe-bottom,0px)))] z-10 h-11 gap-1.5 rounded-full bg-kb-primary px-4 text-[13.5px] font-medium text-kb-on-primary shadow-kb-overlay hover:bg-kb-primary-hover md:hidden [html[data-keyboard=open]_&]:hidden"
        >
          <Plus size={16} aria-hidden="true" />
          随手记
        </Button>
      )}

      {/* 5 秒撤销提示条 */}
      <CaptureUndoNotice api={api} />

      {/* 窄屏、紧凑嵌入式工作台或手动弹窗展开时使用双栏灯箱阅读详情 */}
      <CaptureDetailDialog
        api={api}
        captureId={useDialogDetail ? activeId : null}
        items={items}
        existingTags={existingTags}
        agentOpen={Boolean(agentCapture)}
        agentPanel={agentPanel}
        onClose={closeDetail}
        onSelectId={selectDetail}
        onToggleAgent={handleToggleAgent}
        onPromotedDocument={handlePromoted}
        onTrashed={detail => handleTrash(detail, { rethrow: true })}
      />

      {/* 回收站卡片永久删除二次确认 */}
      <Dialog
        open={Boolean(deleteCandidate)}
        onOpenChange={open => {
          if (!open && !actionBusy) setDeleteCandidate(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>永久删除这张卡片？</DialogTitle>
            <DialogDescription>永久删除后无法恢复，相关追记与快照内容也会一并清除。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={actionBusy} onClick={() => setDeleteCandidate(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={actionBusy}
              onClick={() => void confirmDeletePermanently()}
              className="bg-kb-danger text-kb-on-primary hover:bg-kb-danger/90"
            >
              确认永久删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
