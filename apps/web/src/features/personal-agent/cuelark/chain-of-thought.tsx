'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';

import { ChevronDownIcon } from 'lucide-react';
import * as React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { EASE_CUE, enterChildren, motionScale, pop, waapiAnimate } from './motion';
import { TextShimmer } from './text-shimmer';
import { cn } from './utils';

type Status = 'complete' | 'active' | 'pending' | 'recorded' | 'error';

/**
 * The steps an agent takes, on a rail that fills as it goes. Each finished step pops its marker and draws its
 * check, the active one breathes a signal ring, and the rail segment below a finished step fills top to bottom.
 */
type ChainProps = Omit<React.ComponentProps<typeof Collapsible>, 'title'> & {
  title: React.ReactNode;
  active?: boolean;
  actions?: React.ReactNode;
};
function ChainOfThought({ className, title, active, actions, children, ...props }: ChainProps) {
  return (
    <Collapsible data-slot="chain-of-thought" className={cn('grid min-w-0 grid-cols-1 gap-3', className)} {...props}>
      <div className="flex min-w-0 items-center gap-2">
        <CollapsibleTrigger
          data-slot="chain-of-thought-trigger"
          className="group/cot flex min-w-0 items-center gap-2 rounded-md py-1 text-left text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {active && <Spinner data-testid="agent-activity-indicator" />}
          <span role={active ? 'status' : undefined} className="min-w-0 truncate">
            {title}
          </span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-cue group-data-[state=open]/cot:rotate-180" />
        </CollapsibleTrigger>
        {actions}
      </div>
      <CollapsibleContent className="min-w-0">{children}</CollapsibleContent>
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
      {/* Rail: a quiet 0.5px hairline track, with an amber fill that grows when the step completes. */}
      <span
        aria-hidden="true"
        className="absolute top-3 -bottom-3 left-[0.5625rem] w-[0.5px] bg-kb-hairline group-last/step:hidden"
      >
        <span
          data-part="fill"
          className={cn(
            'absolute inset-0 origin-top bg-kb-amber transition-transform duration-500 delay-150 ease-cue motion-reduce:transition-none',
            status === 'complete' ? 'scale-y-100' : 'scale-y-0',
          )}
        />
      </span>
      <span className="relative z-10 mt-0.5 grid size-5 place-items-center">
        <span
          data-part="marker"
          className={cn(
            'relative grid size-5 place-items-center rounded-full border text-[0.625rem] transition-colors duration-200 [&_svg]:size-3',
            status === 'complete' && 'border-kb-ink bg-kb-ink text-kb-on-primary',
            status === 'active' && 'border-kb-amber bg-kb-canvas text-kb-ink',
            status === 'error' && 'border-kb-danger/60 bg-kb-danger-tint text-kb-danger',
            (status === 'pending' || status === 'recorded') &&
              'border-dashed border-kb-hairline bg-kb-canvas text-kb-ink-2',
          )}
        >
          {status === 'complete' ? (
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.4}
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
