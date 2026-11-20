import { isImeComposing } from '../../../ui/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useContext, useState, type KeyboardEvent } from 'react';
import { type CaptureApi, captureKeys, useCaptureApi } from '../capture-api';
import {
  type CaptureFilterState,
  CaptureFilterNavigationContext,
  captureKindNames,
  captureSourceNames,
  captureStateNames,
} from './capture-filter-model';
import { useCaptureCounts } from './use-capture-counts';

function FilterChips({
  name,
  options,
  value,
  onChange,
  disabled,
}: {
  name: string;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const entries = Object.entries({ '': '全部', ...options });
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (isImeComposing(event)) return;
    const direction =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? entries.length - 1
          : (index + direction + entries.length) % entries.length;
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=radio]');
    buttons?.[next]?.focus();
    onChange(entries[next]![0]);
  };
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-[5px] px-2 py-1">
      {entries.map(([key, label], index) => (
        <Button
          key={key}
          disabled={disabled}
          role="radio"
          aria-checked={value === key}
          tabIndex={value === key ? 0 : -1}
          size="sm"
          variant="ghost"
          className={cn(
            'h-auto min-h-[22px] px-[9px] py-0.5 text-[11.5px] font-normal',
            value === key
              ? 'bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover'
              : 'bg-white/55 hover:bg-white/85 [[data-theme=dark]_&]:bg-white/5',
          )}
          onKeyDown={event => move(event, index)}
          onClick={() => onChange(key)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
export function InboxSidebar({
  filters,
  onFiltersChange,
  api: override,
}: {
  filters: CaptureFilterState;
  onFiltersChange: (filters: CaptureFilterState) => void | Promise<void>;
  api?: CaptureApi | undefined;
}) {
  const disabled = useContext(CaptureFilterNavigationContext)?.frozen ?? false;
  const api = useCaptureApi(override);
  const counts = useCaptureCounts(api);
  const [showAllTags, setShowAllTags] = useState(false);
  const tagList = useQuery({
    queryKey: captureKeys.tags,
    queryFn: ({ signal }) => api.listTags!(signal),
    enabled: Boolean(api.listTags),
    refetchOnWindowFocus: false,
    staleTime: 15_000,
  });
  const tags = Array.isArray(tagList.data) ? tagList.data : [];
  const visibleTags = showAllTags ? tags : tags.slice(0, 12);
  const change = (patch: Partial<CaptureFilterState>) => {
    void onFiltersChange({ ...filters, ...patch });
  };
  return (
    <nav aria-label="收集箱筛选" className="flex min-h-full flex-col">
      {Object.entries(captureStateNames).map(([state, label]) => (
        <Button
          key={state}
          variant="ghost"
          disabled={disabled}
          aria-label={`${label}${counts[state as keyof typeof counts] === undefined ? '' : ` ${counts[state as keyof typeof counts]}`}`}
          aria-current={!filters.trashed && filters.state === state ? 'page' : undefined}
          className={cn(
            'h-8 w-full justify-start rounded-[9px] px-2.5 font-normal',
            !filters.trashed &&
              filters.state === state &&
              'bg-white/88 font-semibold hover:bg-white/88 [[data-theme=dark]_&]:bg-white/10',
          )}
          onClick={() => change({ state: state as CaptureFilterState['state'], trashed: false })}
        >
          <span>{label}</span>
          {counts[state as keyof typeof counts] !== undefined && (
            <span className="ml-auto text-[11.5px] font-normal text-kb-fg-muted">
              {' '}
              {counts[state as keyof typeof counts]}
            </span>
          )}
        </Button>
      ))}
      <div className="px-2.5 pt-1.5 pb-0.5 text-[11.5px] text-kb-fg-muted">种类</div>
      <FilterChips
        disabled={disabled}
        name="按种类筛选"
        options={captureKindNames}
        value={filters.kind ?? ''}
        onChange={kind => {
          const { kind: _kind, ...rest } = filters;
          void onFiltersChange(kind ? { ...rest, kind: kind as NonNullable<CaptureFilterState['kind']> } : rest);
        }}
      />
      <div className="px-2.5 pt-1.5 pb-0.5 text-[11.5px] text-kb-fg-muted">来源</div>
      <FilterChips
        disabled={disabled}
        name="按来源筛选"
        options={captureSourceNames}
        value={filters.source ?? ''}
        onChange={source => {
          const { source: _source, ...rest } = filters;
          void onFiltersChange(
            source ? { ...rest, source: source as NonNullable<CaptureFilterState['source']> } : rest,
          );
        }}
      />
      {(visibleTags.length > 0 || filters.tag) && (
        <>
          <div className="px-2.5 pt-1.5 pb-0.5 text-[11.5px] text-kb-fg-muted">标签</div>
          <div role="group" aria-label="按标签筛选" className="flex flex-wrap gap-[5px] px-2 py-1">
            {filters.tag && !visibleTags.some(item => item.name.toLocaleLowerCase() === filters.tag?.toLocaleLowerCase()) && (
              <Button
                disabled={disabled}
                size="sm"
                variant="ghost"
                aria-pressed="true"
                className="h-auto min-h-[22px] rounded-full bg-kb-primary px-[9px] py-0.5 text-[11.5px] font-normal text-kb-on-primary hover:bg-kb-primary-hover"
                onClick={() => {
                  const { tag: _tag, ...rest } = filters;
                  void onFiltersChange(rest);
                }}
              >
                #{filters.tag}
              </Button>
            )}
            {visibleTags.map(item => {
              const active = filters.tag?.toLocaleLowerCase() === item.name.toLocaleLowerCase();
              return (
                <Button
                  key={item.name}
                  disabled={disabled}
                  size="sm"
                  variant="ghost"
                  aria-pressed={active}
                  className={cn(
                    'h-auto min-h-[22px] gap-1 rounded-full px-[9px] py-0.5 text-[11.5px] font-normal',
                    active
                      ? 'bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover'
                      : 'bg-white/55 hover:bg-white/85 [[data-theme=dark]_&]:bg-white/5',
                  )}
                  onClick={() => {
                    const { tag: _tag, ...rest } = filters;
                    void onFiltersChange(active ? rest : { ...rest, tag: item.name });
                  }}
                >
                  <span>#{item.name}</span>
                  <span className={active ? 'opacity-80' : 'text-kb-fg-faint'}>{item.count}</span>
                </Button>
              );
            })}
            {tags.length > 12 && (
              <Button
                disabled={disabled}
                size="sm"
                variant="ghost"
                className="h-auto min-h-[22px] rounded-full px-2 py-0.5 text-[11px] font-normal text-kb-fg-muted"
                onClick={() => setShowAllTags(value => !value)}
              >
                {showAllTags ? '收起' : `展开全部 (${tags.length})`}
              </Button>
            )}
          </div>
        </>
      )}
      <Button
        variant="ghost"
        disabled={disabled}
        aria-current={filters.trashed ? 'page' : undefined}
        className={cn(
          'mt-3 h-8 justify-start rounded-[9px] px-2.5 font-normal text-kb-fg-muted',
          filters.trashed && 'bg-white/88 font-semibold [[data-theme=dark]_&]:bg-white/10',
        )}
        onClick={() => change({ trashed: true })}
      >
        <Trash2 aria-hidden="true" />
        收集回收站
      </Button>
    </nav>
  );
}
