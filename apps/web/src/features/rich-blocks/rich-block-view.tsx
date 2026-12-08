import {
  type MindMapBlockData,
  type MindMapLayout,
  parseRichBlock,
  richBlockFormatHint,
  richBlockKindLabel,
} from '@dontskb/editor/rich-blocks';
import { Spinner } from '@dontskb/ui/kit/spinner';
import { ChartBlock } from './chart-block';
import { MetricsBlock } from './metrics-block';
import { MindMapBlock } from './mindmap-block';
import { TabsBlock } from './tabs-block';
import { TimelineBlock } from './timeline-block';

export interface RichBlockViewProps {
  language: string;
  source: string;
  streaming?: boolean;
  compact?: boolean;
  editable?: boolean;
  fillHeight?: boolean;
  onMindMapChange?: ((next: MindMapBlockData) => void) | undefined;
  onMindMapUndo?: (() => void) | undefined;
  onMindMapRedo?: (() => void) | undefined;
  onMindMapLayoutChange?: ((layout: MindMapLayout) => void) | undefined;
}

export function RichBlockView({
  language,
  source,
  streaming = false,
  compact = false,
  editable = false,
  fillHeight = false,
  onMindMapChange,
  onMindMapUndo,
  onMindMapRedo,
  onMindMapLayoutChange,
}: RichBlockViewProps) {
  const parsed = parseRichBlock(language, source, { streaming });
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
      <div className="grid grid-cols-1 min-w-0 max-w-full gap-2.5 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/55 p-4">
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

  if (parsed.language === 'dontskb-mindmap') {
    return (
      <div className={`min-w-0 max-w-full bg-kb-reading-surface-solid text-kb-ink ${fillHeight ? 'h-full' : ''}`}>
        <MindMapBlock
          data={parsed.data}
          editable={editable}
          compact={compact}
          fillHeight={fillHeight}
          onChange={onMindMapChange}
          onUndo={onMindMapUndo}
          onRedo={onMindMapRedo}
          onLayoutChange={onMindMapLayoutChange}
        />
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full rounded-kb-tile bg-kb-reading-surface-solid p-4 text-kb-ink">
      {parsed.language === 'dontskb-chart' && <ChartBlock data={parsed.data} />}
      {parsed.language === 'dontskb-metrics' && <MetricsBlock data={parsed.data} />}
      {parsed.language === 'dontskb-timeline' && <TimelineBlock data={parsed.data} />}
      {parsed.language === 'dontskb-tabs' && <TabsBlock data={parsed.data} />}
    </div>
  );
}
