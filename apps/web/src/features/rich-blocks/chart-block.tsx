import type { ChartBlockData } from '@dontskb/editor/rich-blocks';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { useId, useState } from 'react';
import { BarAndLineSvg, HorizontalBarSvg } from './chart-bar-line-svg';
import { PieSvg } from './chart-pie-svg';
import { type ActiveReadout, formatMetricValue, isMultiSeries, paletteColor } from './chart-utils';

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
            className="flex min-h-8 min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-kb-well/80 px-3.5 py-1.5 text-xs"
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
