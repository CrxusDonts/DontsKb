'use client';

import type * as React from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from './hover-card';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { cn } from './utils';

export interface ContextMeterSlice {
  label: string;
  tokens: number;
  detail?: string | undefined;
}

export function formatTokenCount(n: number): string {
  const safe = Number.isFinite(n) && n > 0 ? n : 0;
  if (safe >= 1_000_000) {
    const m = (safe / 1_000_000).toFixed(1);
    return `${m.endsWith('.0') ? m.slice(0, -2) : m}M`;
  }
  if (safe >= 10_000) return `${Math.round(safe / 1_000)}k`;
  if (safe >= 1_000) {
    const k = (safe / 1_000).toFixed(1);
    return `${k.endsWith('.0') ? k.slice(0, -2) : k}k`;
  }
  return String(Math.round(safe));
}

export function contextMeterColor(pct: number): string {
  if (pct > 0.9) return 'var(--destructive)';
  if (pct > 0.7) return 'var(--warning)';
  return 'var(--foreground)';
}

export function ContextMeterRing({
  pct,
  color = contextMeterColor(pct),
  className,
}: {
  pct: number;
  color?: string | undefined;
  className?: string | undefined;
}) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(pct) ? pct : 0));
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" className={cn('-rotate-90 shrink-0', className)} aria-hidden="true">
      <circle cx="9" cy="9" r={r} fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="2" />
      <circle
        data-part="ring-progress"
        cx="9"
        cy="9"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - clamped)}
        style={{ transition: 'stroke-dashoffset 0.5s var(--ease-cue)' }}
      />
    </svg>
  );
}

export interface ContextMeterProps {
  used: number;
  max: number;
  breakdown?: readonly ContextMeterSlice[] | undefined;
  interactive?: boolean | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  headerBadge?: React.ReactNode | undefined;
  summaryText?: string | undefined;
  subtitle?: React.ReactNode | undefined;
  notice?: React.ReactNode | undefined;
  footer?: React.ReactNode | undefined;
  children?: React.ReactNode | undefined;
  ariaLabel?: string | undefined;
  triggerTitle?: string | undefined;
  compact?: boolean | undefined;
  hidePercentOnNarrow?: boolean | undefined;
  className?: string | undefined;
  contentClassName?: string | undefined;
  contentProps?: Omit<React.ComponentProps<typeof PopoverContent>, 'children' | 'className'> | undefined;
}

/**
 * Context window fill ring + percentage pill. Hovering (non-interactive) or clicking (interactive popover)
 * reveals the full token progress bar, breakdown slices, and optional footer/actions.
 */
export function ContextMeter({
  used,
  max,
  breakdown,
  interactive = true,
  open,
  onOpenChange,
  headerBadge,
  summaryText,
  subtitle,
  notice,
  footer,
  children,
  ariaLabel,
  triggerTitle,
  compact = false,
  hidePercentOnNarrow = false,
  className,
  contentClassName,
  contentProps,
}: ContextMeterProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 0;
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0;
  const pct = safeMax > 0 ? Math.min(1, Math.max(0, safeUsed / safeMax)) : 0;
  const pctRounded = Math.round(pct * 100);
  const color = contextMeterColor(pct);
  const tone = pct > 0.9 ? 'danger' : pct > 0.7 ? 'warning' : 'normal';
  const resolvedAriaLabel = ariaLabel ?? `上下文占用 ${pctRounded}%`;
  const resolvedSummary =
    summaryText ?? (safeMax > 0 ? `${formatTokenCount(safeUsed)} / ${formatTokenCount(safeMax)}` : '统计中…');

  const trigger = (
    <button
      type="button"
      data-slot="context-meter"
      data-tone={tone}
      aria-label={resolvedAriaLabel}
      aria-expanded={interactive && open !== undefined ? open : undefined}
      title={triggerTitle ?? resolvedAriaLabel}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-0 bg-transparent text-xs text-muted-foreground outline-none transition-colors duration-150 ease-cue hover:bg-muted/70 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 pointer-coarse:after:content-['']",
        compact ? 'h-7 gap-1 px-1.5' : 'h-8 gap-1.5 px-2.5',
        className,
      )}
    >
      <ContextMeterRing pct={pct} color={color} />
      <span
        className={cn(
          'font-mono text-xs tabular-nums',
          hidePercentOnNarrow ? '@max-[380px]:hidden' : '@max-[320px]:hidden',
        )}
      >
        {pctRounded}%
      </span>
    </button>
  );

  const panelBody = (
    <div className="grid gap-3 text-left text-xs">
      <div className="grid gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-foreground">上下文窗口</span>
            {headerBadge}
          </div>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">{resolvedSummary}</span>
        </div>
        <div
          data-slot="context-meter-bar"
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          <div
            data-part="bar-fill"
            className="h-full rounded-full transition-[width] duration-300 ease-cue"
            style={{ width: `${pct * 100}%`, backgroundColor: color }}
          />
        </div>
        {subtitle && <p className="m-0 text-left text-[11px] leading-4 text-muted-foreground">{subtitle}</p>}
      </div>

      {breakdown && breakdown.length > 0 && (
        <dl data-slot="context-meter-breakdown" className="m-0 grid grid-cols-1 gap-1.5 text-left text-xs">
          {breakdown.map(slice => (
            <div key={slice.label} className="flex items-baseline justify-between gap-3">
              <dt className="min-w-0 truncate text-left text-muted-foreground">
                {slice.label}
                {slice.detail ? <span className="ms-1 text-[11px] opacity-80">{slice.detail}</span> : null}
              </dt>
              <dd className="m-0 shrink-0 text-right font-mono tabular-nums text-foreground">
                {formatTokenCount(slice.tokens)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {notice}
      {children}
      {footer}
    </div>
  );

  if (!interactive) {
    return (
      <HoverCard>
        <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
        <HoverCardContent align="end" className={cn('w-[312px] p-3.5 text-left', contentClassName)}>
          {panelBody}
        </HoverCardContent>
      </HoverCard>
    );
  }

  return (
    <Popover {...(open !== undefined ? { open } : {})} {...(onOpenChange ? { onOpenChange } : {})}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn('w-[312px] max-w-[calc(100vw-1.5rem)] p-3.5 text-left text-xs', contentClassName)}
        {...contentProps}
      >
        {panelBody}
      </PopoverContent>
    </Popover>
  );
}
