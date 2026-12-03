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
      <div
        data-slot="checkpoint"
        role="separator"
        className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground"
      >
        <span aria-hidden="true" className="cue-dash-b h-px flex-1" />
        <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 rounded-full border border-border bg-card py-1 ps-2.5 pe-1.5 shadow-control">
          <BookmarkIcon aria-hidden="true" className="size-3 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 truncate font-medium text-foreground">{label}</span>
          {time ? <span className="shrink-0 font-mono text-[11px]">{time}</span> : null}
          {onInspect ? (
            <button
              type="button"
              onClick={onInspect}
              className="relative ms-1 inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 font-medium text-muted-foreground outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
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
              className="relative ms-0.5 inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 font-medium text-foreground outline-none transition-colors after:absolute after:-inset-y-2 after:inset-x-0 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcwIcon aria-hidden="true" className={cn('size-3', restoring && 'animate-spin')} />
              {restored ? '已恢复改前' : restoring ? '恢复中…' : restoreLabel}
            </button>
          ) : null}
        </span>
        <span aria-hidden="true" className="cue-dash-b h-px flex-1" />
      </div>
      {error ? (
        <p role="alert" className="m-0 text-center text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
