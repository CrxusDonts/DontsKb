import type { ChartBlockData, ChartBlockMultiData, ChartBlockSingleData } from '@dontskb/editor/rich-blocks';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { useId, useMemo, useState } from 'react';

const CHART_PALETTE = [
  'var(--kb-amber)',
  'var(--kb-ink)',
  'var(--kb-ink-2)',
  'var(--kb-glow)',
  'var(--kb-ink-3)',
  'var(--kb-accent-fg)',
] as const;

function paletteColor(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length] ?? CHART_PALETTE[0];
}

interface ActiveReadout {
  label: string;
  seriesName?: string;
  value: number;
  percentage?: number;
  note?: string;
  color: string;
}

const numberFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

function formatMetricValue(value: number, unit?: string): string {
  const formatted = numberFormatter.format(value);
  if (!unit) return formatted;
  if (unit.startsWith('%') || unit.startsWith('°')) return `${formatted}${unit}`;
  return `${formatted} ${unit}`;
}

function truncateLabel(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
}

function computeScaleBounds(values: number[]): { min: number; max: number; ticks: number[] } {
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(0, ...values);
  const span = rawMax - rawMin || 1;
  const roughStep = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const residual = roughStep / magnitude;
  const niceFactor = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  const step = niceFactor * magnitude;

  const min = rawMin < 0 ? Math.floor(rawMin / step) * step : 0;
  const max = rawMax > 0 ? Math.ceil(rawMax / step) * step : 0;
  const safeMax = max === min ? min + step : max;

  const ticks: number[] = [];
  const count = Math.max(1, Math.round((safeMax - min) / step));
  for (let i = 0; i <= count; i++) {
    ticks.push(Number((min + i * step).toFixed(6)));
  }
  return { min, max: safeMax, ticks };
}

function isMultiSeries(data: ChartBlockData): data is ChartBlockMultiData {
  return 'series' in data;
}

function describePieSlice(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
) {
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function BarAndLineSvg({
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
      className="block h-auto w-full select-none overflow-visible text-kb-fg"
      onMouseLeave={() => onSelect(null, null)}
    >
      {/* 水平网格线与纵轴刻度 */}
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
              {numberFormatter.format(tick)}
            </text>
          </g>
        );
      })}

      {/* 柱状图 */}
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

      {/* 折线图 */}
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

      {/* 横轴分类标签 */}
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
            {truncateLabel(category, labelCharBudget)}
          </text>
        );
      })}
    </svg>
  );
}

function HorizontalBarSvg({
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
      className="block h-auto w-full select-none text-kb-fg"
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
              {truncateLabel(item.label, 14)}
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

function PieSvg({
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
        className="mx-auto block h-auto w-full max-w-[272px] select-none text-kb-fg"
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
          {activeSlice ? truncateLabel(activeSlice.item.label, 10) : '合计'}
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

function ChartDataTable({ data }: { data: ChartBlockData }) {
  if (isMultiSeries(data)) {
    return (
      <div className="overflow-x-auto rounded-kb-tile border-[0.5px] border-kb-hairline">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b-[0.5px] border-kb-hairline bg-kb-well/60 text-xs font-semibold text-kb-ink-2">
              <th className="px-3 py-2">分类</th>
              {data.series.map((s, idx) => (
                <th key={`${s.name}-${idx}`} className="px-3 py-2 text-right">
                  {s.name}
                  {data.unit ? ` (${data.unit})` : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.categories.map((cat, catIdx) => (
              <tr key={`${cat}-${catIdx}`} className="border-b border-kb-line/70 last:border-b-0">
                <td className="px-3 py-2 font-medium text-kb-fg">{cat}</td>
                {data.series.map((s, sIdx) => (
                  <td key={`${s.name}-${sIdx}`} className="px-3 py-2 text-right font-kb-mono text-kb-fg tabular-nums">
                    {formatMetricValue(s.values[catIdx] ?? 0, data.unit)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const hasNotes = data.data.some(item => Boolean(item.note));
  const isPie = data.type === 'pie';
  const total = isPie ? data.data.reduce((sum, item) => sum + item.value, 0) : 0;

  return (
    <div className="overflow-x-auto rounded-kb-tile border-[0.5px] border-kb-hairline">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b-[0.5px] border-kb-hairline bg-kb-well/60 text-xs font-semibold text-kb-ink-2">
            <th className="px-3 py-2">项目</th>
            <th className="px-3 py-2 text-right">数值{data.unit ? ` (${data.unit})` : ''}</th>
            {isPie && <th className="px-3 py-2 text-right">占比</th>}
            {hasNotes && <th className="px-3 py-2">说明</th>}
          </tr>
        </thead>
        <tbody>
          {data.data.map((item, idx) => (
            <tr key={`${item.label}-${idx}`} className="border-b border-kb-line/70 last:border-b-0">
              <td className="px-3 py-2 font-medium text-kb-fg">{item.label}</td>
              <td className="px-3 py-2 text-right font-kb-mono text-kb-fg tabular-nums">
                {formatMetricValue(item.value, data.unit)}
              </td>
              {isPie && (
                <td className="px-3 py-2 text-right font-kb-mono text-kb-fg-muted tabular-nums">
                  {total > 0 ? `${((item.value / total) * 100).toFixed(1)}%` : '0.0%'}
                </td>
              )}
              {hasNotes && <td className="px-3 py-2 text-kb-fg-muted">{item.note ?? '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartBlock({ data }: { data: ChartBlockData }) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [readout, setReadout] = useState<ActiveReadout | null>(null);
  const titleId = useId();

  const handleSelect = (key: string | null, nextReadout: ActiveReadout | null) => {
    setActiveKey(key);
    setReadout(nextReadout);
  };

  return (
    <section aria-labelledby={data.title ? titleId : undefined} className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {data.title && (
            <h3 id={titleId} className="m-0 text-[15px] font-semibold leading-snug text-kb-fg">
              {data.title}
            </h3>
          )}
          {data.subtitle && <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">{data.subtitle}</p>}
        </div>

        <Segmented<'chart' | 'table'>
          aria-label="图表视图切换"
          size="sm"
          value={mode}
          onValueChange={next => {
            setMode(next);
            if (next === 'table') handleSelect(null, null);
          }}
          options={[
            { value: 'chart', label: '图表' },
            { value: 'table', label: '数据表' },
          ]}
        />
      </div>

      {mode === 'chart' ? (
        <div className="grid gap-2.5">
          {isMultiSeries(data) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-kb-fg-muted">
              {data.series.map((series, idx) => (
                <span key={`${series.name}-${idx}`} className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: paletteColor(idx) }} />
                  <span>{series.name}</span>
                </span>
              ))}
            </div>
          )}

          {data.type === 'pie' && !isMultiSeries(data) ? (
            <PieSvg data={data} activeKey={activeKey} onSelect={handleSelect} />
          ) : data.type === 'horizontal-bar' && !isMultiSeries(data) ? (
            <HorizontalBarSvg data={data} activeKey={activeKey} onSelect={handleSelect} />
          ) : (
            <BarAndLineSvg data={data} activeKey={activeKey} onSelect={handleSelect} />
          )}

          <div
            role="status"
            aria-live="polite"
            className="flex min-h-8 flex-wrap items-center justify-between gap-2 rounded-full bg-kb-well/80 px-3.5 py-1.5 text-xs"
          >
            {readout ? (
              <>
                <span className="inline-flex min-w-0 items-center gap-2 text-kb-fg">
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: readout.color }} />
                  <span className="font-medium">{readout.label}</span>
                  {readout.seriesName && <span className="text-kb-fg-muted">· {readout.seriesName}</span>}
                  {readout.note && <span className="text-kb-fg-muted">（{readout.note}）</span>}
                </span>
                <span className="font-kb-mono font-semibold text-kb-fg tabular-nums">
                  {formatMetricValue(readout.value, data.unit)}
                  {readout.percentage !== undefined ? ` (${readout.percentage.toFixed(1)}%)` : ''}
                </span>
              </>
            ) : (
              <span className="text-kb-fg-faint">悬停或聚焦图表数据点以查看详细数值</span>
            )}
          </div>
        </div>
      ) : (
        <ChartDataTable data={data} />
      )}
    </section>
  );
}
