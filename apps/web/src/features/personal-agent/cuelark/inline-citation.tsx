'use client';

import { ArrowUpRightIcon } from 'lucide-react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from './hover-card';
import { type SourceKind, SourceTile } from './sources';
import { cn } from './utils';

export interface InlineCitationSource {
  title: string;
  kind: SourceKind;
  detail?: string | undefined;
  excerpt?: string | undefined;
  url?: string | undefined;
}

export interface InlineCitationProps {
  index: number;
  source: InlineCitationSource;
  ariaLabel?: string | undefined;
  onSelect?: (() => void) | undefined;
  className?: string | undefined;
}

function safeExternalUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function hostnameFromUrl(url: string | null): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

const badgeClass =
  "relative mx-0.5 inline-grid h-4 min-w-4 -translate-y-px cursor-pointer place-items-center rounded-full border-0 bg-kb-well px-1.5 align-middle font-mono text-[0.625rem] font-medium text-kb-ink-2 no-underline kb-tabular transition-colors duration-150 ease-cue after:absolute after:-inset-2 after:content-[''] hover:bg-kb-ink hover:text-kb-on-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-kb-ring";

/**
 * Numbered inline citation chip (`[1]`). Hovering or focusing reveals a Cuelark HoverCard preview
 * with the source icon, metadata, title, and excerpt; clicking opens the private MaterialViewer or safe URL.
 */
export function InlineCitation({ index, source, ariaLabel, onSelect, className }: InlineCitationProps) {
  const safeUrl = safeExternalUrl(source.url);
  const subtitle = source.detail?.trim() || hostnameFromUrl(safeUrl);
  const label = ariaLabel ?? `引用 ${index}：${source.title}`;

  const trigger = onSelect ? (
    <button
      type="button"
      data-slot="inline-citation"
      aria-label={label}
      className={cn(badgeClass, className)}
      onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        onSelect();
      }}
    >
      {index}
    </button>
  ) : safeUrl ? (
    <a
      data-slot="inline-citation"
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      aria-label={label}
      className={cn(badgeClass, className)}
    >
      {index}
    </a>
  ) : (
    <span data-slot="inline-citation" aria-label={label} className={cn(badgeClass, 'cursor-default', className)}>
      {index}
    </span>
  );

  return (
    <sup>
      <HoverCard openDelay={180} closeDelay={120}>
        <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
        <HoverCardContent side="top" align="start" className="w-72 p-3 text-left">
          <div className="flex items-center gap-2">
            <SourceTile kind={source.kind} />
            {subtitle ? (
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">{subtitle}</span>
            ) : (
              <span className="min-w-0 flex-1 font-mono text-[11px] text-muted-foreground">来源 {index}</span>
            )}
            {(onSelect || safeUrl) && (
              <ArrowUpRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            )}
          </div>
          <p className="m-0 mt-1.5 text-[13px] font-medium leading-snug text-foreground">{source.title}</p>
          {source.excerpt && (
            <blockquote className="m-0 mt-1.5 line-clamp-3 border-s-2 border-border ps-2.5 text-xs leading-relaxed text-muted-foreground">
              {source.excerpt}
            </blockquote>
          )}
          {onSelect && (
            <button
              type="button"
              onClick={onSelect}
              className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded border-0 bg-transparent p-0 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              查看原文材料
              <ArrowUpRightIcon aria-hidden="true" className="size-3" />
            </button>
          )}
        </HoverCardContent>
      </HoverCard>
    </sup>
  );
}
