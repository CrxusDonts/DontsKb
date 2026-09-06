import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { useEffect, useState } from 'react';

import { codeLowlight, syntaxLanguageLabel, syntaxLanguages } from './syntax-languages';

type CopyStatus = 'copied' | 'failed' | null;

export function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>(null);
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const knownLanguage = syntaxLanguages.some((item) => item.value === language);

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
        <button type="button" onClick={() => void copyCode()} aria-label="复制代码">
          {copyStatus === 'copied' ? '已复制' : '复制'}
        </button>
        {copyStatus === 'copied' ? <span className="sr-only" role="status">已复制</span> : null}
        {copyStatus === 'failed' ? <span className="code-block-copy-error" role="alert">复制失败，请手动选择代码</span> : null}
      </div>
      <pre><NodeViewContent<'code'> as="code" style={{ whiteSpace: 'pre' }} /></pre>
    </NodeViewWrapper>
  );
}

const CodeBlockWithNodeView = CodeBlockLowlight
  .configure({
    lowlight: codeLowlight,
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
