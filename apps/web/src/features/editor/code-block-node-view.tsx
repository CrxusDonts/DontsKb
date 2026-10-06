import { Combobox } from '../../ui/combobox';
import { ArrowElbowDownLeftIcon, CheckIcon, CopyIcon } from '@phosphor-icons/react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../ui/button';
import { SegmentedControl } from '../../ui/segmented-control';

import { useEditorEditable } from './editability-context';
import { MermaidPreview } from './mermaid-preview';
import {
  editorCodeHighlighter,
  normalizeSyntaxLanguage,
  syntaxLanguageLabel,
  syntaxLanguages,
} from './syntax-languages';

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
  const [view, setView] = useState<'source' | 'diagram'>(() => (node.textContent.trim() ? 'diagram' : 'source'));
  const showDiagram = isMermaid && view === 'diagram';
  const focusSource = useRef(false);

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
        typeof position === 'number' &&
        selection.$from.parent.type.name === 'codeBlock' &&
        selection.to > position &&
        selection.from < position + node.nodeSize
      ) {
        setCollapsed(false);
        if (isMermaid) setView('source');
      }
    };
    editor.on('selectionUpdate', revealSelection);
    editor.on('focus', revealSelection);
    return () => {
      editor.off('selectionUpdate', revealSelection);
      editor.off('focus', revealSelection);
    };
  }, [editor, getPos, isMermaid, node.nodeSize]);

  const changeView = (next: 'source' | 'diagram') => {
    focusSource.current = next === 'source';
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

  const toggleCollapsed = () => {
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
      className="code-block"
      data-collapsed={isCollapsed}
      data-wrap={wrap}
      data-blockid={node.attrs.blockId}
      data-language={language || undefined}
      role="group"
      aria-label="代码块"
    >
      <div className="code-block-toolbar" contentEditable={false}>
        {editable ? (
          <label>
            <span className="sr-only">代码语言</span>
            <Combobox
              size="sm"
              aria-label="代码语言"
              value={language}
              onValueChange={language => updateAttributes({ language: language || null })}
            >
              {!knownLanguage ? <option value={language}>{syntaxLanguageLabel(language)}</option> : null}
              {syntaxLanguages.map(item => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Combobox>
          </label>
        ) : (
          <span className="code-block-language">{syntaxLanguageLabel(language)}</span>
        )}
        {isMermaid ? (
          <SegmentedControl
            label="Mermaid 显示方式"
            value={showDiagram ? 'diagram' : 'source'}
            className="code-block-view-switch bg-transparent p-0.5"
            items={[
              { value: 'diagram', label: '图表', ariaLabel: '查看图表' },
              { value: 'source', label: '源码', ariaLabel: '查看源码' },
            ]}
            onChange={changeView}
          />
        ) : null}
        {!showDiagram ? (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className="code-block-wrap"
            aria-label="自动换行"
            aria-pressed={wrap}
            title="超长行按代码块宽度折行，不改变代码内容"
            onClick={() => setWrap(value => !value)}
          >
            <ArrowElbowDownLeftIcon size={16} aria-hidden="true" />
            <span>自动换行</span>
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="code-block-copy"
          data-copied={copyStatus === 'copied'}
          onClick={() => void copyCode()}
          aria-label="复制代码"
        >
          {copyStatus === 'copied' ? (
            <CheckIcon size={16} aria-hidden="true" />
          ) : (
            <CopyIcon size={16} aria-hidden="true" />
          )}
          {copyStatus === 'copied' ? '已复制' : '复制'}
        </Button>
        {copyStatus === 'copied' ? (
          <span className="sr-only" role="status">
            已复制
          </span>
        ) : null}
      </div>
      {copyStatus === 'failed' ? (
        <p className="block-feedback block-feedback-error" contentEditable={false} role="alert">
          复制失败，请手动选择代码
        </p>
      ) : null}
      {isMermaid ? (
        <div
          className="state-switch-panel"
          contentEditable={false}
          hidden={!showDiagram}
          // Image descendants are not treated as buttons by the node view's default
          // stopEvent. Keep their mousedown out of ProseMirror's selection handling.
          onMouseDownCapture={event => event.stopPropagation()}
        >
          <MermaidPreview source={node.textContent} active={showDiagram} />
        </div>
      ) : null}
      <pre className="state-switch-panel" hidden={showDiagram || isCollapsed}>
        <NodeViewContent<'code'>
          as="code"
          style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre', overflowWrap: wrap ? 'anywhere' : 'normal' }}
        />
      </pre>
      {!showDiagram && canCollapse ? (
        <div className="code-block-footer" contentEditable={false}>
          <span>{lineCount} 行代码</span>
          <Button variant="ghost" size="sm" type="button" aria-expanded={!isCollapsed} onClick={toggleCollapsed}>
            {isCollapsed ? '展开代码' : '收起代码'}
          </Button>
        </div>
      ) : null}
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
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});

export function createCodeBlockNodeViewExtension() {
  return CodeBlockWithNodeView;
}
