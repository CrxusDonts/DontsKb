import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Search, Shuffle, X } from 'lucide-react';
import { useRef } from 'react';
import type { CaptureFilters, CaptureKind, CaptureView } from './capture-api';
import { type CaptureFilterState, captureKindNames, captureViewNames } from './listing/capture-filter-model';

const ALL_VIEWS: CaptureView[] = ['all', 'pinned', 'random', 'archived', 'trashed'];
const ALL_KINDS: CaptureKind[] = ['note', 'link', 'quote', 'image'];

export function CaptureWorkbenchToolbar({
  compactFilters,
  filterState,
  filters,
  layout,
  searchInput,
  onSearchChange,
  onClearSearch,
  onLayoutChange,
  onShuffleRandom,
  onApplyFilters,
}: {
  compactFilters: boolean;
  filterState: CaptureFilterState;
  filters: CaptureFilters;
  layout: 'masonry' | 'list';
  searchInput: string;
  onSearchChange: (value: string, composing: boolean) => void;
  onClearSearch: () => void;
  onLayoutChange: (value: string) => void;
  onShuffleRandom: () => void;
  onApplyFilters: (next: CaptureFilters) => void;
}) {
  const composingSearch = useRef(false);
  const mobileQuickViews: ReadonlyArray<{ view: CaptureView; label: string }> = [
    { view: 'all', label: '全部' },
    { view: 'pinned', label: '星标' },
    { view: 'random', label: '随便看看' },
    { view: 'archived', label: '归档' },
    ...(filterState.view === 'trashed' ? [{ view: 'trashed' as const, label: '回收站' }] : []),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-0 flex-1">
          <Search
            size={15}
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-kb-ink-2"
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
              onSearchChange(event.currentTarget.value, false);
            }}
            onChange={event => onSearchChange(event.target.value, composingSearch.current)}
            onKeyDown={event => {
              if (event.key === 'Escape' && !isImeComposing(event) && searchInput) {
                event.stopPropagation();
                onClearSearch();
              }
            }}
            className="kb-glass-chrome h-10 rounded-full pr-9 pl-9.5 text-[13.5px] max-md:text-base text-kb-ink placeholder:text-kb-ink-3 focus-visible:ring-2 focus-visible:ring-kb-ring"
          />
          {searchInput && (
            <IconButton
              size="sm"
              label="清空搜索"
              onClick={onClearSearch}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full"
              icon={<X size={13} aria-hidden />}
            />
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {filterState.view === 'random' && (
            <Button size="sm" variant="secondary" onClick={onShuffleRandom}>
              <Shuffle size={13} aria-hidden />
              换一批
            </Button>
          )}

          <div className="hidden sm:inline-flex">
            <Segmented
              aria-label="布局视图"
              size="sm"
              value={layout}
              onValueChange={onLayoutChange}
              options={[
                { value: 'masonry', label: '瀑布流' },
                { value: 'list', label: '时间流' },
              ]}
            />
          </div>
        </div>
      </div>

      {!compactFilters && (
        <div
          role="tablist"
          aria-label="收集箱视图筛选"
          className="kb-glass-chrome flex items-center gap-0.5 overflow-x-auto rounded-full p-1 md:hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {mobileQuickViews.map(({ view, label }) => {
            const active = filterState.view === view;
            return (
              <button
                key={view}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onApplyFilters({ view, ...(filters.q ? { q: filters.q } : {}) })}
                className={`relative h-8 min-w-[64px] flex-1 shrink-0 cursor-pointer rounded-full border-0 px-3 text-[13px] transition-all pointer-coarse:after:absolute pointer-coarse:after:-inset-1 pointer-coarse:after:content-[''] ${
                  active
                    ? 'bg-(--kb-segment-thumb) font-semibold text-kb-ink shadow-kb-segment'
                    : 'bg-transparent font-medium text-kb-ink-2 hover:text-kb-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}

      {compactFilters && (
        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_VIEWS.map(view => (
            <Button
              key={view}
              size="sm"
              variant="ghost"
              className={
                filterState.view === view
                  ? 'h-7 rounded-full border-0 bg-(--kb-segment-thumb) px-3 font-semibold text-kb-ink shadow-kb-segment hover:bg-(--kb-segment-thumb)'
                  : 'h-7 rounded-full px-3 text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink'
              }
              onClick={() => onApplyFilters({ view, ...(filters.q ? { q: filters.q } : {}) })}
            >
              {captureViewNames[view]}
            </Button>
          ))}
          <span className="mx-1 h-4 w-[0.5px] bg-kb-hairline" aria-hidden />
          {ALL_KINDS.map(kind => (
            <Button
              key={kind}
              size="sm"
              variant="ghost"
              className={
                filterState.kind === kind
                  ? 'h-7 rounded-full border-0 bg-kb-accent-soft px-3 font-semibold text-kb-accent-fg hover:bg-kb-accent-soft'
                  : 'h-7 rounded-full px-3 text-kb-ink-2 hover:bg-kb-well hover:text-kb-ink'
              }
              onClick={() => {
                const next = { ...filters };
                if (filters.kind === kind) delete next.kind;
                else next.kind = kind;
                onApplyFilters(next);
              }}
            >
              {captureKindNames[kind]}
            </Button>
          ))}
        </div>
      )}

      {(filters.kind || filters.tag) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-kb-ink-2">
          <span>当前筛选：</span>
          {filters.kind && (
            <button
              type="button"
              onClick={() => {
                const next = { ...filters };
                delete next.kind;
                onApplyFilters(next);
              }}
              className="inline-flex h-7 cursor-pointer appearance-none items-center gap-1 rounded-full border-0 bg-kb-accent-soft px-3 text-[12px] font-medium text-kb-accent-fg transition-colors hover:bg-kb-accent-soft/80"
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
                onApplyFilters(next);
              }}
              className="inline-flex h-7 cursor-pointer appearance-none items-center gap-1 rounded-full border-0 bg-kb-accent-soft px-3 text-[12px] font-medium text-kb-accent-fg transition-colors hover:bg-kb-accent-soft/80"
            >
              <span>#{filters.tag}</span>
              <X size={11} aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
