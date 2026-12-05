'use client';

import { AlertCircleIcon, BanIcon, BotIcon, CheckIcon, ChevronDownIcon, ClockIcon } from 'lucide-react';
import * as React from 'react';

import { Collapsible, CollapsibleContent } from './collapsible';
import { flash, pop, useMergedRef } from './motion';
import { TextShimmer } from './text-shimmer';
import { cn } from './utils';

type SubagentStatus = 'running' | 'done' | 'error' | 'cancelled';

type SubagentProps = Omit<React.ComponentProps<typeof Collapsible>, 'title' | 'children'> & {
  name: string;
  /** What it was asked to do. */
  task: React.ReactNode;
  taskTitle?: string | undefined;
  status?: SubagentStatus | undefined;
  statusLabel?: string | undefined;
  /** True when backend failed with errorCode === 'timeout'. */
  isTimeout?: boolean | undefined;
  /** Latest activity line while running (rendered with TextShimmer). */
  activity?: string | undefined;
  /** Compact summary or diagnostic preview line when not running. */
  preview?: React.ReactNode | undefined;
  /** Tabular metrics such as iteration count and elapsed duration. */
  metrics?: React.ReactNode | undefined;
  /** Action controls (e.g. 单停 / 重试) isolated above card click target. */
  actions?: React.ReactNode | undefined;
  selected?: boolean | undefined;
  triggerAriaLabel?: string | undefined;
  /** When set, clicking the primary card area inspects the subagent in the right workspace pane; the chevron expands the inline rail. */
  onInspect?: (() => void) | undefined;
  /** Optional footer slot (e.g. cancel error notice) rendered below header content. */
  footer?: React.ReactNode | undefined;
  children?: React.ReactNode | undefined;
};

/**
 * Work delegated to a sub-agent, nested inside the parent's turn: its name and task, a live shimmer activity line
 * while it runs, WAAPI completion feedback, and a collapsible dashed rail for inline preview or full inspection.
 */
function Subagent({
  name,
  task,
  taskTitle,
  status = 'running',
  statusLabel,
  isTimeout = false,
  activity,
  preview,
  metrics,
  actions,
  selected = false,
  triggerAriaLabel,
  onInspect,
  footer,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
  ref,
  ...props
}: SubagentProps) {
  const localRef = React.useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(localRef, ref);
  const prevStatus = React.useRef<SubagentStatus>(status);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const open = openProp ?? uncontrolledOpen;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );

  React.useLayoutEffect(() => {
    const previous = prevStatus.current;
    prevStatus.current = status;
    if (previous === 'running' && status === 'done') {
      flash(localRef.current);
      pop(localRef.current?.querySelector('[data-part="done"]') ?? null);
    }
  }, [status]);

  const running = status === 'running';
  const done = status === 'done';
  const error = status === 'error';
  const cancelled = status === 'cancelled';

  const resolvedStatusLabel =
    statusLabel ?? (running ? '运行中' : done ? '已完成' : cancelled ? '已取消' : isTimeout ? '超时' : '失败');
  const resolvedTaskTitle = taskTitle ?? (typeof task === 'string' ? task : undefined);
  const hasRailContent = Boolean(children);
  const canInspect = Boolean(onInspect);

  const handlePrimaryClick = () => {
    if (onInspect) {
      onInspect();
      return;
    }
    setOpen(!open);
  };

  return (
    <Collapsible
      ref={mergedRef}
      open={open}
      onOpenChange={setOpen}
      data-slot="subagent"
      data-status={status}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'kb-glass-panel group/sub relative min-w-0 max-w-full overflow-hidden rounded-kb-tile transition-all duration-(--kb-dur-fast)',
        selected && !error && 'ring-1 ring-kb-amber/45',
        selected && error && 'bg-kb-danger-tint/45 ring-1 ring-kb-danger/45',
        !selected && error && 'ring-1 ring-kb-danger/25 hover:ring-kb-danger/45',
        !selected && !error && 'hover:bg-kb-well/45',
        selected &&
          'before:pointer-events-none before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r-full',
        selected && (error ? 'before:bg-kb-danger' : 'before:bg-kb-amber'),
        className,
      )}
      {...props}
    >
      <div className="relative min-w-0 max-w-full px-3.5 py-3">
        <div className="flex min-w-0 max-w-full items-start gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-kb-ribbon bg-kb-well',
              error ? 'text-kb-danger' : running ? 'text-kb-amber' : 'text-kb-ink-2',
            )}
          >
            <BotIcon className="size-3.5" />
          </span>

          <div className="grid min-w-0 max-w-full flex-1 grid-cols-1 gap-1">
            <div className="flex min-w-0 max-w-full items-center justify-between gap-2">
              <button
                type="button"
                aria-pressed={canInspect ? selected : undefined}
                aria-expanded={!canInspect ? open : undefined}
                aria-label={
                  triggerAriaLabel ??
                  `${name}，${resolvedStatusLabel}${resolvedTaskTitle ? `，${resolvedTaskTitle}` : ''}`
                }
                onClick={handlePrimaryClick}
                className="flex min-h-6 min-w-0 max-w-full flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left outline-none after:absolute after:inset-0 after:rounded-kb-tile focus-visible:after:ring-2 focus-visible:after:ring-kb-amber focus-visible:after:ring-inset pointer-coarse:min-h-11"
              >
                <span className="inline-flex h-5 min-w-0 max-w-full items-center rounded-full bg-kb-well px-2 font-kb-ui text-[11px] font-medium text-kb-ink-2">
                  <span className="truncate">{name}</span>
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 text-xs font-medium',
                    running && 'text-kb-amber',
                    done && 'text-kb-success',
                    error && 'text-kb-danger',
                    cancelled && 'text-kb-ink-2',
                  )}
                >
                  {running && (
                    <span aria-hidden="true" className="relative inline-flex size-1.5 shrink-0 text-kb-amber">
                      <span className="absolute inset-0 animate-ping rounded-full bg-current opacity-55 motion-reduce:hidden" />
                      <span className="relative size-1.5 rounded-full bg-current" />
                    </span>
                  )}
                  {done && (
                    <span
                      data-part="done"
                      aria-hidden="true"
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-kb-success-tint text-kb-success"
                    >
                      <CheckIcon className="size-2.5" strokeWidth={3} />
                    </span>
                  )}
                  {error &&
                    (isTimeout ? (
                      <ClockIcon
                        aria-hidden="true"
                        data-status-icon="timeout"
                        className="size-3.5 shrink-0 text-kb-danger"
                      />
                    ) : (
                      <AlertCircleIcon
                        aria-hidden="true"
                        data-status-icon="error"
                        className="size-3.5 shrink-0 text-kb-danger"
                      />
                    ))}
                  {cancelled && (
                    <BanIcon aria-hidden="true" data-status-icon="cancelled" className="size-3.5 shrink-0" />
                  )}
                  <span>{resolvedStatusLabel}</span>
                </span>
                {selected && <span className="sr-only">（当前选中）</span>}
              </button>

              <div className="relative z-10 flex shrink-0 items-center gap-1">
                {metrics && <span className="kb-tabular pointer-events-none text-[11px] text-kb-ink-2">{metrics}</span>}
                {actions}
                {canInspect && hasRailContent ? (
                  <button
                    type="button"
                    aria-label={open ? '收起速览' : '展开速览'}
                    aria-expanded={open}
                    onClick={event => {
                      event.stopPropagation();
                      setOpen(!open);
                    }}
                    className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                  >
                    <ChevronDownIcon
                      aria-hidden="true"
                      className={cn('size-3.5 transition-transform duration-(--kb-dur-fast)', open && 'rotate-180')}
                    />
                  </button>
                ) : !canInspect ? (
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none size-3.5 shrink-0 text-kb-ink-2 transition-transform duration-(--kb-dur-fast)',
                      open && 'rotate-180',
                    )}
                  />
                ) : null}
              </div>
            </div>

            <p
              title={resolvedTaskTitle}
              className="pointer-events-none m-0 min-w-0 max-w-full truncate text-[13.5px] font-medium leading-snug text-kb-ink"
            >
              {task}
            </p>

            {running && activity ? (
              <div className="pointer-events-none min-w-0 max-w-full overflow-hidden">
                <TextShimmer className="block min-w-0 max-w-full truncate text-xs">{activity}</TextShimmer>
              </div>
            ) : preview ? (
              <p
                className={cn(
                  'pointer-events-none m-0 min-w-0 max-w-full text-xs text-kb-ink-2',
                  !canInspect && open
                    ? 'whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed'
                    : 'truncate',
                )}
              >
                {preview}
              </p>
            ) : null}
          </div>
        </div>

        {footer}
      </div>

      {hasRailContent && (
        <CollapsibleContent className="min-w-0 max-w-full">
          <div
            data-slot="subagent-rail"
            className="ms-6 grid min-w-0 max-w-full grid-cols-1 gap-2 border-s-[1.5px] border-dashed border-kb-hairline py-1.5 ps-3.5 pe-3.5 pb-3 text-xs leading-relaxed text-kb-ink-2 break-words [overflow-wrap:anywhere]"
          >
            {children}
          </div>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

export type { SubagentProps, SubagentStatus };
export { Subagent };
