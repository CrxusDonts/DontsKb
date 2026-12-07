import type { ChartBlockData, ChartBlockSingleData } from '@dontskb/editor/rich-blocks';
import { useMemo } from 'react';
import { truncateText } from '../../ui/format-utils';
import {
  type ActiveReadout,
  CHART_PALETTE,
  chartNumberFormatter,
  computeScaleBounds,
  formatMetricValue,
  isMultiSeries,
  paletteColor,
} from './chart-utils';

export function BarAndLineSvg({
  data,
  activeKey,
  onSelect,
}: {
  data: ChartBlockData;
  activeKey: string | null;
  onSelect: (key: string | null, readout: ActiveReadout | null) => void;
}) {
  const multi = isMultiSeries(data);
  const categories = multi ? data.categories : data.data.map(item => item.label);
  const seriesList = multi ? data.series : [{ name: data.title ?? '数值', values: data.data.map(item => item.value) }];
  const notes = multi ? undefined : data.data.map(item => item.note);

  const allValues = seriesList.flatMap(s => s.values);
  const { min, max, ticks } = useMemo(() => computeScaleBounds(allValues), [allValues]);

  const width = 640;
  const height = 270;
  const pad = { top: 20, right: 20, bottom: 44, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const yFor = (v: number) => pad.top + ((max - v) / (max - min)) * plotH;
  const zeroY = yFor(0);
  const slotW = plotW / categories.length;
  const labelCharBudget = categories.length > 10 ? 5 : categories.length > 6 ? 8 : 12;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={data.title ? `${data.title} 图表` : '可视化图表'}
      className="block h-auto! w-full! select-none overflow-visible text-kb-fg"
      onMouseLeave={() => onSelect(null, null)}
    >
      {ticks.map(tick => {
        const y = yFor(tick);
        const isZero = tick === 0;
        return (
          <g key={tick}>
            <line
              x1={pad.left}
              y1={y}
              x2={width - pad.right}
              y2={y}
              stroke={isZero ? 'var(--kb-hairline)' : 'color-mix(in srgb, var(--kb-hairline) 70%, transparent)'}
              strokeDasharray={isZero ? undefined : '2 4'}
              strokeWidth={isZero ? 1 : 0.75}
            />
            <text
              x={pad.left - 8}
              y={y + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--kb-fg-muted)"
              className="tabular-nums"
            >
              {chartNumberFormatter.format(tick)}
            </text>
          </g>
        );
      })}

      {data.type === 'bar' &&
        categories.map((category, catIdx) => {
          const groupPad = Math.min(14, slotW * 0.22);
          const groupW = Math.max(8, slotW - groupPad);
          const barGap = seriesList.length > 1 ? 3 : 0;
          const barW = Math.max(4, (groupW - barGap * (seriesList.length - 1)) / seriesList.length);
          const groupStart = pad.left + catIdx * slotW + (slotW - groupW) / 2;

          return (
            <g key={`${category}-${catIdx}`}>
              {seriesList.map((series, sIdx) => {
                const value = series.values[catIdx] ?? 0;
                const yVal = yFor(value);
                const rectY = Math.min(zeroY, yVal);
                const rectH = Math.max(2, Math.abs(zeroY - yVal));
                const rectX = groupStart + sIdx * (barW + barGap);
                const color = paletteColor(sIdx);
                const key = `bar-${catIdx}-${sIdx}`;
                const isActive = activeKey === key;
                const dimmed = activeKey !== null && !isActive;
                const readout: ActiveReadout = {
                  label: category,
                  ...(multi ? { seriesName: series.name } : {}),
                  value,
                  ...(notes?.[catIdx] ? { note: notes[catIdx] } : {}),
                  color,
                };

                return (
                  <rect
                    key={key}
                    x={rectX}
                    y={rectY}
                    width={barW}
                    height={rectH}
                    rx={Math.min(6, barW / 2)}
                    fill={color}
                    opacity={dimmed ? 0.42 : 1}
                    tabIndex={0}
                    role="button"
                    aria-label={`${category}${multi ? ` · ${series.name}` : ''}: ${formatMetricValue(value, data.unit)}`}
                    className="cursor-pointer outline-none transition-opacity duration-150 focus-visible:stroke-kb-fg focus-visible:stroke-2"
                    onMouseEnter={() => onSelect(key, readout)}
                    onFocus={() => onSelect(key, readout)}
                    onBlur={() => onSelect(null, null)}
                  />
                );
              })}
            </g>
          );
        })}

      {data.type === 'line' &&
        seriesList.map((series, sIdx) => {
          const color = paletteColor(sIdx);
          const points = categories.map((category, catIdx) => {
            const value = series.values[catIdx] ?? 0;
            const x = pad.left + catIdx * slotW + slotW / 2;
            const y = yFor(value);
            return { x, y, value, category, catIdx };
          });
          const linePath = points
            .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
            .join(' ');
          const areaPath =
            !multi && points.length > 1
              ? `${linePath} L ${points[points.length - 1]!.x.toFixed(2)} ${zeroY.toFixed(2)} L ${points[0]!.x.toFixed(2)} ${zeroY.toFixed(2)} Z`
              : null;

          return (
            <g key={`${series.name}-${sIdx}`}>
              {areaPath && (
                <path d={areaPath} fill={sIdx === 0 ? 'var(--kb-glow)' : color} opacity={sIdx === 0 ? 0.24 : 0.08} />
              )}
              <path
                d={linePath}
                fill="none"
                stroke={color}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {points.map(pt => {
                const key = `line-${pt.catIdx}-${sIdx}`;
                const isActive = activeKey === key;
                const readout: ActiveReadout = {
                  label: pt.category,
                  ...(multi ? { seriesName: series.name } : {}),
                  value: pt.value,
                  ...(notes?.[pt.catIdx] ? { note: notes[pt.catIdx] } : {}),
                  color,
                };
                return (
                  <g key={key}>
                    {isActive && sIdx === 0 ? (
                      <circle cx={pt.x} cy={pt.y} r={12} fill="var(--kb-glow)" opacity={0.42} />
                    ) : null}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 5.5 : 3.75}
                      fill={isActive ? color : 'var(--kb-reading-surface-solid)'}
                      stroke={isActive ? 'var(--kb-reading-surface-solid)' : color}
                      strokeWidth={isActive ? 2.5 : 2}
                      className="transition-all duration-150"
                    />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={13}
                      fill="transparent"
                      tabIndex={0}
                      role="button"
                      aria-label={`${pt.category}${multi ? ` · ${series.name}` : ''}: ${formatMetricValue(pt.value, data.unit)}`}
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => onSelect(key, readout)}
                      onFocus={() => onSelect(key, readout)}
                      onBlur={() => onSelect(null, null)}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

      {categories.map((category, catIdx) => {
        const cx = pad.left + catIdx * slotW + slotW / 2;
        return (
          <text
            key={`${category}-label-${catIdx}`}
            x={cx}
            y={height - 16}
            textAnchor="middle"
            fontSize={11}
            fill="var(--kb-fg-muted)"
          >
            <title>{category}</title>
            {truncateText(category, labelCharBudget)}
          </text>
        );
      })}
    </svg>
  );
}

export function HorizontalBarSvg({
  data,
  activeKey,
  onSelect,
}: {
  data: ChartBlockSingleData;
  activeKey: string | null;
  onSelect: (key: string | null, readout: ActiveReadout | null) => void;
}) {
  const values = data.data.map(item => item.value);
  const { min, max } = useMemo(() => computeScaleBounds(values), [values]);

  const width = 640;
  const rowH = 34;
  const pad = { top: 12, right: 84, bottom: 12, left: 148 };
  const height = pad.top + data.data.length * rowH + pad.bottom;
  const plotW = width - pad.left - pad.right;
  const xFor = (v: number) => pad.left + ((v - min) / (max - min)) * plotW;
  const zeroX = xFor(0);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={data.title ? `${data.title} 横向条形图` : '横向条形图'}
      className="block h-auto! w-full! select-none text-kb-fg"
      onMouseLeave={() => onSelect(null, null)}
    >
      {min < 0 && (
        <line
          x1={zeroX}
          y1={pad.top}
          x2={zeroX}
          y2={height - pad.bottom}
          stroke="var(--kb-line-strong)"
          strokeWidth={1}
        />
      )}
      {data.data.map((item, idx) => {
        const y = pad.top + idx * rowH;
        const barY = y + 7;
        const barH = 18;
        const xVal = xFor(item.value);
        const barX = Math.min(zeroX, xVal);
        const barW = Math.max(3, Math.abs(xVal - zeroX));
        const key = `hbar-${idx}`;
        const isActive = activeKey === key;
        const dimmed = activeKey !== null && !isActive;
        const color = CHART_PALETTE[0];
        const readout: ActiveReadout = {
          label: item.label,
          value: item.value,
          ...(item.note ? { note: item.note } : {}),
          color,
        };

        return (
          <g
            key={key}
            tabIndex={0}
            role="button"
            aria-label={`${item.label}: ${formatMetricValue(item.value, data.unit)}`}
            className="cursor-pointer outline-none"
            onMouseEnter={() => onSelect(key, readout)}
            onFocus={() => onSelect(key, readout)}
            onBlur={() => onSelect(null, null)}
          >
            <text
              x={pad.left - 12}
              y={barY + barH / 2 + 4}
              textAnchor="end"
              fontSize={12}
              fill={isActive ? 'var(--kb-fg)' : 'var(--kb-fg-muted)'}
              fontWeight={isActive ? 600 : 400}
            >
              <title>{item.label}</title>
              {truncateText(item.label, 14)}
            </text>
            <rect x={pad.left} y={barY} width={plotW} height={barH} rx={4} fill="var(--kb-subtle)" />
            <rect
              x={barX}
              y={barY}
              width={barW}
              height={barH}
              rx={4}
              fill={color}
              opacity={dimmed ? 0.45 : 1}
              className="transition-opacity duration-150"
            />
            <text
              x={pad.left + plotW + 10}
              y={barY + barH / 2 + 4}
              textAnchor="start"
              fontSize={12}
              fill="var(--kb-fg)"
              fontWeight={500}
              className="tabular-nums"
            >
              {formatMetricValue(item.value, data.unit)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
