import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useId } from 'react';
import type { MetricsBlockData, MetricTrend } from '@dontskb/editor/rich-blocks';

const GRID_COLUMNS: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
};

function resolveGridClass(data: MetricsBlockData): string {
  if (data.columns) return GRID_COLUMNS[data.columns];
  if (data.items.length === 1) return 'grid-cols-1';
  if (data.items.length === 2 || data.items.length === 4) return GRID_COLUMNS[2];
  return GRID_COLUMNS[3];
}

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
      className={`inline-flex shrink-0 items-center gap-1 rounded-kb-menu-item px-1.5 py-0.5 text-[11.5px] font-medium tabular-nums ${toneClass}`}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{delta}</span>
    </span>
  );
}

export function MetricsBlock({ data }: { data: MetricsBlockData }) {
  const titleId = useId();
  const gridClass = resolveGridClass(data);

  return (
    <section aria-labelledby={data.title ? titleId : undefined} className="grid gap-3">
      {(data.title || data.subtitle) && (
        <div>
          {data.title && (
            <h3 id={titleId} className="m-0 text-[15px] font-semibold leading-snug text-kb-fg">
              {data.title}
            </h3>
          )}
          {data.subtitle && <p className="m-0 mt-0.5 text-xs text-kb-fg-muted">{data.subtitle}</p>}
        </div>
      )}

      <div className={`grid gap-2.5 ${gridClass}`}>
        {data.items.map((item, idx) => (
          <article
            key={`${item.label}-${idx}`}
            className="flex flex-col justify-between gap-2 rounded-kb-control border border-kb-line-strong/60 bg-kb-sidebar/70 p-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-medium leading-snug text-kb-fg-muted">{item.label}</span>
              {item.delta && <TrendBadge delta={item.delta} trend={item.trend} />}
            </div>

            <div className="text-[22px] font-semibold leading-tight tracking-tight text-kb-fg tabular-nums">
              {typeof item.value === 'number' ? item.value.toLocaleString('zh-CN') : item.value}
            </div>

            {item.note && <p className="m-0 text-xs leading-relaxed text-kb-fg-muted">{item.note}</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
