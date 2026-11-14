import { isImeComposing } from '../../../ui/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Trash2 } from 'lucide-react';
import { useContext, type KeyboardEvent } from 'react';
import { type CaptureApi, useCaptureApi } from '../capture-api';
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
  const counts = useCaptureCounts(useCaptureApi(override));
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
