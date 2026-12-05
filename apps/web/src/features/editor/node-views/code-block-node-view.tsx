import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { DropdownMenuItem as MenuItem } from '@dontskb/ui/kit/dropdown-menu';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dontskb/ui/kit/select';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import {
  ArrowRightLeft,
  CornerDownLeft as ArrowElbowDownLeftIcon,
  ChevronRight as CaretRightIcon,
  Check as CheckIcon,
  Code as CodeIcon,
  Copy as CopyIcon,
  Download as DownloadSimpleIcon,
  Workflow as GraphIcon,
  ListTree,
  Network,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ImagePresentationFrame } from '../../assets/image-controls';
import {
  isDontskbRichBlockLanguage,
  type MindMapBlockData,
  type MindMapLayout,
  mindMapToOutlineBlocks,
  parseMindMapMarkdown,
  RichBlockView,
  richBlockKindLabel,
  serializeMindMapMarkdown,
} from '../../rich-blocks';
import { useEditorEditable } from '../editability-context';
import { BlockOptionsMenu } from '../menus/block-options-menu';
import { MermaidPreview } from './mermaid-preview';
import '../editor-content.css';
import {
  editorCodeHighlighter,
  normalizeSyntaxLanguage,
  syntaxLanguageLabel,
  syntaxLanguages,
} from '@dontskb/editor/browser/syntax-languages';

type CopyStatus = 'copied' | 'failed' | null;
const plainTextOption = '__plain__';

export function CodeBlockNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const editable = useEditorEditable(editor);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>(null);
  const [wrap, setWrap] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const lineCount = node.textContent.split('\n').length;
  const canCollapse = lineCount > 16;
  const isCollapsed = canCollapse && collapsed;
  const language = normalizeSyntaxLanguage(node.attrs.language);
  const knownLanguage = syntaxLanguages.some(item => item.value === language);
  const isMermaid = language.toLowerCase() === 'mermaid';
  const isRichBlock = isDontskbRichBlockLanguage(language);
  const isMindMap = language === 'dontskb-mindmap';
  const isVisualBlock = isMermaid || isRichBlock;
  const visualKindLabel = isMermaid ? 'Mermaid' : isRichBlock ? richBlockKindLabel(language) : '代码块';
  const [view, setView] = useState<'source' | 'diagram'>(() => (node.textContent.trim() ? 'diagram' : 'source'));
  const showDiagram = isVisualBlock && view === 'diagram';
  const [svgUrl, setSvgUrl] = useState<string | null>(null);
  const [sourceDrawer, setSourceDrawer] = useState(false);
  const [viewInteracted, setViewInteracted] = useState(false);
  const [outlineNotice, setOutlineNotice] = useState<string | null>(null);
  const focusSource = useRef(false);
  const blockRootRef = useRef<HTMLDivElement | null>(null);

  const parsedMindMap = useMemo(
    () => (isMindMap ? parseMindMapMarkdown(node.textContent) : null),
    [isMindMap, node.textContent],
  );

  useEffect(() => {
    if (!outlineNotice) return;
    const timer = setTimeout(() => setOutlineNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [outlineNotice]);

  const commitMindMapSource = useCallback(
    (nextData: MindMapBlockData) => {
      const position = getPos();
      if (!editor.isEditable || typeof position !== 'number') return;
      const current = editor.state.doc.nodeAt(position);
      if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
      const nextSource = serializeMindMapMarkdown(nextData);
      if (nextSource === current.textContent) return;
      const tr = closeHistory(editor.state.tr).replaceWith(
        position + 1,
        position + current.nodeSize - 1,
        editor.state.schema.text(nextSource),
      );
      editor.view.dispatch(tr);
      editor.view.dispatch(closeHistory(editor.state.tr));
    },
    [editor, getPos, node.attrs.blockId],
  );

  const handleMindMapLayoutChange = useCallback(
    (layout: MindMapLayout) => {
      if (!parsedMindMap?.ok) return;
      commitMindMapSource({ ...parsedMindMap.data, layout });
    },
    [parsedMindMap, commitMindMapSource],
  );

  const handleExpandMindMapToOutline = useCallback(() => {
    const position = getPos();
    if (!editor.isEditable || typeof position !== 'number' || !parsedMindMap?.ok) return;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
    const outlineBlocks = mindMapToOutlineBlocks(parsedMindMap.data);
    if (outlineBlocks.length === 0) {
      setOutlineNotice('先添加分支节点，再展开为正文大纲');
      return;
    }
    const pmNodes = outlineBlocks.map(block => editor.state.schema.nodeFromJSON(block));
    const insertPos = position + current.nodeSize;
    const tr = closeHistory(editor.state.tr).insert(insertPos, pmNodes);
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
    setOutlineNotice('已展开为正文大纲');
  }, [editor, getPos, node.attrs.blockId, parsedMindMap]);

  const handleExportMindMapSvg = useCallback(async () => {
    if (!parsedMindMap?.ok) return;
    const [{ renderMindMapToSvg }, { resolveWorkspaceMindMapTheme }] = await Promise.all([
      import('@dontskb/editor/browser/mindmap-svg-export'),
      import('@dontskb/editor/browser/mindmap-adapter'),
    ]);
    const { tokens } = resolveWorkspaceMindMapTheme(blockRootRef.current);
    const svg = renderMindMapToSvg(parsedMindMap.data, tokens);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'mindmap.svg';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [parsedMindMap]);

  useLayoutEffect(() => {
    if (!focusSource.current || showDiagram || isCollapsed) return;
    focusSource.current = false;
    const position = getPos();
    if (editor.isEditable && typeof position === 'number') {
      editor.commands.setTextSelection(position + 1);
      editor.view.focus();
    }
  }, [editor, getPos, showDiagram, isCollapsed]);

  useEffect(() => {
    const revealSelection = () => {
      const position = getPos();
      const { selection } = editor.state;
      if (
        editor.isEditable &&
        editor.view.hasFocus() &&
        editor.view.dom.ownerDocument.activeElement === editor.view.dom &&
        typeof position === 'number' &&
        selection.$from.parent.type.name === 'codeBlock' &&
        selection.to > position &&
        selection.from < position + node.nodeSize
      ) {
        setCollapsed(false);
        if (isVisualBlock && !sourceDrawer) setView('source');
      }
    };
    editor.on('selectionUpdate', revealSelection);
    editor.on('focus', revealSelection);
    return () => {
      editor.off('selectionUpdate', revealSelection);
      editor.off('focus', revealSelection);
    };
  }, [editor, getPos, isVisualBlock, node.nodeSize, sourceDrawer]);

  const changeView = (next: 'source' | 'diagram') => {
    setViewInteracted(true);
    focusSource.current = next === 'source';
    if (next === 'source') setCollapsed(false);
    setSourceDrawer(false);
    setView(next);
    const position = getPos();
    if (editor.isEditable && typeof position === 'number') {
      // Never leave a text cursor in a hidden contentDOM.
      if (next === 'diagram') editor.commands.setNodeSelection(position);
    }
  };

  useEffect(() => setCopyStatus(null), [node.textContent]);
  useEffect(() => {
    if (copyStatus !== 'copied') return;
    const timer = setTimeout(() => setCopyStatus(null), 2500);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  const toggleSourceDrawer = () => {
    setViewInteracted(true);
    const position = getPos();
    if (sourceDrawer && editor.isEditable && typeof position === 'number') editor.commands.setNodeSelection(position);
    setSourceDrawer(value => !value);
  };

  const toggleCollapsed = () => {
    setViewInteracted(true);
    const position = getPos();
    if (!isCollapsed && editor.isEditable && typeof position === 'number') {
      editor.commands.setNodeSelection(position);
    }
    if (isCollapsed) focusSource.current = true;
    setCollapsed(!isCollapsed);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <NodeViewWrapper
      className="code-block-node"
      data-collapsed={isCollapsed}
      data-wrap={wrap}
      data-blockid={node.attrs.blockId}
      data-language={language || undefined}
      role="group"
      aria-label="代码块"
    >
      <ImagePresentationFrame
        gestureKey={`${node.attrs.blockId}:${language}`}
        label={visualKindLabel}
        width={node.attrs.widthPercent ?? 100}
        alignment={node.attrs.alignment ?? 'left'}
        height={node.attrs.blockHeight}
        allowEditing
        editable={editable}
        editor={editor}
        getPos={getPos}
        onChange={attrs => {
          const position = getPos();
          if (typeof position !== 'number' || !editor.isEditable) return;
          const current = editor.state.doc.nodeAt(position);
          if (!current || current.attrs.blockId !== node.attrs.blockId) return;
          const transaction = closeHistory(editor.state.tr).setNodeMarkup(position, undefined, {
            ...current.attrs,
            ...attrs,
          });
          transaction.setSelection(NodeSelection.create(transaction.doc, position));
          editor.view.dispatch(transaction);
          editor.view.dispatch(closeHistory(editor.state.tr));
        }}
      >
        <div
          ref={blockRootRef}
          className={`code-block overflow-hidden rounded-kb-tile border-[0.5px] border-solid ${isVisualBlock ? 'mermaid-block border-kb-hairline bg-kb-reading-surface-solid text-kb-ink' : 'border-kb-hairline bg-kb-code-bg text-kb-code-fg'}`}
          data-view-interacted={viewInteracted || undefined}
          data-collapsed={isCollapsed}
          data-wrap={wrap}
          data-language={language || undefined}
        >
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
                <span className="truncate">
                  思维导图{parsedMindMap?.ok ? ` · ${parsedMindMap.data.nodeCount} 个节点` : ''}
                </span>
              </span>
            ) : null}
            {editable && !showDiagram ? (
              <label>
                <span className="sr-only">代码语言</span>
                <Select
                  value={language || plainTextOption}
                  onValueChange={nextLanguage => {
                    const resolved = nextLanguage === plainTextOption ? null : nextLanguage;
                    const normalizedNext = normalizeSyntaxLanguage(resolved);
                    const nextIsVisual = normalizedNext === 'mermaid' || isDontskbRichBlockLanguage(normalizedNext);
                    updateAttributes({ language: resolved });
                    const position = getPos();
                    if (nextIsVisual && view === 'diagram' && editor.isEditable && typeof position === 'number') {
                      editor.commands.setNodeSelection(position);
                    }
                  }}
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
                  onValueChange={changeView}
                />
              </div>
            ) : null}
            {isMindMap && editable && showDiagram && parsedMindMap?.ok ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  aria-label="切换思维导图布局"
                  title="切换向右大纲或双向发散"
                  className="hidden gap-1 px-2.5 text-kb-ink-2 hover:bg-kb-hover hover:text-kb-ink sm:inline-flex"
                  onClick={() => handleMindMapLayoutChange(parsedMindMap.data.layout === 'both' ? 'right' : 'both')}
                >
                  <ArrowRightLeft size={13} aria-hidden="true" />
                  <span>{parsedMindMap.data.layout === 'both' ? '双向发散' : '向右大纲'}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  className="gap-1 px-2.5 text-kb-ink"
                  onClick={handleExpandMindMapToOutline}
                >
                  <ListTree size={13} aria-hidden="true" />
                  <span>展开为正文大纲</span>
                </Button>
              </>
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
                onClick={() => {
                  if (!svgUrl) return;
                  const anchor = document.createElement('a');
                  anchor.href = svgUrl;
                  anchor.download = 'diagram.svg';
                  anchor.click();
                }}
              >
                <DownloadSimpleIcon size={15} aria-hidden="true" />
              </Button>
            ) : null}
            <BlockOptionsMenu
              label={isMermaid ? 'Mermaid 更多操作' : isRichBlock ? `${visualKindLabel}更多操作` : '代码块更多操作'}
            >
              {isMermaid ? (
                <MenuItem
                  disabled={!svgUrl}
                  onSelect={() => {
                    if (!svgUrl) return;
                    const anchor = document.createElement('a');
                    anchor.href = svgUrl;
                    anchor.download = 'diagram.svg';
                    anchor.click();
                  }}
                >
                  <DownloadSimpleIcon size={15} aria-hidden="true" />
                  导出 SVG
                </MenuItem>
              ) : null}
              {isMindMap && parsedMindMap?.ok ? (
                <MenuItem onSelect={() => void handleExportMindMapSvg()}>
                  <DownloadSimpleIcon size={16} aria-hidden="true" />
                  导出 SVG
                </MenuItem>
              ) : null}
              {isMindMap && editable && parsedMindMap?.ok ? (
                <MenuItem
                  onSelect={() => handleMindMapLayoutChange(parsedMindMap.data.layout === 'both' ? 'right' : 'both')}
                >
                  <ArrowRightLeft size={16} aria-hidden="true" />
                  {parsedMindMap.data.layout === 'both' ? '切换为向右大纲' : '切换为双向发散'}
                </MenuItem>
              ) : null}
              <MenuItem onSelect={() => void copyCode()}>
                <CopyIcon size={16} aria-hidden="true" />
                复制代码
              </MenuItem>
              {isVisualBlock ? (
                <MenuItem onSelect={() => changeView(showDiagram ? 'source' : 'diagram')}>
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
                <MenuItem aria-pressed={wrap} onSelect={() => setWrap(value => !value)}>
                  <ArrowElbowDownLeftIcon size={16} aria-hidden="true" />
                  {wrap ? '关闭自动换行' : '开启自动换行'}
                </MenuItem>
              )}
              {isVisualBlock && showDiagram ? (
                <MenuItem aria-expanded={sourceDrawer} onSelect={toggleSourceDrawer}>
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
                <MenuItem onSelect={toggleCollapsed}>{isCollapsed ? '展开代码' : '收起代码'}</MenuItem>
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
                onClick={() => setWrap(value => !value)}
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
                onClick={() => void copyCode()}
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
            {outlineNotice ? (
              <span className="text-[11.5px] font-medium text-kb-amber" role="status" aria-live="polite">
                {outlineNotice}
              </span>
            ) : null}
          </div>
          {copyStatus === 'failed' ? (
            <p
              className="block-feedback flex min-h-32 flex-wrap items-center justify-center gap-3 m-0 rounded-kb-tile border border-dashed p-4 text-sm wrap-anywhere border-kb-danger bg-kb-danger-tint text-kb-danger"
              contentEditable={false}
              role="alert"
            >
              复制失败，请手动选择代码
            </p>
          ) : null}
          {isVisualBlock ? (
            <div
              className="state-switch-panel media-block-viewport"
              contentEditable={false}
              hidden={!showDiagram}
              // Image descendants are not treated as buttons by the node view's default
              // stopEvent. Keep their mousedown out of ProseMirror's selection handling.
              onMouseDownCapture={event => event.stopPropagation()}
            >
              {isMermaid ? (
                <MermaidPreview source={node.textContent} active={showDiagram} onRendered={setSvgUrl} />
              ) : (
                <RichBlockView
                  language={language}
                  source={node.textContent}
                  editable={isMindMap && editable}
                  fillHeight={isMindMap && node.attrs.blockHeight != null}
                  onMindMapChange={isMindMap && editable ? commitMindMapSource : undefined}
                  onMindMapUndo={
                    isMindMap && editable
                      ? () => {
                          editor.commands.undo();
                        }
                      : undefined
                  }
                  onMindMapRedo={
                    isMindMap && editable
                      ? () => {
                          editor.commands.redo();
                        }
                      : undefined
                  }
                  onMindMapLayoutChange={isMindMap && editable ? handleMindMapLayoutChange : undefined}
                />
              )}
            </div>
          ) : null}
          {(isMermaid && (!showDiagram || sourceDrawer)) || isRichBlock ? (
            <div className="mermaid-source-footer" contentEditable={false}>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-expanded={showDiagram ? sourceDrawer : true}
                onClick={() => (showDiagram ? toggleSourceDrawer() : changeView('diagram'))}
              >
                <CaretRightIcon
                  size={14}
                  aria-hidden="true"
                  className="transition-transform duration-150 ease-(--kb-ease-out) motion-reduce:transition-none"
                />
                {isMermaid
                  ? showDiagram
                    ? sourceDrawer
                      ? '收起 Mermaid DSL 片段'
                      : '查看嵌入式 Mermaid DSL 片段'
                    : '返回图表预览'
                  : showDiagram
                    ? sourceDrawer
                      ? '收起源码片段'
                      : '编辑源码'
                    : '返回视图预览'}
              </Button>
              <span>
                {isMermaid
                  ? `${lineCount} 行指令`
                  : isMindMap
                    ? `${lineCount} 行大纲`
                    : `${lineCount} 行 JSON`}
              </span>
            </div>
          ) : null}
          <pre
            className="state-switch-panel media-block-viewport"
            hidden={(showDiagram && !sourceDrawer) || (!isVisualBlock && isCollapsed)}
          >
            <NodeViewContent<'code'>
              as="code"
              style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre', overflowWrap: wrap ? 'anywhere' : 'normal' }}
            />
          </pre>
          {!isVisualBlock ? (
            <div
              className="code-block-footer flex min-w-0 items-center justify-between gap-1 border-t-[0.5px] border-kb-hairline bg-kb-code-head px-3 py-1 font-kb-ui text-[11px] text-kb-code-muted [&_button]:text-kb-code-fg [&_button:hover]:bg-kb-hover [&_button:hover]:text-kb-code-fg"
              contentEditable={false}
            >
              <span className="tabular-nums">
                {lineCount} 行代码 · {new TextEncoder().encode(node.textContent).length} 字节 · UTF-8
              </span>
              {canCollapse ? (
                <Button variant="ghost" size="sm" type="button" aria-expanded={!isCollapsed} onClick={toggleCollapsed}>
                  {isCollapsed ? '展开代码' : '收起代码'}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </ImagePresentationFrame>
    </NodeViewWrapper>
  );
}

const CodeBlockWithNodeView = CodeBlockLowlight.configure({
  lowlight: editorCodeHighlighter,
  enableTabIndentation: true,
  tabSize: 4,
}).extend({
  priority: 1_000,

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Escape: () => this.editor.commands.exitCode(),
      'Mod-Enter': () => this.editor.commands.exitCode(),
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        if (!(target instanceof Element)) return false;
        if (target.closest('[data-node-view-content]')) return false;
        if (target.closest('.kb-mm-interactive')) return true;
        if (target.closest('.code-block-toolbar, .mermaid-source-footer, .block-feedback')) return true;
        return target.closest('button, input, textarea, select, a, [role="button"], [role="radio"], [role="menuitem"], [role="combobox"], [role="option"]') !== null;
      },
    });
  },
});

export function createCodeBlockNodeViewExtension() {
  return CodeBlockWithNodeView;
}
