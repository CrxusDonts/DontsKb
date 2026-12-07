import type { ChartBlockSingleData } from '@dontskb/editor/rich-blocks';
import { useMemo } from 'react';
import { truncateText } from '../../ui/format-utils';
import { type ActiveReadout, describePieSlice, formatMetricValue, paletteColor } from './chart-utils';

export function PieSvg({
  data,
  activeKey,
  onSelect,
}: {
  data: ChartBlockSingleData;
  activeKey: string | null;
  onSelect: (key: string | null, readout: ActiveReadout | null) => void;
}) {
  const total = data.data.reduce((sum, item) => sum + item.value, 0);
  const cx = 136;
  const cy = 124;
  const outerR = 92;
  const innerR = 46;

  const slices = useMemo(() => {
    let cursor = -Math.PI / 2;
    return data.data.map((item, idx) => {
      const fraction = total > 0 ? item.value / total : 0;
      const sweep = fraction * Math.PI * 2;
      const startAngle = cursor;
      const endAngle = cursor + sweep;
      cursor = endAngle;
      return {
        item,
        idx,
        fraction,
        startAngle,
        endAngle,
        color: paletteColor(idx),
      };
    });
  }, [data.data, total]);

  const activeSlice = slices.find(s => `pie-${s.idx}` === activeKey);

  return (
    <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[272px_1fr]">
      <svg
        viewBox="0 0 272 248"
        role="img"
        aria-label={data.title ? `${data.title} 饼图` : '饼图'}
        className="mx-auto block h-auto! w-full! max-w-[272px] select-none text-kb-fg"
        onMouseLeave={() => onSelect(null, null)}
      >
        {slices.map(slice => {
          const key = `pie-${slice.idx}`;
          const isActive = activeKey === key;
          const dimmed = activeKey !== null && !isActive;
          const isFullCircle = slice.fraction >= 0.9999;
          const readout: ActiveReadout = {
            label: slice.item.label,
            value: slice.item.value,
            percentage: slice.fraction * 100,
            ...(slice.item.note ? { note: slice.item.note } : {}),
            color: slice.color,
          };

          if (isFullCircle) {
            return (
              <circle
                key={key}
                cx={cx}
                cy={cy}
                r={(outerR + innerR) / 2}
                fill="none"
                stroke={slice.color}
                strokeWidth={outerR - innerR}
                tabIndex={0}
                role="button"
                aria-label={`${slice.item.label}: ${formatMetricValue(slice.item.value, data.unit)} (100%)`}
                className="cursor-pointer outline-none"
                onMouseEnter={() => onSelect(key, readout)}
                onFocus={() => onSelect(key, readout)}
                onBlur={() => onSelect(null, null)}
              />
            );
          }

          if (slice.fraction <= 0) return null;

          return (
            <path
              key={key}
              d={describePieSlice(cx, cy, isActive ? outerR + 4 : outerR, innerR, slice.startAngle, slice.endAngle)}
              fill={slice.color}
              stroke="var(--kb-surface)"
              strokeWidth={1.5}
              opacity={dimmed ? 0.45 : 1}
              tabIndex={0}
              role="button"
              aria-label={`${slice.item.label}: ${formatMetricValue(slice.item.value, data.unit)} (${(slice.fraction * 100).toFixed(1)}%)`}
              className="cursor-pointer outline-none transition-opacity duration-150"
              onMouseEnter={() => onSelect(key, readout)}
              onFocus={() => onSelect(key, readout)}
              onBlur={() => onSelect(null, null)}
            />
          );
        })}

        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={11} fill="var(--kb-fg-muted)">
          {activeSlice ? truncateText(activeSlice.item.label, 10) : '合计'}
        </text>
        <text
          x={cx}
          y={cy + 16}
          textAnchor="middle"
          fontSize={15}
          fontWeight={600}
          fill="var(--kb-fg)"
          className="tabular-nums"
        >
          {activeSlice ? `${(activeSlice.fraction * 100).toFixed(1)}%` : formatMetricValue(total, data.unit)}
        </text>
      </svg>

      <ul className="m-0 grid list-none gap-1.5 p-0">
        {slices.map(slice => {
          const key = `pie-${slice.idx}`;
          const isActive = activeKey === key;
          const readout: ActiveReadout = {
            label: slice.item.label,
            value: slice.item.value,
            percentage: slice.fraction * 100,
            ...(slice.item.note ? { note: slice.item.note } : {}),
            color: slice.color,
          };
          return (
            <li key={key}>
              <button
                type="button"
                onMouseEnter={() => onSelect(key, readout)}
                onMouseLeave={() => onSelect(null, null)}
                onFocus={() => onSelect(key, readout)}
                onBlur={() => onSelect(null, null)}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-kb-ribbon border-0 px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  isActive ? 'bg-kb-subtle text-kb-fg' : 'bg-transparent text-kb-fg hover:bg-kb-hover'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                  <span className="truncate font-medium">{slice.item.label}</span>
                </span>
                <span className="shrink-0 font-kb-mono text-xs text-kb-fg-muted tabular-nums">
                  {formatMetricValue(slice.item.value, data.unit)} · {(slice.fraction * 100).toFixed(1)}%
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
