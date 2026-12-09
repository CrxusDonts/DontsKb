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

export function isLikelyTruncatedJson(source: string): boolean {
  const trimmed = source.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return false;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length === 0 || stack[stack.length - 1] !== ch) {
        return false;
      }
      stack.pop();
    }
  }
  return inString || stack.length > 0;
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

    const isTruncated = parsed.language !== 'dontskb-mindmap' && isLikelyTruncatedJson(source);
    const errorReason = isTruncated ? '内容未完整输出（可能被截断）' : parsed.error;

    return (
      <div
        data-rich-block-error={isTruncated ? 'truncated' : 'invalid'}
        className="grid grid-cols-1 min-w-0 max-w-full gap-2.5 rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-well/55 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-kb-accent-fg">
            {kindLabel}格式暂无法渲染：{errorReason}
          </span>
        </div>
        {isTruncated && (
          <p className="m-0 text-xs leading-relaxed text-kb-ink-2">
            该结构化块在生成末尾中断，JSON 未完整闭合；可继续生成，或参考下方已输出内容。
          </p>
        )}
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
