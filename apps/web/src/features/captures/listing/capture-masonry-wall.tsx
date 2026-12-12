import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { matchesMediaQuery } from '../../../ui/use-media-query';
import type { CaptureCard } from '../capture-api';
import { type CaptureCardActions, CaptureCardView, clampedAspectRatio, focusCaptureCard } from './capture-card';
import { captureTimeGroupLabel } from './capture-copy';

function columnCountForWidth(width: number): number {
  if (width >= 1160) return 4;
  if (width >= 840) return 3;
  if (width >= 540) return 2;
  return 1;
}

function defaultColumnCount(): number {
  if (typeof window !== 'undefined' && matchesMediaQuery('(max-width: 639px)')) return 1;
  return 3;
}

function estimateCardWeight(card: CaptureCard): number {
  let height = 96;
  if (card.kind === 'image' && card.assets.length > 0) {
    const first = card.assets[0]!;
    const ratio = clampedAspectRatio(first.width, first.height, 4 / 3);
    height += card.assets.length === 1 ? Math.round(280 / ratio) : 220;
  } else if (card.kind === 'link' && card.snapshot?.coverAssetId) {
    const ratio = clampedAspectRatio(card.snapshot.coverWidth, card.snapshot.coverHeight, 16 / 9);
    height += Math.round(280 / ratio);
  } else if (card.kind === 'note' && card.assets.length > 0) {
    const first = card.assets[0]!;
    const ratio = clampedAspectRatio(first.width, first.height, 4 / 3);
    height += card.assets.length === 1 ? Math.round(260 / ratio) : 190;
  }
  const textLen =
    (card.title?.length ?? 0) +
    Math.min(card.rawText.length, 320) +
    Math.min(card.enrichment?.summary?.length ?? 0, 180) +
    Math.min(card.snapshot?.description?.length ?? 0, 180);
  height += Math.round(textLen * 0.45);
  if (card.latestEntry) height += 54;
  if (card.tags.length > 0) height += 30;
  return height;
}

export function CaptureMasonryWall({
  items,
  layout,
  activeId,
  actions,
  onOpen,
}: {
  items: CaptureCard[];
  layout: 'masonry' | 'list';
  activeId?: string | undefined;
  actions?: CaptureCardActions | undefined;
  onOpen: (capture: CaptureCard) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState<number>(defaultColumnCount);

  const focusedCard = useRef<string | undefined>(undefined);
  const reading = !!activeId;

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element || layout !== 'masonry') return;
    function measure(width: number) {
      const next = columnCountForWidth(width);
      if (width <= 0 || next === columns) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && element?.contains(active) && active.hasAttribute('data-capture-open')) {
        focusedCard.current = active.closest<HTMLElement>('[data-capture-card]')?.dataset.captureCard;
      }
      setColumns(next);
    }
    measure(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => measure(entries[0]?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, [layout, columns, reading]);

  useLayoutEffect(() => {
    const id = focusedCard.current;
    focusedCard.current = undefined;
    if (!id || document.activeElement !== document.body) return;
    if (containerRef.current) focusCaptureCard(containerRef.current, id);
  }, [columns]);

  const distributedColumns = useMemo(() => {
    if (layout !== 'masonry') return [];
    const colCount = Math.max(1, columns);
    const buckets: CaptureCard[][] = Array.from({ length: colCount }, () => []);
    const heights = new Array<number>(colCount).fill(0);
    for (const item of items) {
      let targetCol = 0;
      for (let i = 1; i < colCount; i++) {
        if (heights[i]! < heights[targetCol]!) targetCol = i;
      }
      buckets[targetCol]!.push(item);
      heights[targetCol]! += estimateCardWeight(item);
    }
    return buckets;
  }, [items, columns, layout]);

  const timeGroups = useMemo(() => {
    if (layout !== 'list') return [];
    const groups: { label: string; cards: CaptureCard[] }[] = [];
    const now = new Date();
    for (const item of items) {
      const label = captureTimeGroupLabel(item.createdAt, now);
      const last = groups[groups.length - 1];
      if (last && last.label === label) last.cards.push(item);
      else groups.push({ label, cards: [item] });
    }
    return groups;
  }, [items, layout]);

  if (layout === 'list') {
    return (
      <div ref={containerRef} data-capture-layout="list" className="grid gap-5">
        {timeGroups.map(group => (
          <section key={group.label} aria-label={group.label} className="grid gap-2">
            <div className="flex items-center gap-1.5 px-1 py-0.5 text-[13px] font-semibold text-kb-ink-2">
              <h2 className="m-0 text-[13px] font-semibold">{group.label}</h2>
              <span className="kb-tabular text-[12px] font-normal text-kb-ink-3">· {group.cards.length} 条</span>
            </div>
            <div className="kb-glass-panel overflow-hidden rounded-kb-panel">
              {group.cards.map(capture => (
                <CaptureCardView
                  key={capture.id}
                  capture={capture}
                  variant="grouped-row"
                  active={capture.id === activeId}
                  actions={actions}
                  onOpen={onOpen}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-capture-layout="masonry"
      data-masonry-columns={columns}
      className="grid items-start gap-4"
      style={{ gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))` }}
    >
      {distributedColumns.map((columnItems, columnIndex) => (
        <div key={columnIndex} className="flex min-w-0 flex-col gap-4">
          {columnItems.map(capture => (
            <CaptureCardView
              key={capture.id}
              capture={capture}
              active={capture.id === activeId}
              actions={actions}
              onOpen={onOpen}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
