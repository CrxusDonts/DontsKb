import { BookmarkIcon, EyeIcon, RotateCcwIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from './utils';

export interface CheckpointProps extends Omit<React.ComponentProps<'div'>, 'children'> {
  label?: React.ReactNode;
  time?: React.ReactNode;
  onInspect?: () => void;
  onRestore?: () => void;
  inspectLabel?: string;
  restoreLabel?: string;
  restoring?: boolean;
  restored?: boolean;
  error?: string | null;
}

export function Checkpoint({
  label = '检查点',
  time,
  onInspect,
  onRestore,
  inspectLabel = '查看变更',
  restoreLabel = '恢复改前',
  restoring = false,
  restored = false,
  error,
  className,
  ...props
}: CheckpointProps) {
  return (
    <div data-slot="checkpoint-wrapper" className={cn('my-2.5 flex flex-col gap-1', className)} {...props}>
      <div data-slot="checkpoint" role="separator" className="flex min-w-0 items-center gap-3 text-xs text-kb-ink-2">
        <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
        <span
          data-slot="checkpoint-pill"
          className="kb-glass-chrome inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 rounded-kb-tile py-1 ps-3 pe-2 sm:flex-nowrap sm:rounded-full"
        >
          <BookmarkIcon aria-hidden="true" className="size-3 shrink-0 text-kb-amber" />
          <span
            title={typeof label === 'string' ? label : undefined}
            className="min-w-0 truncate font-medium text-kb-ink"
          >
            {label}
          </span>
          {time ? <span className="kb-tabular shrink-0 font-mono text-[11px] text-kb-ink-2">{time}</span> : null}
          {onInspect ? (
            <button
              type="button"
              onClick={onInspect}
              className="relative ms-1 inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 font-medium text-kb-ink-2 outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring"
            >
              <EyeIcon aria-hidden="true" className="size-3" />
              {inspectLabel}
            </button>
          ) : null}
          {onRestore ? (
            <button
              type="button"
              onClick={onRestore}
              disabled={restoring || restored}
              className="relative ms-0.5 inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 font-medium text-kb-ink outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-kb-well focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcwIcon aria-hidden="true" className={cn('size-3', restoring && 'animate-spin')} />
              {restored ? '已恢复改前' : restoring ? '恢复中…' : restoreLabel}
            </button>
          ) : null}
        </span>
        <span aria-hidden="true" className="h-[0.5px] flex-1 bg-kb-hairline" />
      </div>
      {error ? (
        <p role="alert" className="m-0 text-center text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
