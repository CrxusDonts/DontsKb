import { parseRichBlock, richBlockFormatHint, richBlockKindLabel } from '@dontskb/editor/rich-blocks';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { ChartBlock } from './chart-block';
import { MetricsBlock } from './metrics-block';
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
          className="flex items-center gap-2.5 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/60 px-4 py-3 text-[13px] text-kb-ink-2"
        >
          <Spinner />
          <span>正在生成{kindLabel}内容…</span>
        </div>
      );
    }

    return (
      <div className="grid gap-2.5 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/55 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-kb-accent-fg">
            {kindLabel}格式暂无法渲染：{parsed.error}
          </span>
        </div>
        <p className="m-0 text-xs leading-relaxed text-kb-ink-2">{richBlockFormatHint(language)}</p>
        <pre className="m-0 overflow-x-auto rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface-solid p-3.5 font-kb-mono text-xs leading-relaxed text-kb-ink">
          <code>{source}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="rounded-kb-tile bg-kb-reading-surface-solid p-4 text-kb-ink">
      {parsed.language === 'dontskb-chart' && <ChartBlock data={parsed.data} />}
      {parsed.language === 'dontskb-metrics' && <MetricsBlock data={parsed.data} />}
      {parsed.language === 'dontskb-timeline' && <TimelineBlock data={parsed.data} />}
      {parsed.language === 'dontskb-tabs' && <TabsBlock data={parsed.data} />}
    </div>
  );
}
