'use client';

import { Spinner } from '@dontskb/ui/kit/spinner';
import { ActivityIcon, BotIcon, ChevronRightIcon, ClockIcon, SparklesIcon, WrenchIcon } from 'lucide-react';
import * as React from 'react';
import { usePrefersReducedMotion } from '../../../ui/use-media-query';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from './utils';

type SpanKind = 'agent' | 'llm' | 'tool';

type TraceSpan<TMeta = unknown> = {
  id: string;
  name: string;
  subtitle?: string | undefined;
  kind: SpanKind;
  /** Seconds from the start of the run. */
  start: number;
  /** Omit while the span is still running. */
  end?: number | undefined;
  tokens?: number | undefined;
  error?: boolean | undefined;
  cancelled?: boolean | undefined;
  isTimeout?: boolean | undefined;
  tooltipDetail?: string | undefined;
  /** True when the span can be expanded to lazily load nested children. */
  expandable?: boolean | undefined;
  loadingChildren?: boolean | undefined;
  meta?: TMeta | undefined;
  children?: TraceSpan<TMeta>[] | undefined;
};

type TraceWaterfallProps<TMeta = unknown> = Omit<React.ComponentProps<'div'>, 'children'> & {
  spans: TraceSpan<TMeta>[];
  /** Current time in seconds for running spans; ticks on a throttled interval when omitted and active. */
  now?: number | undefined;
  /** Pause live ticker when the enclosing tab or panel is hidden. */
  active?: boolean | undefined;
  selectedSpanId?: string | null | undefined;
  onSelectSpan?: ((span: TraceSpan<TMeta>) => void) | undefined;
  onExpandSpan?: ((span: TraceSpan<TMeta>) => void) | undefined;
  summaryFooter?: React.ReactNode | undefined;
  emptyLabel?: string | undefined;
};

const ICON: Record<SpanKind, React.ComponentType<{ className?: string }>> = {
  agent: BotIcon,
  llm: SparklesIcon,
  tool: WrenchIcon,
};

const BAR: Record<SpanKind, string> = {
  agent: 'bg-kb-ink/15 ring-1 ring-kb-ink/25 ring-inset dark:bg-kb-ink/20',
  llm: 'bg-kb-amber',
  tool: 'bg-kb-ink/65',
};

const LEGEND_LABEL: Record<SpanKind, string> = {
  agent: '智能体',
  llm: '模型',
  tool: '工具',
};

const RULER_STEPS = [
  0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 43200, 86400,
] as const;

function pickRulerStep(domainSec: number): number {
  const maxIntervals = 5;
  const matched = RULER_STEPS.find(candidate => domainSec / candidate <= maxIntervals);
  if (matched !== undefined) return matched;
  const rawHours = Math.ceil(domainSec / maxIntervals / 3600);
  return Math.max(24, Math.ceil(rawHours / 24) * 24) * 3600;
}

const ROW_GRID_CLASS = 'grid min-w-0 max-w-full grid-cols-[minmax(8.5rem,13rem)_minmax(0,1fr)]';

function collectAllSpans<TMeta>(spans: readonly TraceSpan<TMeta>[]): TraceSpan<TMeta>[] {
  const result: TraceSpan<TMeta>[] = [];
  const visit = (list: readonly TraceSpan<TMeta>[]) => {
    for (const span of list) {
      result.push(span);
      if (span.children?.length) visit(span.children);
    }
  };
  visit(spans);
  return result;
}

function flattenVisible<TMeta>(
  spans: readonly TraceSpan<TMeta>[],
  collapsedIds: ReadonlySet<string>,
  depth = 0,
): { span: TraceSpan<TMeta>; depth: number }[] {
  const rows: { span: TraceSpan<TMeta>; depth: number }[] = [];
  for (const span of spans) {
    rows.push({ span, depth });
    if (span.children?.length && !collapsedIds.has(span.id)) {
      rows.push(...flattenVisible(span.children, collapsedIds, depth + 1));
    }
  }
  return rows;
}

function formatTickLabel(seconds: number): string {
  if (seconds === 0) return '0s';
  if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400}d`;
  if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60}m`;
  return Number.isInteger(seconds) ? `${seconds}s` : `${seconds.toFixed(1)}s`;
}

function formatBarDuration(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (safe < 0.1) return `${Math.round(safe * 1000)}ms`;
  return `${safe.toFixed(1)}s`;
}

/**
 * An agent run on one timeline: nested agents, model calls and tools as bars, with grid-aligned ticks,
 * default-open streaming nodes, reduced-motion-safe throttled ticking, and click-to-inspect support.
 */
function TraceWaterfall<TMeta = unknown>({
  spans,
  now: nowProp,
  active = true,
  selectedSpanId,
  onSelectSpan,
  onExpandSpan,
  summaryFooter,
  emptyLabel = '暂无执行轨迹',
  className,
  ...props
}: TraceWaterfallProps<TMeta>) {
  const reducedMotion = usePrefersReducedMotion();
  const [collapsedIds, setCollapsedIds] = React.useState<ReadonlySet<string>>(() => new Set());
  const all = React.useMemo(() => collectAllSpans(spans), [spans]);
  const running = all.some(span => span.end === undefined);
  const maxRecorded = React.useMemo(() => all.reduce((max, span) => Math.max(max, span.end ?? span.start), 0), [all]);

  const [tick, setTick] = React.useState<number>(() => maxRecorded);
  const tickAnchorRef = React.useRef<{ baseSec: number; startedPerfMs: number } | null>(null);

  React.useEffect(() => {
    setTick(prev => Math.max(prev, maxRecorded));
  }, [maxRecorded]);

  React.useEffect(() => {
    if (nowProp !== undefined || !running || !active) {
      tickAnchorRef.current = null;
      return;
    }
    const baseSec = Math.max(maxRecorded, tick);
    tickAnchorRef.current = { baseSec, startedPerfMs: performance.now() };
    const intervalMs = reducedMotion ? 1000 : 150;
    const id = setInterval(() => {
      const anchor = tickAnchorRef.current;
      if (!anchor) return;
      const elapsed = (performance.now() - anchor.startedPerfMs) / 1000;
      setTick(anchor.baseSec + elapsed);
    }, intervalMs);
    return () => {
      clearInterval(id);
    };
  }, [running, nowProp, active, reducedMotion]);

  if (spans.length === 0 || all.length === 0) {
    return (
      <div
        data-slot="trace-waterfall"
        className={cn(
          'kb-reading-sheet flex min-w-0 max-w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-[14px] px-6 py-10 text-center text-sm text-kb-ink-2',
          className,
        )}
        {...props}
      >
        <ActivityIcon aria-hidden="true" className="size-6 text-kb-ink-3" />
        <p className="m-0 text-[13px] font-medium text-kb-ink-2">{emptyLabel}</p>
      </div>
    );
  }

  const now = Math.max(0, nowProp ?? tick);
  const maxEnd = all.reduce((max, span) => Math.max(max, span.end ?? now), 0);
  const domain = Math.max(1, maxEnd) * 1.08;
  const step = pickRulerStep(domain);
  const tickCount = Math.min(7, Math.floor(domain / step) + 1);
  const ticks = Array.from({ length: tickCount }, (_, i) => i * step);
  const visibleLabelTicks = ticks.reduce<number[]>((acc, t) => {
    const pct = (t / domain) * 100;
    if (pct > 92) return acc;
    const prev = acc.at(-1);
    const prevPct = prev === undefined ? Number.NEGATIVE_INFINITY : (prev / domain) * 100;
    if (pct - prevPct < 14) return acc;
    acc.push(t);
    return acc;
  }, []);
  const rows = flattenVisible(spans, collapsedIds);
  const totalTokens = all.reduce((sum, span) => sum + (span.tokens ?? 0), 0);

  const toggleSpan = (span: TraceSpan<TMeta>) => {
    const hasLoadedChildren = Boolean(span.children?.length);
    if (!hasLoadedChildren && span.expandable) {
      setCollapsedIds(prev => {
        if (!prev.has(span.id)) return prev;
        const next = new Set(prev);
        next.delete(span.id);
        return next;
      });
      onExpandSpan?.(span);
      return;
    }
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(span.id)) {
        next.delete(span.id);
        onExpandSpan?.(span);
      } else {
        next.add(span.id);
      }
      return next;
    });
  };

  return (
    <div
      data-slot="trace-waterfall"
      className={cn(
        'kb-reading-sheet flex min-w-0 max-w-full shrink-0 flex-col overflow-hidden rounded-[14px] text-sm text-kb-ink',
        className,
      )}
      {...props}
    >
      {/* Header Ruler */}
      <div
        className={cn(
          ROW_GRID_CLASS,
          'shrink-0 border-b-[0.5px] border-kb-hairline bg-kb-well/45 text-[11px] text-kb-ink-2',
        )}
      >
        <div className="px-3 py-2 font-semibold">执行步骤</div>
        <div className="relative col-start-2 min-w-0 overflow-hidden">
          {visibleLabelTicks.map(t => {
            const pct = (t / domain) * 100;
            const alignLeft = pct >= 80;
            return (
              <span
                key={t}
                data-slot="trace-ruler-tick"
                className="kb-tabular absolute top-2 whitespace-nowrap text-[11px] text-kb-ink-2"
                style={alignLeft ? { right: `calc(${100 - pct}% + 4px)` } : { left: `calc(${pct}% + 4px)` }}
              >
                {formatTickLabel(t)}
              </span>
            );
          })}
        </div>
      </div>

      {/* Tree Rows + Grid-Aligned Vertical Tick Lines */}
      <div data-slot="trace-rows-scroll" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div role="tree" aria-label="执行轨迹" className="relative min-w-0 max-w-full overflow-hidden">
          <div aria-hidden="true" className={cn(ROW_GRID_CLASS, 'pointer-events-none absolute inset-0')}>
            <div data-slot="trace-gridlines" className="relative col-start-2 h-full min-w-0 overflow-hidden">
              {ticks.map(t => (
                <span
                  key={t}
                  className="absolute inset-y-0 w-[0.5px] bg-kb-hairline/70"
                  style={{ left: `${(t / domain) * 100}%` }}
                />
              ))}
            </div>
          </div>

          {rows.map(({ span, depth }) => {
            const Icon = ICON[span.kind];
            const start = Math.max(0, Number.isFinite(span.start) ? span.start : 0);
            const end = Math.max(start, span.end ?? now);
            const durationSec = Math.max(0, end - start);
            const live = span.end === undefined;
            const hasKids = Boolean(span.children?.length);
            const canToggle = hasKids || Boolean(span.expandable);
            const isOpen = hasKids && !collapsedIds.has(span.id);
            const isSelected = Boolean(selectedSpanId && selectedSpanId === span.id);

            const leftPct = Math.min(99, (start / domain) * 100);
            const rawWidthPct = ((end - start) / domain) * 100;
            const widthPct = Math.min(100 - leftPct, Math.max(0.8, rawWidthPct));
            const endPct = Math.min(100, leftPct + widthPct);
            const labelPlacement: 'after' | 'before' | 'inside' =
              endPct <= 82 ? 'after' : leftPct >= 22 ? 'before' : 'inside';
            const labelStyle: React.CSSProperties =
              labelPlacement === 'after'
                ? { left: `calc(${endPct}% + 6px)` }
                : labelPlacement === 'before'
                  ? { right: `calc(${100 - leftPct}% + 6px)` }
                  : { right: `calc(${100 - endPct}% + 6px)` };
            const labelToneClass =
              labelPlacement !== 'inside'
                ? 'text-kb-ink-2'
                : span.error
                  ? 'font-medium text-kb-on-danger'
                  : span.kind === 'agent' && !span.cancelled
                    ? 'font-medium text-kb-ink'
                    : 'font-medium text-kb-on-solid';

            const barToneClass = span.error ? 'bg-kb-danger' : span.cancelled ? 'bg-kb-ink-3/55' : BAR[span.kind];

            const tooltipText = [
              span.subtitle ? `${span.name} · ${span.subtitle}` : span.name,
              `${durationSec.toFixed(2)}s`,
              span.tooltipDetail,
              span.tokens ? `${span.tokens.toLocaleString('zh-CN')} tok` : undefined,
              live ? '运行中' : span.isTimeout ? '超时' : span.error ? '失败' : span.cancelled ? '已取消' : undefined,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={span.id}
                role="treeitem"
                aria-expanded={canToggle ? isOpen : undefined}
                aria-selected={isSelected || undefined}
                data-span-id={span.id}
                data-span-kind={span.kind}
                onClick={() => onSelectSpan?.(span)}
                className={cn(
                  ROW_GRID_CLASS,
                  'relative items-center border-b-[0.5px] border-kb-hairline/60 last:border-b-0 transition-colors duration-(--kb-dur-fast)',
                  onSelectSpan && 'cursor-pointer',
                  isSelected ? 'bg-kb-accent-soft/40' : 'hover:bg-kb-well/45',
                )}
              >
                <div
                  className="flex min-w-0 items-center gap-1.5 py-1.5 pe-2"
                  style={{ paddingInlineStart: 8 + Math.min(depth, 4) * 14 }}
                >
                  {canToggle ? (
                    <button
                      type="button"
                      aria-label={isOpen ? '收起' : '展开'}
                      onClick={event => {
                        event.stopPropagation();
                        toggleSpan(span);
                      }}
                      className="relative inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-kb-track border-0 bg-transparent text-kb-ink-2 transition-colors after:absolute after:-inset-2 hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring"
                    >
                      {span.loadingChildren ? (
                        <Spinner size="sm" label="加载步骤" className="size-3 text-kb-amber" />
                      ) : (
                        <ChevronRightIcon
                          aria-hidden="true"
                          className={cn(
                            'size-3.5 transition-transform duration-(--kb-dur-fast)',
                            isOpen && 'rotate-90',
                          )}
                        />
                      )}
                    </button>
                  ) : (
                    <span aria-hidden="true" className="size-4 shrink-0" />
                  )}
                  {span.isTimeout ? (
                    <ClockIcon aria-hidden="true" className="size-3.5 shrink-0 text-kb-danger" />
                  ) : (
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        'size-3.5 shrink-0',
                        span.error ? 'text-kb-danger' : span.kind === 'llm' ? 'text-kb-amber' : 'text-kb-ink-2',
                      )}
                    />
                  )}
                  <span
                    title={span.subtitle ? `${span.name} · ${span.subtitle}` : span.name}
                    className={cn(
                      'min-w-0 truncate text-xs font-medium',
                      span.error ? 'text-kb-danger' : span.cancelled ? 'text-kb-ink-3' : 'text-kb-ink',
                    )}
                  >
                    {span.name}
                  </span>
                  {span.isTimeout && <span className="shrink-0 text-[10.5px] font-medium text-kb-danger">超时</span>}
                </div>

                <div className="relative h-7 min-w-0 overflow-hidden">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={0}
                        onKeyDown={event => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onSelectSpan?.(span);
                          }
                        }}
                        className={cn(
                          'absolute top-1.5 h-4 min-w-1 rounded-kb-track outline-none focus-visible:ring-2 focus-visible:ring-kb-ring',
                          barToneClass,
                          live && 'overflow-hidden',
                        )}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      >
                        {live && !reducedMotion && (
                          <span className="absolute inset-y-0 right-0 w-6 animate-pulse bg-gradient-to-r from-transparent to-white/60" />
                        )}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <span className="kb-tabular">{tooltipText}</span>
                    </TooltipContent>
                  </Tooltip>
                  <span
                    className={cn(
                      'kb-tabular pointer-events-none absolute top-1.5 whitespace-nowrap text-[10.5px] leading-4',
                      labelToneClass,
                    )}
                    style={labelStyle}
                  >
                    {formatBarDuration(durationSec)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Native Footer Legend (ZERO fabricated $cost) */}
      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t-[0.5px] border-kb-hairline bg-kb-well/35 px-3 py-2 text-[11px] text-kb-ink-2">
        {(['agent', 'llm', 'tool'] as const).map(kind => (
          <span key={kind} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('h-2 w-3 rounded-[2px]', BAR[kind])} />
            <span>{LEGEND_LABEL[kind]}</span>
          </span>
        ))}
        {summaryFooter !== '' && (summaryFooter != null || totalTokens > 0) && (
          <span className="kb-tabular ms-auto text-kb-ink-2">
            {summaryFooter ?? `${totalTokens.toLocaleString('zh-CN')} tok`}
          </span>
        )}
      </div>
    </div>
  );
}

export type { SpanKind, TraceSpan, TraceWaterfallProps };
export { TraceWaterfall };
