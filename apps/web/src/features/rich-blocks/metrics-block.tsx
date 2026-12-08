import {
  type MetricsBlockData,
  type MetricTrend,
  resolveMetricsPreferredColumns,
} from '@dontskb/editor/rich-blocks';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useId } from 'react';

const GRID_COLUMNS: Record<1 | 2 | 3 | 4, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 @[460px]:grid-cols-2',
  3: 'grid-cols-1 @[460px]:grid-cols-2 @[720px]:grid-cols-3',
  4: 'grid-cols-1 @[460px]:grid-cols-2 @[720px]:grid-cols-3 @[960px]:grid-cols-4',
};

const CARD_ROW_SPAN: Record<2 | 3 | 4, string> = {
  2: 'row-span-2 grid-rows-subgrid',
  3: 'row-span-3 grid-rows-subgrid',
  4: 'row-span-4 grid-rows-subgrid',
};

function TrendBadge({ delta, trend = 'neutral' }: { delta: string; trend?: MetricTrend | undefined }) {
  const toneClass =
    trend === 'up'
      ? 'bg-kb-success-tint text-kb-success'
      : trend === 'down'
        ? 'bg-kb-danger-tint text-kb-danger'
        : 'bg-kb-subtle text-kb-fg-muted';

  const Icon = trend === 'up' ? TrendingUp : trend === 'down' ? TrendingDown : Minus;

  return (
    <span
      data-trend={trend}
      className={`inline-flex max-w-full items-start gap-1 rounded-lg px-2 py-0.5 text-[11.5px] font-medium leading-snug tabular-nums ${toneClass}`}
    >
      <Icon aria-hidden="true" className="mt-[2.5px] size-3 shrink-0" />
      <span className="min-w-0 break-words">{delta}</span>
    </span>
  );
}

export function MetricsBlock({ data }: { data: MetricsBlockData }) {
  const titleId = useId();
  const preferredColumns = resolveMetricsPreferredColumns(data);
  const gridClass = GRID_COLUMNS[preferredColumns];
  const hasDelta = data.items.some(item => Boolean(item.delta));
  const hasNote = data.items.some(item => Boolean(item.note));
  const rowTracks = (2 + (hasDelta ? 1 : 0) + (hasNote ? 1 : 0)) as 2 | 3 | 4;

  return (
    <section aria-labelledby={data.title ? titleId : undefined} className="grid min-w-0 gap-3">
      {(data.title || data.subtitle) && (
        <div className="min-w-0">
          {data.title && (
            <h3 id={titleId} className="m-0 text-[15px] font-semibold leading-snug text-kb-fg">
              {data.title}
            </h3>
          )}
          {data.subtitle && <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">{data.subtitle}</p>}
        </div>
      )}

      <div className="@container min-w-0">
        <div
          data-columns={preferredColumns}
          data-row-tracks={rowTracks}
          className={`grid gap-2.5 ${gridClass}`}
        >
          {data.items.map((item, idx) => (
            <article
              key={`${item.label}-${idx}`}
              className={`@container/metric-card grid min-w-0 content-start gap-y-2 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/55 p-4 ${CARD_ROW_SPAN[rowTracks]}`}
            >
              <div className="row-start-1 min-w-0 text-[12.5px] font-semibold leading-snug text-kb-ink-2 text-pretty break-words">
                {item.label}
              </div>

              <div className="row-start-2 min-w-0 text-[clamp(1.125rem,0.75rem+3.2cqi,1.5rem)] font-semibold leading-[1.2] tracking-[-0.02em] text-kb-ink tabular-nums text-balance break-words">
                {typeof item.value === 'number' ? item.value.toLocaleString('zh-CN') : item.value}
              </div>

              {item.delta && (
                <div className="row-start-3 min-w-0 self-start">
                  <TrendBadge delta={item.delta} trend={item.trend} />
                </div>
              )}

              {item.note && (
                <p
                  className={`m-0 min-w-0 text-xs leading-relaxed text-kb-ink-2 text-pretty break-words ${hasDelta ? 'row-start-4' : 'row-start-3'}`}
                >
                  {item.note}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
