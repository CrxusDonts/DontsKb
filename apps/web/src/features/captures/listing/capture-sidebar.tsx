import { useQuery } from '@tanstack/react-query';
import {
  Archive,
  Hash,
  Image as ImageIcon,
  Inbox,
  Link2,
  Quote,
  Shuffle,
  Star,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { useContext } from 'react';
import { queryKeys } from '../../../app/query-keys';
import { type CaptureApi, type CaptureKind, type CaptureView, useCaptureApi } from '../capture-api';
import { CaptureFilterNavigationContext, type CaptureFilterState, captureKindNames } from './capture-filter-model';

const VIEW_ITEMS: { view: CaptureView; label: string; icon: typeof Inbox }[] = [
  { view: 'all', label: '全部收藏', icon: Inbox },
  { view: 'pinned', label: '星标置顶', icon: Star },
  { view: 'random', label: '随便看看', icon: Shuffle },
  { view: 'archived', label: '已归档', icon: Archive },
  { view: 'trashed', label: '收集回收站', icon: Trash2 },
];

const KIND_ITEMS: { kind: CaptureKind; label: string; icon: typeof StickyNote }[] = [
  { kind: 'note', label: captureKindNames.note, icon: StickyNote },
  { kind: 'link', label: captureKindNames.link, icon: Link2 },
  { kind: 'quote', label: captureKindNames.quote, icon: Quote },
  { kind: 'image', label: captureKindNames.image, icon: ImageIcon },
];

export function CaptureSidebar({
  api: override,
  filters,
  onFiltersChange,
}: {
  api?: CaptureApi | undefined;
  filters: CaptureFilterState;
  onFiltersChange: (next: CaptureFilterState) => void | Promise<void>;
}) {
  const api = useCaptureApi(override);
  const controller = useContext(CaptureFilterNavigationContext);

  const statsQuery = useQuery({
    queryKey: queryKeys.captures.stats,
    queryFn: ({ signal }) => api.getStats(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const tagsQuery = useQuery({
    queryKey: queryKeys.captures.tags,
    queryFn: ({ signal }) => api.listTags(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const stats = statsQuery.data;
  const tags = tagsQuery.data ?? [];

  function statCountForView(view: CaptureView): number | undefined {
    if (!stats) return undefined;
    switch (view) {
      case 'all':
        return stats.total;
      case 'pinned':
        return stats.pinned;
      case 'archived':
        return stats.archived;
      case 'trashed':
        return stats.trashed;
      case 'random':
        return undefined;
    }
  }

  function applyFilter(next: CaptureFilterState) {
    if (controller?.frozen) return;
    void onFiltersChange(next);
  }

  return (
    <div className="flex flex-col gap-5 px-2 py-1.5" aria-label="收集箱导航">
      <section className="grid gap-1">
        <div className="px-2.5 py-0.5 text-[12px] font-medium text-kb-ink-3">视图筛选</div>
        <nav aria-label="视图切换" className="grid gap-0.5">
          {VIEW_ITEMS.map(item => {
            const Icon = item.icon;
            const selectedView = filters.view === item.view;
            const count = statCountForView(item.view);
            return (
              <button
                key={item.view}
                type="button"
                aria-current={selectedView ? 'page' : undefined}
                disabled={controller?.frozen}
                onClick={() => applyFilter({ view: item.view, ...(filters.q ? { q: filters.q } : {}) })}
                className={`relative flex min-h-[34px] w-full cursor-pointer appearance-none items-center gap-2.5 rounded-full border-0 px-3 py-1.5 text-left text-[13.5px] transition-colors ${
                  selectedView
                    ? 'bg-kb-well font-semibold text-kb-ink'
                    : 'bg-transparent text-kb-ink-2 hover:bg-kb-well/60 hover:text-kb-ink'
                }`}
              >
                <Icon
                  size={15}
                  className={`shrink-0 ${selectedView ? 'text-kb-amber' : 'text-kb-ink-2'}`}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {count !== undefined && count > 0 && (
                  <span className="kb-tabular shrink-0 text-[12px] font-normal text-kb-ink-3">
                    {count > 999 ? '999+' : count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </section>

      <section aria-label="按类型筛选" className="grid gap-1.5">
        <div className="px-2.5 py-0.5 text-[12px] font-medium text-kb-ink-3">类型</div>
        <div className="grid grid-cols-2 gap-1.5 px-0.5">
          {KIND_ITEMS.map(item => {
            const Icon = item.icon;
            const active = filters.kind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                aria-pressed={active}
                disabled={controller?.frozen}
                onClick={() => {
                  const { kind: _dropped, ...rest } = filters;
                  applyFilter(active ? rest : { ...filters, kind: item.kind });
                }}
                className={`flex h-7 cursor-pointer appearance-none items-center gap-1.5 rounded-full border-0 px-2.5 text-[12px] transition-all ${
                  active
                    ? 'bg-(--kb-segment-thumb) font-semibold text-kb-ink shadow-kb-segment'
                    : 'bg-kb-well text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink'
                }`}
              >
                <Icon size={13} className={`shrink-0 ${active ? 'text-kb-amber' : 'text-kb-ink-2'}`} aria-hidden />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="标签筛选" className="grid gap-1.5">
        <div className="flex items-center justify-between px-2.5 py-0.5 text-[12px] font-medium text-kb-ink-3">
          <span>标签</span>
          {filters.tag && (
            <button
              type="button"
              onClick={() => {
                const { tag: _dropped, ...rest } = filters;
                applyFilter(rest);
              }}
              className="cursor-pointer appearance-none rounded-full border-0 bg-transparent px-2 py-0.5 text-[11.5px] font-medium text-kb-amber hover:bg-kb-accent-soft"
            >
              清除
            </button>
          )}
        </div>
        {tags.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 px-0.5 p-0">
            {tags.map(tag => {
              const active = filters.tag === tag.name;
              return (
                <li key={tag.name} className="max-w-full">
                  <button
                    type="button"
                    aria-pressed={active}
                    disabled={controller?.frozen}
                    onClick={() => {
                      const { tag: _dropped, ...rest } = filters;
                      applyFilter(active ? rest : { ...filters, tag: tag.name });
                    }}
                    className={`inline-flex h-7 max-w-full cursor-pointer appearance-none items-center gap-1 rounded-full border-0 px-2.5 text-[12px] transition-all ${
                      active
                        ? 'bg-kb-accent-soft font-semibold text-kb-accent-fg'
                        : 'bg-kb-well text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink'
                    }`}
                  >
                    <Hash size={11} className={`shrink-0 ${active ? 'text-kb-amber' : 'text-kb-ink-3'}`} aria-hidden />
                    <span className="min-w-0 truncate">{tag.name}</span>
                    <span
                      className={`kb-tabular shrink-0 text-[11px] ${active ? 'text-kb-accent-fg/80' : 'text-kb-ink-3'}`}
                    >
                      {tag.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-0 px-2.5 text-[12px] leading-relaxed text-kb-ink-3">给卡片打上 #标签，就会出现在这里</p>
        )}
      </section>
    </div>
  );
}
