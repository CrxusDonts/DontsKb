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
import { type CaptureApi, type CaptureKind, type CaptureView, captureKeys, useCaptureApi } from '../capture-api';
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
    queryKey: captureKeys.stats,
    queryFn: ({ signal }) => api.getStats(signal),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const tagsQuery = useQuery({
    queryKey: captureKeys.tags,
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
    <div className="flex flex-col gap-5 px-2.5 py-2" aria-label="收集箱导航">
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
              className={`flex h-8 w-full cursor-pointer appearance-none items-center gap-2.5 rounded-kb-control border-0 px-2.5 text-left text-[13px] transition-colors ${
                selectedView
                  ? 'bg-kb-tint font-medium text-kb-tint-fg'
                  : 'bg-transparent text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg'
              }`}
            >
              <Icon size={15} className="shrink-0 opacity-85" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {count !== undefined && count > 0 && (
                <span className="shrink-0 text-[11.5px] font-normal tabular-nums text-kb-fg-faint">
                  {count > 999 ? '999+' : count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <section aria-label="按类型筛选" className="grid gap-1.5">
        <div className="px-2 text-[11px] font-medium tracking-wider text-kb-fg-faint">类型</div>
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
                className={`flex h-7 cursor-pointer appearance-none items-center gap-1.5 rounded-kb-control border border-solid px-2 text-[12px] transition-colors ${
                  active
                    ? 'border-kb-primary/35 bg-kb-tint font-medium text-kb-tint-fg'
                    : 'border-transparent bg-transparent text-kb-fg-muted hover:bg-kb-subtle hover:text-kb-fg'
                }`}
              >
                <Icon size={13} className="shrink-0 opacity-80" aria-hidden />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-label="标签筛选" className="grid gap-1.5">
        <div className="flex items-center justify-between px-2 text-[11px] font-medium tracking-wider text-kb-fg-faint">
          <span>标签</span>
          {filters.tag && (
            <button
              type="button"
              onClick={() => {
                const { tag: _dropped, ...rest } = filters;
                applyFilter(rest);
              }}
              className="cursor-pointer appearance-none border-0 bg-transparent p-0 text-[11px] font-normal text-kb-primary hover:underline"
            >
              清除
            </button>
          )}
        </div>
        {tags.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-1 p-0 px-1">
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
                    className={`inline-flex max-w-full cursor-pointer appearance-none items-center gap-1 rounded-full border border-solid px-2 py-0.5 text-[11.5px] transition-colors ${
                      active
                        ? 'border-kb-primary/35 bg-kb-tint font-medium text-kb-tint-fg'
                        : 'border-kb-line bg-kb-surface text-kb-fg-muted hover:border-kb-line-strong hover:text-kb-fg'
                    }`}
                  >
                    <Hash size={10} className="shrink-0 opacity-70" aria-hidden />
                    <span className="truncate">{tag.name}</span>
                    <span className="shrink-0 text-[10.5px] tabular-nums opacity-65">{tag.count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2 text-[12px] leading-relaxed text-kb-fg-faint">给卡片打上 #标签，就会出现在这里</p>
        )}
      </section>
    </div>
  );
}
