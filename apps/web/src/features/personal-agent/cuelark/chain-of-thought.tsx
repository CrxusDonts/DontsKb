'use client';

import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { EASE_CUE, enterChildren, motionScale, pop, waapiAnimate } from './motion';
import { TextShimmer } from './text-shimmer';
import { cn } from './utils';

type Status = 'complete' | 'active' | 'pending' | 'recorded' | 'error';

/**
 * The steps an agent takes, on a borderless rail that fills as it goes. Each finished step pops its marker and draws
 * its check, the active one breathes a signal ring, and the header keeps a live count and a razor-thin 1px progress line.
 */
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
                className="relative inline-flex size-2 shrink-0 items-center justify-center"
              >
                <span className="absolute inset-0 animate-ping rounded-full bg-kb-amber/55 motion-reduce:hidden" />
                <span className="relative size-1.5 rounded-full bg-kb-amber" />
              </span>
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
                'absolute inset-0 origin-left transition-transform duration-500 ease-cue motion-reduce:transition-none',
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
  const ref = React.useRef<HTMLLIElement>(null);
  const prev = React.useRef<Status | null>(null);
  const breathe = React.useRef<Animation | null>(null);

  React.useLayoutEffect(() => {
    const li = ref.current;
    if (!li) return;
    const s = motionScale(li);
    const marker = li.querySelector<HTMLElement>('[data-part="marker"]');
    const check = li.querySelector<SVGPathElement>('[data-part="check"]');
    const first = prev.current === null;
    const was = prev.current;
    prev.current = status;

    // The active marker breathes a signal ring drawn as its own box-shadow, so it can never drift off-center.
    breathe.current?.cancel();
    breathe.current = null;
    if (marker && status === 'active' && s) {
      breathe.current = waapiAnimate(
        marker,
        [
          { boxShadow: '0 0 0 0px color-mix(in oklch, var(--signal) 45%, transparent)' },
          { boxShadow: '0 0 0 7px color-mix(in oklch, var(--signal) 0%, transparent)' },
        ],
        { duration: 1400, easing: 'ease-out', iterations: Number.POSITIVE_INFINITY },
        s,
      );
    }

    if (!s) return;
    if (first) {
      waapiAnimate(li, [{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: EASE_CUE }, s);
    }
    if (status === 'complete' && (was === 'active' || was === 'pending')) {
      if (marker) pop(marker, 0.6);
      if (check) {
        waapiAnimate(
          check,
          [{ strokeDashoffset: 14 }, { strokeDashoffset: 0 }],
          { duration: 350, delay: 80, easing: EASE_CUE, fill: 'backwards' },
          s,
        );
      }
    }
  }, [status]);

  // Detail (search results, files) can arrive after the step: stagger it in the first time it appears.
  React.useLayoutEffect(() => {
    const detail = ref.current?.querySelector<HTMLElement>('[data-part="detail"]');
    const inner = detail?.firstElementChild;
    if (!detail || !inner || detail.dataset.shown !== undefined || !motionScale(detail)) return;
    detail.dataset.shown = '';
    waapiAnimate(detail, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: EASE_CUE });
    enterChildren(
      inner.children.length ? inner.children : [inner],
      { opacity: 0, y: 4, scale: 0.96 },
      { stagger: 0.05, duration: 0.3, delay: 0.1 },
    );
  }, [children]);

  React.useEffect(() => () => void breathe.current?.cancel(), []);

  return (
    <li
      ref={ref}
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
            'absolute inset-0 origin-top bg-kb-amber/45 transition-transform duration-500 delay-150 ease-cue motion-reduce:transition-none',
            status === 'complete' ? 'scale-y-100' : 'scale-y-0',
          )}
        />
      </span>
      <span className="relative z-10 mt-1 grid size-5 place-items-center">
        <span
          data-part="marker"
          className={cn(
            'relative grid size-4 place-items-center rounded-full border text-[0.625rem] transition-colors duration-200 [&_svg]:size-2.5',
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
              <path data-part="check" d="M3.5 8.5l3 3 6-7" strokeDasharray={14} strokeDashoffset={0} />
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
              'min-w-0 break-words [overflow-wrap:anywhere] text-sm transition-colors duration-300',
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
