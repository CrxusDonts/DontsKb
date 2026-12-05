import {
  editorCodeHighlighter,
  normalizeSyntaxLanguage,
  syntaxLanguages,
} from '@dontskb/editor/browser/syntax-languages';
import { Button } from '@dontskb/ui/kit/button';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection } from '@tiptap/pm/state';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { ChevronRight as CaretRightIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ImagePresentationFrame } from '../../assets/image-controls';
import {
  isDontskbRichBlockLanguage,
  type MindMapBlockData,
  type MindMapLayout,
  parseMindMapMarkdown,
  RichBlockView,
  richBlockKindLabel,
  serializeMindMapMarkdown,
} from '../../rich-blocks';
import { useEditorEditable } from '../editability-context';
import { CodeBlockToolbar } from './code-block-toolbar';
import { MermaidPreview } from './mermaid-preview';
import '../editor-content.css';

type CopyStatus = 'copied' | 'failed' | null;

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
  const focusSource = useRef(false);
  const blockRootRef = useRef<HTMLDivElement | null>(null);

  const parsedMindMap = useMemo(
    () => (isMindMap ? parseMindMapMarkdown(node.textContent) : null),
    [isMindMap, node.textContent],
  );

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
          <CodeBlockToolbar
            editable={editable}
            language={language}
            knownLanguage={knownLanguage}
            isMermaid={isMermaid}
            isRichBlock={isRichBlock}
            isMindMap={isMindMap}
            isVisualBlock={isVisualBlock}
            visualKindLabel={visualKindLabel}
            showDiagram={showDiagram}
            sourceDrawer={sourceDrawer}
            wrap={wrap}
            canCollapse={canCollapse}
            isCollapsed={isCollapsed}
            copyStatus={copyStatus}
            svgUrl={svgUrl}
            mindMapData={parsedMindMap?.ok ? parsedMindMap.data : null}
            onLanguageChange={resolved => {
              const normalizedNext = normalizeSyntaxLanguage(resolved);
              const nextIsVisual = normalizedNext === 'mermaid' || isDontskbRichBlockLanguage(normalizedNext);
              updateAttributes({ language: resolved });
              const position = getPos();
              if (nextIsVisual && view === 'diagram' && editor.isEditable && typeof position === 'number') {
                editor.commands.setNodeSelection(position);
              }
            }}
            onViewChange={changeView}
            onMindMapLayoutChange={handleMindMapLayoutChange}
            onExportMindMapSvg={() => void handleExportMindMapSvg()}
            onCopyCode={() => void copyCode()}
            onToggleWrap={() => setWrap(value => !value)}
            onToggleSourceDrawer={toggleSourceDrawer}
            onToggleCollapsed={toggleCollapsed}
          />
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
                {isMermaid ? `${lineCount} 行指令` : isMindMap ? `${lineCount} 行大纲` : `${lineCount} 行 JSON`}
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
        return (
          target.closest(
            'button, input, textarea, select, a, [role="button"], [role="radio"], [role="menuitem"], [role="combobox"], [role="option"]',
          ) !== null
        );
      },
    });
  },
});

export function createCodeBlockNodeViewExtension() {
  return CodeBlockWithNodeView;
}
