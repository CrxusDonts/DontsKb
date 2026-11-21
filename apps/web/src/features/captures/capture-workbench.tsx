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
import { Search, Shuffle, X } from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../ui/ime';
import { InlineNotice } from '../../ui/inline-notice';
import { ContextAgentSidebar } from '../personal-agent/agent-panel';
import {
  type CaptureApi,
  type CaptureCard,
  type CaptureDetail,
  type CaptureFilters,
  type CaptureKind,
  type CaptureView,
  captureKeys,
  toCaptureCard,
  useCaptureApi,
} from './capture-api';
import { removeCaptureFromLists, updateCaptureCaches } from './capture-cache';
import { CaptureComposerHost } from './composing/capture-compose-surface';
import { CaptureDetailDialog } from './detail/capture-detail-dialog';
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

export function CaptureWorkbench({
  filters: rawFilters,
  onFiltersChange,
  api: overrideApi,
  initialId,
  inlineNavigation = false,
  compactFilters = false,
}: {
  filters: CaptureFilters;
  onFiltersChange: (value: CaptureFilters) => void;
  api?: CaptureApi | undefined;
  initialId?: string | undefined;
  inlineNavigation?: boolean | undefined;
  compactFilters?: boolean | undefined;
}) {
  const api = useCaptureApi(overrideApi);
  const client = useQueryClient();
  const router = useRouter({ warn: false });
  const filterController = useContext(CaptureFilterNavigationContext);

  const filterState = useMemo(() => filtersFromSearch({ ...rawFilters }), [rawFilters]);
  const filters = useMemo(() => captureFiltersFromState(filterState), [filterState]);

  const [layout, setLayout] = useState<CaptureLayoutMode>(readInitialLayout);
  const [randomNonce, setRandomNonce] = useState(0);
  const [items, setItems] = useState<CaptureCard[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialId ?? null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<CaptureCard | null>(null);
  const [agentCapture, setAgentCapture] = useState<{ id: string; title: string; revision: number } | null>(null);

  const [searchInput, setSearchInput] = useState(filters.q ?? '');
  const composingSearch = useRef(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  useEffect(() => {
    setSearchInput(filters.q ?? '');
  }, [filters.q]);

  const previousInitialId = useRef(initialId);
  useEffect(() => {
    if (previousInitialId.current !== initialId) {
      previousInitialId.current = initialId;
      setActiveId(initialId ?? null);
    }
  }, [initialId]);

  const tagsQuery = useQuery({
    queryKey: captureKeys.tags,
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
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const trimmed = value.trim();
      const nextFilters: CaptureFilters = { ...filters };
      if (trimmed) nextFilters.q = trimmed;
      else delete nextFilters.q;
      applyFilters(nextFilters);
    }, 220);
  }

  function clearSearch() {
    clearTimeout(searchTimer.current);
    setSearchInput('');
    const nextFilters: CaptureFilters = { ...filters };
    delete nextFilters.q;
    applyFilters(nextFilters);
  }

  const closeDetail = useCallback(() => {
    setActiveId(null);
    setAgentCapture(null);
    if (initialId && router && !inlineNavigation) {
      void router.navigate({
        to: '/captures',
        search: searchFromFilters(filterState),
        resetScroll: false,
      });
    }
  }, [filterState, initialId, inlineNavigation, router]);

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

  async function handleTrash(cardOrDetail: CaptureCard | CaptureDetail) {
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
      if (activeId === cardOrDetail.id) setActiveId(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '移入回收站失败，请重试。');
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
      client.removeQueries({ queryKey: captureKeys.detail(deleteCandidate.id) });
      void client.invalidateQueries({ queryKey: captureKeys.stats });
      void client.invalidateQueries({ queryKey: captureKeys.tags });
      if (activeId === deleteCandidate.id) setActiveId(null);
      setDeleteCandidate(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '永久删除失败，请重试。');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRemoveTag(card: CaptureCard, tagName: string) {
    if (actionBusy || card.trashedAt !== null) return;
    setActionError(null);
    try {
      const updated = await api.removeTag(card.id, tagName);
      updateCaptureCaches(client, updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '移除标签失败，请重试。');
    }
  }

  function handleTagClick(tag: string) {
    const nextFilters: CaptureFilters = { ...filters };
    if (filters.tag === tag) delete nextFilters.tag;
    else nextFilters.tag = tag;
    applyFilters(nextFilters);
  }

  const cardActions = useMemo(
    () => ({
      disabled: actionBusy,
      onPinToggle: (card: CaptureCard) => void handlePinToggle(card),
      onArchiveToggle: (card: CaptureCard) => void handleArchiveToggle(card),
      onTrash: (card: CaptureCard) => void handleTrash(card),
      onRestore: (card: CaptureCard) => void handleRestore(card),
      onDeletePermanently: (card: CaptureCard) => setDeleteCandidate(card),
      onTagClick: handleTagClick,
      onRemoveTag: (card: CaptureCard, tagName: string) => void handleRemoveTag(card, tagName),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actionBusy, filters],
  );

  const views: CaptureView[] = ['all', 'pinned', 'random', 'archived', 'trashed'];
  const kinds: CaptureKind[] = ['note', 'link', 'quote', 'image'];

  return (
    <div
      data-capture-workbench
      className="inbox-workspace mx-auto flex w-full max-w-[1380px] flex-col gap-5 px-4 pt-5 pb-14 sm:px-6"
    >
      {/* 顶栏：零摩擦万能收集框 + 实时搜索与视图切换 */}
      {filterState.view !== 'trashed' && <CaptureComposerHost quick />}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 sm:max-w-[420px]">
            <Search
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-kb-fg-faint"
              aria-hidden
            />
            <Input
              aria-label="搜索收藏"
              value={searchInput}
              placeholder="搜索收藏正文、网址、标题或追记…"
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
              className="pr-8 pl-9"
            />
            {searchInput && (
              <IconButton
                size="sm"
                label="清空搜索"
                onClick={clearSearch}
                className="absolute top-1/2 right-1.5 -translate-y-1/2"
                icon={<X size={14} aria-hidden />}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {filterState.view === 'random' && (
              <Button size="sm" variant="secondary" onClick={() => setRandomNonce(n => n + 1)}>
                <Shuffle size={14} aria-hidden />
                换一批
              </Button>
            )}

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

        {/* 紧凑内嵌模式（如扩展端侧工作台）：提供视图与类型快速切换条 */}
        {compactFilters && (
          <div className="flex flex-wrap items-center gap-1.5">
            {views.map(view => (
              <Button
                key={view}
                size="sm"
                variant={filterState.view === view ? 'secondary' : 'ghost'}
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
                variant={filterState.kind === kind ? 'secondary' : 'ghost'}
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
                className="inline-flex cursor-pointer appearance-none items-center gap-1 rounded-full border border-solid border-kb-line bg-kb-surface px-2.5 py-0.5 text-kb-fg hover:border-kb-line-strong"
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
                className="inline-flex cursor-pointer appearance-none items-center gap-1 rounded-full border border-solid border-kb-primary/30 bg-kb-tint px-2.5 py-0.5 text-kb-tint-fg"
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
        actions={cardActions}
        onOpen={card => setActiveId(card.id)}
        onFiltersChange={applyFilters}
        onItemsChange={setItems}
        onCollect={() => window.dispatchEvent(new Event('dontskb:capture-compose'))}
        onRandomRefresh={() => setRandomNonce(n => n + 1)}
      />

      {/* 5 秒撤销提示条 */}
      <CaptureUndoNotice api={api} />

      {/* 居中双栏灯箱阅读详情 */}
      <CaptureDetailDialog
        api={api}
        captureId={activeId}
        items={items}
        existingTags={existingTags}
        agentOpen={Boolean(agentCapture)}
        agentPanel={
          agentCapture ? <ContextAgentSidebar capture={agentCapture} onClose={() => setAgentCapture(null)} /> : null
        }
        onClose={closeDetail}
        onSelectId={id => setActiveId(id)}
        onAskAgent={detail =>
          setAgentCapture({
            id: detail.id,
            title: detail.displayTitle,
            revision: detail.revision,
          })
        }
        onPromotedDocument={documentId => {
          void router?.navigate({ to: '/documents/$documentId', params: { documentId } });
        }}
        onTrashed={detail => void handleTrash(detail)}
      />

      {/* 回收站卡片永久删除二次确认 */}
      <Dialog
        open={Boolean(deleteCandidate)}
        onOpenChange={open => {
          if (!open) setDeleteCandidate(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>永久删除这张卡片？</DialogTitle>
            <DialogDescription>永久删除后无法恢复，相关追记与快照内容也会一并清除。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteCandidate(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={actionBusy}
              onClick={() => void confirmDeletePermanently()}
              className="bg-kb-danger text-white hover:bg-kb-danger/90"
            >
              确认永久删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
