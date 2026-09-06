import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { editorCodeHighlighter, normalizeSyntaxLanguage, syntaxLanguageLabel, syntaxLanguages } from './syntax-languages';
import { MermaidPreview } from './mermaid-preview';

type CopyStatus = 'copied' | 'failed' | null;

export function CodeBlockNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>(null);
  const language = normalizeSyntaxLanguage(node.attrs.language);
  const knownLanguage = syntaxLanguages.some((item) => item.value === language);
  const isMermaid = language.toLowerCase() === 'mermaid';
  const [view, setView] = useState<'source' | 'diagram'>(() => node.textContent.trim() ? 'diagram' : 'source');
  const showDiagram = isMermaid && view === 'diagram';
  const focusSource = useRef(false);

  useLayoutEffect(() => {
    if (!focusSource.current || showDiagram) return;
    focusSource.current = false;
    const position = getPos();
    if (editor.isEditable && typeof position === 'number') {
      editor.commands.setTextSelection(position + 1);
      editor.view.focus();
    }
  }, [editor, getPos, showDiagram]);

  useEffect(() => {
    const revealSelection = () => {
      const position = getPos();
      const { selection } = editor.state;
      if (isMermaid && editor.isEditable && editor.view.hasFocus() && typeof position === 'number'
        && selection.$from.parent.type.name === 'codeBlock'
        && selection.from > position && selection.from < position + node.nodeSize) setView('source');
    };
    editor.on('selectionUpdate', revealSelection);
    editor.on('focus', revealSelection);
    return () => { editor.off('selectionUpdate', revealSelection); editor.off('focus', revealSelection); };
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
      data-blockid={node.attrs.blockId}
      data-language={language || undefined}
      role="group"
      aria-label="代码块"
    >
      <div className="code-block-toolbar" contentEditable={false}>
        {editor.isEditable ? (
          <label>
            <span className="sr-only">代码语言</span>
            <select
              aria-label="代码语言"
              value={language}
              onChange={(event) => updateAttributes({ language: event.currentTarget.value || null })}
            >
              {!knownLanguage ? <option value={language}>{syntaxLanguageLabel(language)}</option> : null}
              {syntaxLanguages.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
        ) : <span className="code-block-language">{syntaxLanguageLabel(language)}</span>}
        {isMermaid ? <div className="code-block-view-switch" role="group" aria-label="Mermaid 显示方式">
          <button type="button" aria-label="查看图表" aria-pressed={showDiagram}
            onClick={() => changeView('diagram')}>图表</button>
          <button type="button" aria-label="查看源码" aria-pressed={!showDiagram}
            onClick={() => changeView('source')}>源码</button>
        </div> : null}
        <button type="button" onClick={() => void copyCode()} aria-label="复制代码">
          {copyStatus === 'copied' ? '已复制' : '复制'}
        </button>
        {copyStatus === 'copied' ? <span className="sr-only" role="status">已复制</span> : null}
        {copyStatus === 'failed' ? <span className="code-block-copy-error" role="alert">复制失败，请手动选择代码</span> : null}
      </div>
      {showDiagram ? <div contentEditable={false}><MermaidPreview source={node.textContent} /></div> : null}
      <pre hidden={showDiagram}><NodeViewContent<'code'> as="code" style={{ whiteSpace: 'pre' }} /></pre>
    </NodeViewWrapper>
  );
}

const CodeBlockWithNodeView = CodeBlockLowlight
  .configure({
    lowlight: editorCodeHighlighter,
    enableTabIndentation: true,
    tabSize: 4,
  })
  .extend({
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
