import { isImeComposing } from '@dontskb/editor/browser/ime';
import { syntaxLanguageLabel, syntaxLanguages } from '@dontskb/editor/browser/syntax-languages';
import { Button } from '@dontskb/ui/kit/button';
import { DropdownMenuItem as MenuItem } from '@dontskb/ui/kit/dropdown-menu';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import {
  CornerDownLeft as ArrowElbowDownLeftIcon,
  ArrowRightLeft,
  Check as CheckIcon,
  Code as CodeIcon,
  Copy as CopyIcon,
  Download as DownloadSimpleIcon,
  Workflow as GraphIcon,
  Network,
} from 'lucide-react';
import type { MindMapBlockData, MindMapLayout } from '../../rich-blocks';
import { BlockOptionsMenu } from '../menus/block-options-menu';

const plainTextOption = '__plain__';

export function CodeBlockToolbar({
  editable,
  language,
  knownLanguage,
  isMermaid,
  isRichBlock,
  isMindMap,
  isVisualBlock,
  visualKindLabel,
  showDiagram,
  sourceDrawer,
  wrap,
  canCollapse,
  isCollapsed,
  copyStatus,
  svgUrl,
  mindMapData,
  onLanguageChange,
  onViewChange,
  onMindMapLayoutChange,
  onExportMindMapSvg,
  onCopyCode,
  onToggleWrap,
  onToggleSourceDrawer,
  onToggleCollapsed,
}: {
  editable: boolean;
  language: string;
  knownLanguage: boolean;
  isMermaid: boolean;
  isRichBlock: boolean;
  isMindMap: boolean;
  isVisualBlock: boolean;
  visualKindLabel: string;
  showDiagram: boolean;
  sourceDrawer: boolean;
  wrap: boolean;
  canCollapse: boolean;
  isCollapsed: boolean;
  copyStatus: 'copied' | 'failed' | null;
  svgUrl: string | null;
  mindMapData: MindMapBlockData | null;
  onLanguageChange: (resolved: string | null) => void;
  onViewChange: (next: 'source' | 'diagram') => void;
  onMindMapLayoutChange: (layout: MindMapLayout) => void;
  onExportMindMapSvg: () => void;
  onCopyCode: () => void;
  onToggleWrap: () => void;
  onToggleSourceDrawer: () => void;
  onToggleCollapsed: () => void;
}) {
  const downloadMermaidSvg = () => {
    if (!svgUrl) return;
    const anchor = document.createElement('a');
    anchor.href = svgUrl;
    anchor.download = 'diagram.svg';
    anchor.click();
  };

  return (
    <div
      className={`code-block-toolbar flex min-w-0 flex-wrap items-center justify-end gap-1 border-b-[0.5px] px-3 py-1.5 font-kb-ui text-[12px] [&_button]:h-7 [&_button]:rounded-full [&_button]:text-[12px] ${
        isVisualBlock
          ? 'border-kb-hairline bg-kb-well/60 text-kb-ink-2'
          : 'border-kb-hairline bg-kb-code-head text-kb-code-muted [&_.block-options-trigger]:text-kb-code-muted [&_.block-options-trigger:hover]:bg-kb-hover [&_.block-options-trigger:hover]:text-kb-code-fg'
      }`}
      contentEditable={false}
    >
      {isMindMap && showDiagram ? (
        <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 rounded-full bg-kb-well px-2.5 py-0.5 text-[11.5px] font-medium text-kb-ink">
          <Network size={13} aria-hidden="true" className="shrink-0 text-kb-amber" />
          <span className="truncate">思维导图{mindMapData ? ` · ${mindMapData.nodeCount} 个节点` : ''}</span>
        </span>
      ) : null}
      {editable && !showDiagram ? (
        <label>
          <span className="sr-only">代码语言</span>
          <Select
            value={language || plainTextOption}
            onValueChange={nextLanguage => onLanguageChange(nextLanguage === plainTextOption ? null : nextLanguage)}
          >
            <SelectTrigger
              size="sm"
              onKeyDownCapture={event => {
                if (isImeComposing(event)) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              aria-label="代码语言"
              className={`ml-auto h-7 max-w-full border-transparent bg-transparent px-2 text-[12px] font-kb-mono hover:border-transparent ${
                isVisualBlock
                  ? 'text-kb-fg hover:bg-kb-hover focus-visible:bg-kb-hover'
                  : 'text-kb-code-fg hover:bg-kb-hover focus-visible:bg-kb-hover [&_svg]:text-kb-code-muted'
              }`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!knownLanguage ? <SelectItem value={language}>{syntaxLanguageLabel(language)}</SelectItem> : null}
              {syntaxLanguages.map(item => (
                <SelectItem key={item.value} value={item.value || plainTextOption}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      ) : !isVisualBlock ? (
        <span className="code-block-language ml-auto font-kb-mono font-medium text-kb-code-fg">
          {syntaxLanguageLabel(language)}
        </span>
      ) : null}
      {isVisualBlock ? (
        <div
          className="code-block-view-switch"
          onKeyDownCapture={event => {
            if (isImeComposing(event)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <Segmented
            aria-label={isMermaid ? 'Mermaid 显示方式' : `${visualKindLabel}显示方式`}
            size="sm"
            value={showDiagram ? 'diagram' : 'source'}
            options={
              isMermaid
                ? [
                    { value: 'diagram', label: '查看图表' },
                    { value: 'source', label: '查看源码' },
                  ]
                : [
                    { value: 'diagram', label: '视图' },
                    { value: 'source', label: '源码' },
                  ]
            }
            onValueChange={onViewChange}
          />
        </div>
      ) : null}
      {isMindMap && editable && showDiagram && mindMapData ? (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          aria-label="切换思维导图布局"
          title="切换向右大纲或双向发散"
          className="hidden gap-1 px-2.5 text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink sm:inline-flex"
          onClick={() => onMindMapLayoutChange(mindMapData.layout === 'both' ? 'right' : 'both')}
        >
          <ArrowRightLeft size={13} aria-hidden="true" />
          <span>{mindMapData.layout === 'both' ? '双向发散' : '向右大纲'}</span>
        </Button>
      ) : null}
      {isMermaid && showDiagram ? (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={!svgUrl}
          aria-label="导出 SVG"
          title="导出 SVG"
          className="size-7 p-0 text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg"
          onClick={downloadMermaidSvg}
        >
          <DownloadSimpleIcon size={15} aria-hidden="true" />
        </Button>
      ) : null}
      <BlockOptionsMenu
        label={isMermaid ? 'Mermaid 更多操作' : isRichBlock ? `${visualKindLabel}更多操作` : '代码块更多操作'}
      >
        {isMermaid ? (
          <MenuItem disabled={!svgUrl} onSelect={downloadMermaidSvg}>
            <DownloadSimpleIcon size={15} aria-hidden="true" />
            导出 SVG
          </MenuItem>
        ) : null}
        {isMindMap && mindMapData ? (
          <MenuItem onSelect={onExportMindMapSvg}>
            <DownloadSimpleIcon size={16} aria-hidden="true" />
            导出 SVG
          </MenuItem>
        ) : null}
        {isMindMap && editable && mindMapData ? (
          <MenuItem onSelect={() => onMindMapLayoutChange(mindMapData.layout === 'both' ? 'right' : 'both')}>
            <ArrowRightLeft size={16} aria-hidden="true" />
            {mindMapData.layout === 'both' ? '切换为向右大纲' : '切换为双向发散'}
          </MenuItem>
        ) : null}
        <MenuItem onSelect={onCopyCode}>
          <CopyIcon size={16} aria-hidden="true" />
          复制代码
        </MenuItem>
        {isVisualBlock ? (
          <MenuItem onSelect={() => onViewChange(showDiagram ? 'source' : 'diagram')}>
            {showDiagram ? <CodeIcon size={16} aria-hidden="true" /> : <GraphIcon size={16} aria-hidden="true" />}
            {isMermaid
              ? showDiagram
                ? '查看 Mermaid 源码'
                : '查看 Mermaid 图表'
              : showDiagram
                ? '查看源码'
                : '查看视图'}
          </MenuItem>
        ) : (
          <MenuItem aria-pressed={wrap} onSelect={onToggleWrap}>
            <ArrowElbowDownLeftIcon size={16} aria-hidden="true" />
            {wrap ? '关闭自动换行' : '开启自动换行'}
          </MenuItem>
        )}
        {isVisualBlock && showDiagram ? (
          <MenuItem aria-expanded={sourceDrawer} onSelect={onToggleSourceDrawer}>
            <CodeIcon size={16} aria-hidden="true" />
            {isMermaid
              ? sourceDrawer
                ? '收起 Mermaid DSL 片段'
                : '查看嵌入式 Mermaid DSL 片段'
              : sourceDrawer
                ? '收起源码片段'
                : '编辑源码片段'}
          </MenuItem>
        ) : null}
        {!isVisualBlock && canCollapse ? (
          <MenuItem onSelect={onToggleCollapsed}>{isCollapsed ? '展开代码' : '收起代码'}</MenuItem>
        ) : null}
      </BlockOptionsMenu>
      {!showDiagram ? (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className={`code-block-wrap ${
            isVisualBlock
              ? 'text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink aria-pressed:bg-kb-well aria-pressed:text-kb-amber'
              : 'text-kb-code-muted hover:bg-kb-hover hover:text-kb-code-fg aria-pressed:bg-kb-accent-soft aria-pressed:text-kb-accent-fg aria-pressed:hover:bg-kb-accent-soft aria-pressed:hover:text-kb-accent-fg'
          }`}
          aria-label="自动换行"
          aria-pressed={wrap}
          title="超长行按代码块宽度折行，不改变代码内容"
          onClick={onToggleWrap}
        >
          <ArrowElbowDownLeftIcon size={16} aria-hidden="true" />
          <span>自动换行</span>
        </Button>
      ) : null}
      {!showDiagram || (isRichBlock && !isMindMap) ? (
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className={`code-block-copy ${
            isVisualBlock
              ? 'text-kb-fg-muted hover:bg-kb-hover hover:text-kb-fg data-[copied=true]:bg-kb-success-tint data-[copied=true]:text-kb-success'
              : 'text-kb-code-muted hover:bg-kb-hover hover:text-kb-code-fg data-[copied=true]:bg-kb-success-tint data-[copied=true]:text-kb-success'
          }`}
          data-copied={copyStatus === 'copied'}
          onClick={onCopyCode}
          aria-label="复制代码"
        >
          {copyStatus === 'copied' ? (
            <CheckIcon size={16} aria-hidden="true" />
          ) : (
            <CopyIcon size={16} aria-hidden="true" />
          )}
          <span>{copyStatus === 'copied' ? '已复制' : '复制'}</span>
        </Button>
      ) : null}
      {copyStatus === 'copied' ? (
        <span className="sr-only" role="status">
          已复制
        </span>
      ) : null}
    </div>
  );
}
