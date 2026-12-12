'use client';

import { ChevronDownIcon } from 'lucide-react';
import type * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { TextShimmer } from './text-shimmer';
import { cn } from './utils';

type Status = 'complete' | 'active' | 'pending' | 'recorded' | 'error';

type ChainProps = Omit<React.ComponentProps<typeof Collapsible>, 'title'> & {
  title: React.ReactNode;
  active?: boolean;
  /** Compact right-aligned count / duration metadata (e.g. `2/4 · 6.2s`). */
  meta?: React.ReactNode;
  /** Progress ratio in `[0, 1]` driving Cuelark's 1px horizontal header rail when open or active. */
  progress?: number | undefined;
  /** Semantic tone of the 1px horizontal progress rail. */
  progressTone?: 'amber' | 'danger' | 'muted' | undefined;
  actions?: React.ReactNode;
};
function ChainOfThought({
  className,
  title,
  active,
  meta,
  progress,
  progressTone = 'amber',
  actions,
  children,
  ...props
}: ChainProps) {
  const clampedProgress =
    typeof progress === 'number' && Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : undefined;
  const showProgressRail = clampedProgress !== undefined && (Boolean(props.open) || Boolean(active));

  return (
    <Collapsible data-slot="chain-of-thought" className={cn('grid min-w-0 grid-cols-1 gap-2.5', className)} {...props}>
      <div className="grid min-w-0 grid-cols-1 gap-1.5">
        <div className="relative flex min-w-0 items-center gap-2">
          <CollapsibleTrigger
            data-slot="chain-of-thought-trigger"
            className="group/cot flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-1 text-left text-sm font-medium text-kb-ink outline-none after:absolute after:inset-0 after:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {active && (
              <span
                data-testid="agent-activity-indicator"
                aria-hidden="true"
                className="inline-flex size-1.5 shrink-0 rounded-full bg-kb-amber"
              />
            )}
            <span role={active ? 'status' : undefined} className="min-w-0 truncate">
              {title}
            </span>
          </CollapsibleTrigger>
          {meta != null && (
            <span className="kb-tabular pointer-events-none relative z-10 shrink-0 font-mono text-xs font-normal text-kb-ink-2">
              {meta}
            </span>
          )}
          {actions && <div className="relative z-10 flex shrink-0 items-center gap-1">{actions}</div>}
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              'pointer-events-none relative z-10 size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-cue',
              props.open && 'rotate-180',
            )}
          />
        </div>
        {showProgressRail && (
          <span
            aria-hidden="true"
            data-part="progress-rail"
            className="relative block h-px w-full overflow-hidden bg-kb-hairline/80"
          >
            <span
              data-part="progress-fill"
              className={cn(
                'absolute inset-0 origin-left transition-transform duration-(--kb-dur-overlay) ease-cue motion-reduce:transition-none',
                progressTone === 'danger'
                  ? 'bg-kb-danger/70'
                  : progressTone === 'muted'
                    ? 'bg-kb-ink-3/60'
                    : 'bg-kb-amber',
              )}
              style={{ transform: `scaleX(${clampedProgress})` }}
            />
          </span>
        )}
      </div>
      <CollapsibleContent className="min-w-0 animate-none overflow-visible">{children}</CollapsibleContent>
    </Collapsible>
  );
}

type StepProps = Omit<React.ComponentProps<'li'>, 'title'> & {
  status?: Status;
  label?: React.ReactNode;
  icon?: React.ReactNode;
};

function ChainOfThoughtStep({ status = 'complete', label, icon, className, children, ...props }: StepProps) {
  return (
    <li
      data-slot="chain-of-thought-step"
      data-status={status}
      className={cn(
        'group/step relative grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0',
        className,
      )}
      {...props}
    >
      {/* Rail: a quiet 0.5px hairline track, with a subtle amber tint that grows when the step completes. */}
      <span
        aria-hidden="true"
        className="absolute top-3.5 -bottom-3 left-[0.5625rem] w-[0.5px] bg-kb-hairline group-last/step:hidden"
      >
        <span
          data-part="fill"
          className={cn(
            'absolute inset-0 origin-top bg-kb-amber/45 transition-transform duration-(--kb-dur-overlay) ease-cue motion-reduce:transition-none',
            status === 'complete' ? 'scale-y-100' : 'scale-y-0',
          )}
        />
      </span>
      <span className="relative z-10 mt-1 grid size-5 place-items-center">
        <span
          data-part="marker"
          className={cn(
            'relative grid size-4 place-items-center rounded-full border text-[0.625rem] transition-colors duration-(--kb-dur-fast) [&_svg]:size-2.5',
            status === 'complete' && 'border-kb-hairline bg-kb-well/65 text-kb-ink-2',
            status === 'active' && 'border-kb-amber bg-kb-canvas text-kb-amber',
            status === 'error' && 'border-kb-danger/60 bg-kb-danger-tint text-kb-danger',
            (status === 'pending' || status === 'recorded') &&
              'border-dashed border-kb-hairline bg-transparent text-kb-ink-3',
          )}
        >
          {status === 'complete' ? (
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path data-part="check" d="M3.5 8.5l3 3 6-7" />
            </svg>
          ) : status === 'active' ? (
            <span className="size-1.5 rounded-full bg-signal" />
          ) : status === 'error' ? (
            <span className="size-1.5 rounded-full bg-destructive" />
          ) : (
            icon
          )}
        </span>
      </span>
      <div className="grid min-w-0 grid-cols-1 gap-2">
        {label != null && (
          <span
            className={cn(
              'min-w-0 break-words [overflow-wrap:anywhere] text-sm transition-colors duration-(--kb-dur-fast)',
              status === 'pending' && 'text-muted-foreground',
            )}
          >
            {status === 'active' ? <TextShimmer>{label}</TextShimmer> : label}
            <span className="sr-only">
              {status === 'complete'
                ? '（完成）'
                : status === 'active'
                  ? '（进行中）'
                  : status === 'error'
                    ? '（失败）'
                    : status === 'pending'
                      ? '（等待）'
                      : ''}
            </span>
          </span>
        )}
        {children && (
          <div data-part="detail" className="min-w-0 text-sm text-muted-foreground">
            {children}
          </div>
        )}
      </div>
    </li>
  );
}

export { ChainOfThought, ChainOfThoughtStep };
