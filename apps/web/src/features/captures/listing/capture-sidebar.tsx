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
    <div className="flex flex-col gap-4 px-2 py-1.5" aria-label="收集箱导航">
      <section className="grid gap-0.5">
        <div className="px-2 py-1 text-[11.5px] font-medium text-kb-fg-faint">视图筛选</div>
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
                className={`relative flex min-h-[32px] w-full cursor-pointer appearance-none items-center gap-2 rounded-kb-control border-0 px-2.5 py-1 text-left text-[13px] transition-all ${
                  selectedView
                    ? 'bg-kb-surface font-medium text-kb-fg shadow-kb-card'
                    : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg'
                }`}
              >
                <Icon size={14} className={`shrink-0 ${selectedView ? 'text-kb-fg' : 'opacity-75'}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {count !== undefined && count > 0 && (
                  <span className="shrink-0 font-kb-mono text-[11px] font-normal tabular-nums text-kb-fg-faint">
                    {count > 999 ? '999+' : count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </section>

      <section aria-label="按类型筛选" className="grid gap-1">
        <div className="px-2 py-0.5 text-[11.5px] font-medium text-kb-fg-faint">类型</div>
        <div className="grid grid-cols-2 gap-1">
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
                className={`flex h-7 cursor-pointer appearance-none items-center gap-1.5 rounded-full border-0 px-2.5 text-[12px] transition-colors ${
                  active
                    ? 'bg-kb-primary font-medium text-kb-on-primary shadow-xs'
                    : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg'
                }`}
              >
                <Icon size={13} className={`shrink-0 ${active ? 'text-kb-on-primary' : 'opacity-80'}`} aria-hidden />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="标签筛选" className="grid gap-0.5">
        <div className="flex items-center justify-between px-2 py-1 text-[11.5px] font-medium text-kb-fg-faint">
          <span>标签</span>
          {filters.tag && (
            <button
              type="button"
              onClick={() => {
                const { tag: _dropped, ...rest } = filters;
                applyFilter(rest);
              }}
              className="cursor-pointer appearance-none rounded-xs border-0 bg-transparent px-1 py-0.5 text-[11.5px] font-normal text-kb-primary hover:bg-kb-tint"
            >
              清除
            </button>
          )}
        </div>
        {tags.length > 0 ? (
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {tags.map(tag => {
              const active = filters.tag === tag.name;
              return (
                <li key={tag.name}>
                  <button
                    type="button"
                    aria-pressed={active}
                    disabled={controller?.frozen}
                    onClick={() => {
                      const { tag: _dropped, ...rest } = filters;
                      applyFilter(active ? rest : { ...filters, tag: tag.name });
                    }}
                    className={`flex min-h-[30px] w-full cursor-pointer appearance-none items-center gap-1.5 rounded-kb-control border-0 px-2.5 py-1 text-left text-[13px] transition-colors ${
                      active
                        ? 'bg-kb-primary font-medium text-kb-on-primary shadow-xs'
                        : 'bg-transparent text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg'
                    }`}
                  >
                    <Hash
                      size={12}
                      className={`shrink-0 ${active ? 'text-kb-on-primary' : 'opacity-70'}`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                    <span
                      className={`shrink-0 font-kb-mono text-[11px] tabular-nums ${
                        active ? 'text-kb-on-primary/80' : 'text-kb-fg-faint'
                      }`}
                    >
                      {tag.count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="m-0 px-2 text-[12px] leading-relaxed text-kb-fg-faint">给卡片打上 #标签，就会出现在这里</p>
        )}
      </section>
    </div>
  );
}
