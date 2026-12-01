import { ChartBlock } from './chart-block';
import { MetricsBlock } from './metrics-block';
import { parseRichBlock, richBlockFormatHint, richBlockKindLabel } from '@dontskb/editor/rich-blocks';
import { TabsBlock } from './tabs-block';
import { TimelineBlock } from './timeline-block';

export interface RichBlockViewProps {
  language: string;
  source: string;
  streaming?: boolean;
}

export function RichBlockView({ language, source, streaming = false }: RichBlockViewProps) {
  const parsed = parseRichBlock(language, source);
  const kindLabel = richBlockKindLabel(language);

  if (!parsed.ok) {
    if (streaming) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 rounded-kb-card border border-kb-line bg-kb-sidebar/70 px-4 py-3 text-[13px] text-kb-fg-muted"
        >
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-kb-accent motion-safe:animate-pulse" />
          <span>正在生成{kindLabel}内容…</span>
        </div>
      );
    }

    return (
      <div className="grid gap-2.5 rounded-kb-card border border-kb-line-strong/70 bg-kb-sidebar/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-kb-warning">
            {kindLabel}格式暂无法渲染：{parsed.error}
          </span>
        </div>
        <p className="m-0 text-xs leading-relaxed text-kb-fg-muted">{richBlockFormatHint(language)}</p>
        <pre className="m-0 overflow-x-auto rounded-kb-control border border-kb-line bg-kb-surface p-3 font-kb-mono text-xs leading-relaxed text-kb-fg">
          <code>{source}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="rounded-kb-card bg-kb-surface p-4 text-kb-fg">
      {parsed.language === 'dontskb-chart' && <ChartBlock data={parsed.data} />}
      {parsed.language === 'dontskb-metrics' && <MetricsBlock data={parsed.data} />}
      {parsed.language === 'dontskb-timeline' && <TimelineBlock data={parsed.data} />}
      {parsed.language === 'dontskb-tabs' && <TabsBlock data={parsed.data} />}
    </div>
  );
}
