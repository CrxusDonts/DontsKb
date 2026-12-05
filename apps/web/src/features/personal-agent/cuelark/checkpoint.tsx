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
    <div data-slot="checkpoint-wrapper" className={cn('flex w-full min-w-0 flex-col gap-1', className)} {...props}>
      <div
        data-slot="checkpoint"
        role="separator"
        className="flex w-full min-w-0 items-center text-xs text-kb-ink-2"
      >
        <div
          data-slot="checkpoint-pill"
          className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[12px] border-[0.5px] border-kb-hairline bg-kb-well/40 px-3 py-2 sm:flex-nowrap"
        >
          <BookmarkIcon aria-hidden="true" className="size-3.5 shrink-0 text-kb-amber" />
          <span
            title={typeof label === 'string' ? label : undefined}
            className="min-w-0 flex-1 truncate font-medium text-kb-ink"
          >
            {label}
          </span>
          {time ? <span className="kb-tabular shrink-0 font-mono text-[11px] text-kb-ink-3">{time}</span> : null}
          <div className="flex shrink-0 items-center gap-0.5">
            {onInspect ? (
              <button
                type="button"
                onClick={onInspect}
                className="relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 font-medium text-kb-ink-2 outline-none transition-colors after:absolute after:-inset-y-1.5 after:inset-x-0 hover:bg-kb-well hover:text-kb-ink focus-visible:ring-[3px] focus-visible:ring-kb-ring"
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
                className="relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 font-medium text-kb-ink outline-none transition-colors after:absolute after:-inset-y-1.5 after:inset-x-0 hover:bg-kb-well focus-visible:ring-[3px] focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcwIcon aria-hidden="true" className={cn('size-3', restoring && 'animate-spin')} />
                {restored ? '已恢复改前' : restoring ? '恢复中…' : restoreLabel}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {error ? (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
