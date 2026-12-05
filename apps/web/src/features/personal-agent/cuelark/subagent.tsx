'use client';

import {
  AlertCircleIcon,
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  GitForkIcon,
} from 'lucide-react';
import * as React from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './collapsible';
import { pop, useMergedRef } from './motion';
import { TextShimmer } from './text-shimmer';
import { cn } from './utils';

type SubagentStatus = 'running' | 'done' | 'error' | 'cancelled';

type SubagentGroupProps = Omit<React.ComponentProps<'div'>, 'title'> & {
  /** Controlled open state when `collapsible` is true. */
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  /** When false (e.g. details dialog), renders a static eyebrow header and always-expanded panel. */
  collapsible?: boolean | undefined;
  /** Leading bare icon (defaults to GitFork 14px). */
  icon?: React.ReactNode | undefined;
  /** Header / quiet summary text (single-line truncated). */
  header: React.ReactNode;
  /** Optional tooltip for the header trigger. */
  headerTitle?: string | undefined;
  /** Optional trailing metric such as parallel wall-clock duration (`216s`). */
  trailing?: React.ReactNode | undefined;
  /** Uses quiet borderless timeline styling when collapsed and all succeeded. */
  quiet?: boolean | undefined;
  /** Accessible label for the collapsible trigger button. */
  triggerAriaLabel?: string | undefined;
  children: React.ReactNode;
};

/**
 * Native grouped container for a batch of delegated subagents: a single collapsible timeline header
 * (borderless quiet summary line when collapsed; lightweight eyebrow when expanded) paired with one
 * unified `kb-glass-panel rounded-kb-tile` surface.
 */
function SubagentGroup({
  open: openProp,
  defaultOpen = true,
  onOpenChange,
  collapsible = true,
  icon,
  header,
  headerTitle,
  trailing,
  quiet = false,
  triggerAriaLabel,
  className,
  children,
  ref,
  ...props
}: SubagentGroupProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const open = collapsible ? (openProp ?? uncontrolledOpen) : true;

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [openProp, onOpenChange],
  );

  const resolvedIcon = icon ?? <GitForkIcon aria-hidden="true" className="size-3.5 shrink-0" />;

  if (!collapsible) {
    return (
      <div
        ref={ref}
        data-slot="subagent-group"
        data-state="open"
        className={cn('grid min-w-0 max-w-full grid-cols-1 gap-1.5', className)}
        {...props}
      >
        <div
          data-slot="subagent-group-trigger"
          className="flex min-h-7 w-full min-w-0 max-w-full items-center gap-2 px-0.5 text-[12px] font-medium text-kb-ink-2"
        >
          <span aria-hidden="true" className="inline-flex shrink-0 items-center text-kb-ink-2">
            {resolvedIcon}
          </span>
          <h3 title={headerTitle} className="m-0 min-w-0 flex-1 truncate text-[12px] font-medium text-kb-ink-2">
            {header}
          </h3>
          {trailing && <span className="kb-tabular shrink-0 text-[12px] text-kb-ink-3">{trailing}</span>}
        </div>
        <div
          data-slot="subagent-group-panel"
          className="@container/subagent kb-glass-panel grid min-w-0 max-w-full grid-cols-1 overflow-hidden rounded-kb-tile py-1"
        >
          {children}
        </div>
      </div>
    );
  }

  return (
    <Collapsible
      ref={ref}
      open={open}
      onOpenChange={setOpen}
      data-slot="subagent-group"
      className={cn('grid min-w-0 max-w-full grid-cols-1', className)}
      {...props}
    >
      <CollapsibleTrigger
        data-slot="subagent-group-trigger"
        aria-label={triggerAriaLabel}
        title={headerTitle}
        className={cn(
          'group/sg-trigger flex min-h-8 w-full min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-kb-ribbon border-0 bg-transparent px-1.5 text-left transition-colors duration-(--kb-dur-fast) hover:bg-kb-well/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber max-sm:min-h-11 pointer-coarse:min-h-11',
          !open && quiet
            ? 'text-[13px] font-normal text-kb-ink-2 hover:text-kb-ink'
            : 'text-[12px] font-medium text-kb-ink-2',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex shrink-0 items-center transition-colors duration-(--kb-dur-fast)',
            !open && quiet ? 'text-kb-ink-3 group-hover/sg-trigger:text-kb-ink-2' : 'text-kb-ink-2',
          )}
        >
          {resolvedIcon}
        </span>
        <span className="min-w-0 flex-1 truncate">{header}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {trailing && <span className="kb-tabular text-[12px] text-kb-ink-3">{trailing}</span>}
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 text-kb-ink-3 transition-transform duration-(--kb-dur-fast) motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </span>
      </CollapsibleTrigger>

      <CollapsibleContent className="min-w-0 max-w-full">
        <div className="grid min-w-0 max-w-full grid-cols-1 pt-1.5">
          <div
            data-slot="subagent-group-panel"
            className="@container/subagent kb-glass-panel grid min-w-0 max-w-full grid-cols-1 overflow-hidden rounded-kb-tile py-1"
          >
            {children}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

type SubagentRowProps = Omit<React.ComponentProps<'div'>, 'title'> & {
  /** Human-readable primary title (role name preferred). */
  title: React.ReactNode;
  /** Optional tooltip for the title. */
  titleTooltip?: string | undefined;
  status?: SubagentStatus | undefined;
  /** True when backend failed with errorCode === 'timeout'. */
  isTimeout?: boolean | undefined;
  /** Live human-readable activity line rendered with TextShimmer while running. */
  activity?: string | undefined;
  /** Secondary single-line reason rendered for failed or cancelled rows (omitted when done). */
  subtitle?: React.ReactNode | undefined;
  /** Iteration metric (hidden automatically on narrow <380px panels when duration is present). */
  iterationMetric?: string | undefined;
  /** Duration metric (always visible when provided). */
  durationMetric?: string | undefined;
  /** Isolated action controls (e.g. 单停 / 重试), placed above the stretched row overlay. */
  actions?: React.ReactNode | undefined;
  /** Whether this subagent is currently selected in the right WorkspacePane. */
  selected?: boolean | undefined;
  /** Accessible label for the row trigger button. */
  triggerAriaLabel?: string | undefined;
  /** Clicking the row opens the inspector; shows trailing ChevronRight only when set. */
  onOpen?: (() => void) | undefined;
  /** Optional footer slot (e.g. inline cancel error notice). */
  footer?: React.ReactNode | undefined;
};

/**
 * Single subagent item inside `SubagentGroup`: bare 15px status icon, single-line completed /
 * two-line active or error anatomy, tabular metrics, isolated action pills, and single `ChevronRight`
 * drill-in with zero nested `<button>` elements.
 */
function SubagentRow({
  title,
  titleTooltip,
  status = 'running',
  isTimeout = false,
  activity,
  subtitle,
  iterationMetric,
  durationMetric,
  actions,
  selected = false,
  triggerAriaLabel,
  onOpen,
  footer,
  className,
  ref,
  ...props
}: SubagentRowProps) {
  const localRef = React.useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(localRef, ref);
  const prevStatus = React.useRef<SubagentStatus>(status);

  React.useLayoutEffect(() => {
    const previous = prevStatus.current;
    prevStatus.current = status;
    if (previous === 'running' && status === 'done') {
      pop(localRef.current?.querySelector('[data-part="done"]') ?? null);
    }
  }, [status]);

  const running = status === 'running';
  const done = status === 'done';
  const error = status === 'error';
  const cancelled = status === 'cancelled';

  const canOpen = Boolean(onOpen);
  const showActivity = running && Boolean(activity);
  const showSubtitle = !running && !done && Boolean(subtitle);
  const hasSecondLine = showActivity || showSubtitle;
  const hasMetrics = Boolean(iterationMetric || durationMetric);
  const resolvedTitleTooltip = titleTooltip ?? (typeof title === 'string' ? title : undefined);
  const resolvedAriaLabel =
    triggerAriaLabel ??
    [
      typeof title === 'string' ? title : undefined,
      running ? '运行中' : done ? '已完成' : cancelled ? '已取消' : isTimeout ? '超时' : '失败',
      iterationMetric,
      durationMetric,
    ]
      .filter(Boolean)
      .join('，');

  const titleToneClass = running
    ? 'font-semibold text-kb-ink'
    : cancelled
      ? 'font-normal text-kb-ink-2'
      : 'font-medium text-kb-ink';

  return (
    <div
      ref={mergedRef}
      data-slot="subagent-row"
      data-status={status}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'group/subrow relative grid min-w-0 max-w-full grid-cols-1 px-3.5 py-2.5 transition-colors duration-(--kb-dur-fast)',
        hasSecondLine
          ? 'min-h-[54px] max-sm:min-h-[64px] pointer-coarse:min-h-[64px]'
          : 'min-h-[44px] max-sm:min-h-[54px] pointer-coarse:min-h-[54px]',
        selected && !error && 'bg-kb-well/75',
        selected && error && 'bg-kb-danger-tint/45',
        !selected && canOpen && 'hover:bg-kb-well/50',
        selected &&
          'before:pointer-events-none before:absolute before:inset-y-2 before:left-1 before:w-[2.5px] before:rounded-full',
        selected && (error ? 'before:bg-kb-danger' : 'before:bg-kb-amber'),
        className,
      )}
      {...props}
    >
      <div className={cn('flex min-w-0 max-w-full gap-1.5', hasSecondLine ? 'items-start' : 'items-center')}>
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none inline-flex w-5 shrink-0 items-center justify-center',
            hasSecondLine && 'mt-[2px]',
          )}
        >
          {done && (
            <span
              data-part="done"
              data-status-icon="done"
              className="inline-flex items-center justify-center text-kb-success"
            >
              <CheckIcon className="size-[15px]" strokeWidth={2.2} />
            </span>
          )}
          {running && (
            <span
              data-status-icon="running"
              className="relative inline-flex size-[7px] shrink-0 items-center justify-center text-kb-amber"
            >
              <span className="absolute -inset-[3px] animate-ping rounded-full bg-current opacity-45 motion-reduce:hidden" />
              <span className="relative size-[7px] rounded-full bg-current" />
            </span>
          )}
          {error &&
            (isTimeout ? (
              <ClockIcon data-status-icon="timeout" className="size-[15px] shrink-0 text-kb-danger" />
            ) : (
              <AlertCircleIcon data-status-icon="error" className="size-[15px] shrink-0 text-kb-danger" />
            ))}
          {cancelled && <BanIcon data-status-icon="cancelled" className="size-[15px] shrink-0 text-kb-ink-3" />}
        </span>

        <div className="grid min-w-0 max-w-full flex-1 grid-cols-1 gap-0.5">
          <div className="flex min-w-0 max-w-full items-center gap-2">
            <div className="min-w-0 flex-1">
              {canOpen ? (
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={resolvedAriaLabel}
                  title={resolvedTitleTooltip}
                  onClick={onOpen}
                  className={cn(
                    'block w-full min-w-0 max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13.5px] leading-snug outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-kb-amber',
                    titleToneClass,
                  )}
                >
                  {title}
                  {selected && <span className="sr-only">（当前选中）</span>}
                </button>
              ) : (
                <span
                  title={resolvedTitleTooltip}
                  className={cn(
                    'block min-w-0 max-w-full cursor-default truncate text-[13.5px] leading-snug',
                    titleToneClass,
                  )}
                >
                  {title}
                </span>
              )}
            </div>

            {(hasMetrics || actions) && (
              <div className="flex shrink-0 items-center gap-1.5">
                {hasMetrics && (
                  <span className="kb-tabular pointer-events-none inline-flex shrink-0 items-center text-[12px] text-kb-ink-2">
                    {iterationMetric && (
                      <span className={durationMetric ? '@max-[380px]/subagent:hidden' : undefined}>
                        {iterationMetric}
                        {durationMetric ? ' ·\u00a0' : ''}
                      </span>
                    )}
                    {durationMetric && <span>{durationMetric}</span>}
                  </span>
                )}
                {actions && <div className="relative z-10 flex shrink-0 items-center gap-1">{actions}</div>}
              </div>
            )}
          </div>

          {showActivity ? (
            <div className="pointer-events-none min-w-0 max-w-full overflow-hidden">
              <TextShimmer className="block min-w-0 max-w-full truncate text-[12px] leading-snug">
                {activity}
              </TextShimmer>
            </div>
          ) : showSubtitle ? (
            <p
              className={cn(
                'pointer-events-none m-0 min-w-0 max-w-full truncate text-[12px] leading-snug',
                error ? 'text-kb-danger' : 'text-kb-ink-2',
              )}
            >
              {subtitle}
            </p>
          ) : null}
        </div>

        {canOpen && (
          <ChevronRightIcon
            aria-hidden="true"
            data-slot="subagent-drill-in"
            className={cn(
              'pointer-events-none size-3.5 shrink-0 self-center transition-all duration-(--kb-dur-fast) motion-reduce:transition-none',
              selected
                ? error
                  ? 'text-kb-danger'
                  : 'text-kb-amber'
                : 'text-kb-ink-3 group-hover/subrow:translate-x-0.5 group-hover/subrow:text-kb-ink-2 motion-reduce:group-hover/subrow:translate-x-0',
            )}
          />
        )}
      </div>

      {footer && <div className="relative z-10 mt-1.5 ps-[26px]">{footer}</div>}
    </div>
  );
}

export type { SubagentGroupProps, SubagentRowProps, SubagentStatus };
export { SubagentGroup, SubagentRow };
