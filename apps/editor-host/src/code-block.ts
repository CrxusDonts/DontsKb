import CodeBlock from '@tiptap/extension-code-block';
import { Plugin, PluginKey, NodeSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { isDontskbRichBlockLanguage } from '@dontskb/editor/rich-blocks';
import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';
import { copyEditorText } from './copy-text';

type SyntaxNode = { value?: string; children?: SyntaxNode[]; properties?: { className?: string[] } };
type SyntaxApi = {
  highlighter: {
    registered: (language: string) => boolean;
    highlight: (language: string, source: string) => { children: SyntaxNode[] };
  };
  normalize: (value: unknown) => string;
  languages: readonly { value: string; label: string }[];
};
declare global {
  interface Window {
    dontskbCodeSyntax?: SyntaxApi;
    dontskbMermaidRender?: (source: string) => Promise<string>;
  }
}
const syntaxKey = new PluginKey('dontskbCodeSyntax');
let syntaxLoading: Promise<SyntaxApi> | undefined;
let mermaidLoading: Promise<(source: string) => Promise<string>> | undefined;
function loadScript(name: 'syntax' | 'mermaid'): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(`${name}.js`, document.baseURI).href;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`${name} unavailable`));
    };
    document.head.append(script);
  });
}
function syntax(): Promise<SyntaxApi> {
  if (window.dontskbCodeSyntax) return Promise.resolve(window.dontskbCodeSyntax);
  syntaxLoading ??= loadScript('syntax')
    .then(() => {
      if (!window.dontskbCodeSyntax) throw new Error('syntax unavailable');
      return window.dontskbCodeSyntax;
    })
    .catch(error => {
      syntaxLoading = undefined;
      throw error;
    });
  return syntaxLoading;
}
function mermaid(): Promise<(source: string) => Promise<string>> {
  if (window.dontskbMermaidRender) return Promise.resolve(window.dontskbMermaidRender);
  mermaidLoading ??= loadScript('mermaid')
    .then(() => {
      if (!window.dontskbMermaidRender) throw new Error('mermaid unavailable');
      return window.dontskbMermaidRender;
    })
    .catch(error => {
      mermaidLoading = undefined;
      throw error;
    });
  return mermaidLoading;
}
function highlighted(doc: ProseMirrorNode): DecorationSet {
  const languageApi = window.dontskbCodeSyntax;
  if (!languageApi) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  doc.descendants((node, position) => {
    if (node.type.name !== 'codeBlock') return true;
    const language = languageApi.normalize(node.attrs.language);
    if (!language || !languageApi.highlighter.registered(language)) return false;
    try {
      const tree = languageApi.highlighter.highlight(language, node.textContent);
      let offset = position + 1;
      function walk(items: SyntaxNode[], inherited: string[]): void {
        for (const item of items) {
          const classes = [
            ...inherited,
            ...(Array.isArray(item.properties?.className) ? item.properties.className : []),
          ];
          if (item.children) walk(item.children, classes);
          else if (typeof item.value === 'string') {
            const end = offset + item.value.length;
            if (classes.length && end > offset)
              decorations.push(Decoration.inline(offset, end, { class: classes.join(' ') }));
            offset = end;
          }
        }
      }
      walk(tree.children, []);
    } catch {
      /* Unknown grammar stays plain text. */
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}
function button(label: string): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = label;
  control.setAttribute('aria-label', label);
  return control;
}

export const NativeCodeBlock = CodeBlock.configure({ enableTabIndentation: true, tabSize: 4 }).extend({
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Escape: () => this.editor.commands.exitCode(),
      'Mod-Enter': () => this.editor.commands.exitCode(),
    };
  },
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        key: syntaxKey,
        state: {
          init: (_, state) => highlighted(state.doc),
          apply: (transaction, decorations) =>
            transaction.docChanged || transaction.getMeta(syntaxKey)
              ? highlighted(transaction.doc)
              : decorations.map(transaction.mapping, transaction.doc),
        },
        props: { decorations: state => syntaxKey.getState(state) },
      }),
    ];
  },
  addNodeView() {
    return ({ node: initial, editor, getPos }) => makeCodeView(initial, editor, getPos);
  },
});

function isVisualLanguage(language: string): boolean {
  return language === 'mermaid' || isDontskbRichBlockLanguage(language);
}

function makeCodeView(initial: ProseMirrorNode, editor: Editor, getPos: () => number | undefined) {
  let node = initial;
  let destroyed = false;
  let collapsed = false;
  let wrap = false;
  const initLanguage = String(node.attrs.language ?? '')
    .trim()
    .toLowerCase();
  let previewMode = isVisualLanguage(initLanguage) && !!node.textContent.trim();
  let renderGeneration = 0;
  let svgUrl: string | undefined;
  let renderTimer: ReturnType<typeof setTimeout> | undefined;
  const dom = document.createElement('div');
  dom.className = 'native-code';
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', '代码块');
  const toolbar = document.createElement('div');
  toolbar.className = 'native-code-toolbar';
  toolbar.contentEditable = 'false';
  const language = document.createElement('select');
  language.setAttribute('aria-label', '代码语言');
  const languageLabel = document.createElement('span');
  languageLabel.className = 'native-code-language';
  const viewToggle = button('查看图表');
  const wrapToggle = button('自动换行');
  const copy = button('复制代码');
  const collapse = button('收起代码');
  toolbar.append(language, languageLabel, viewToggle, wrapToggle, copy, collapse);
  const notice = document.createElement('div');
  notice.className = 'native-code-notice';
  notice.contentEditable = 'false';
  notice.setAttribute('role', 'status');
  const preview = document.createElement('div');
  preview.className = 'native-mermaid-preview';
  preview.contentEditable = 'false';
  const pre = document.createElement('pre');
  const contentDOM = document.createElement('code');
  pre.append(contentDOM);
  const footer = document.createElement('div');
  footer.className = 'native-code-footer';
  footer.contentEditable = 'false';
  dom.append(toolbar, notice, preview, pre, footer);
  function currentLanguage(): string {
    return (
      window.dontskbCodeSyntax?.normalize(node.attrs.language) ??
      String(node.attrs.language ?? '')
        .trim()
        .toLowerCase()
    );
  }
  function clearPreview(): void {
    renderGeneration++;
    clearTimeout(renderTimer);
    if (svgUrl) URL.revokeObjectURL(svgUrl);
    svgUrl = undefined;
    preview.replaceChildren();
  }
  function renderPreview(): void {
    clearPreview();
    const current = currentLanguage();
    if (!previewMode || !isVisualLanguage(current)) return;
    const source = node.textContent;
    if (isDontskbRichBlockLanguage(current)) {
      if (!source.trim()) {
        preview.textContent = '在源码中输入 JSON 数据，再切换到视图。';
        return;
      }
      const rendered = renderRichBlockElement(current, source);
      preview.replaceChildren(rendered.element);
      return;
    }
    if (!source.trim()) {
      preview.textContent = '在源码中输入 Mermaid 语法，再切换到图表。';
      return;
    }
    const version = renderGeneration;
    preview.textContent = '正在绘制图表…';
    renderTimer = setTimeout(() => {
      void mermaid()
        .then(render => render(source))
        .then(svg => {
          if (destroyed || version !== renderGeneration || !previewMode || currentLanguage() !== 'mermaid') return;
          svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
          const image = document.createElement('img');
          image.alt = 'Mermaid 图表';
          image.src = svgUrl;
          image.onerror = () => {
            if (!destroyed && version === renderGeneration) preview.textContent = '无法显示图表，请查看源码。';
          };
          preview.replaceChildren(image);
        })
        .catch(() => {
          if (!destroyed && version === renderGeneration)
            preview.textContent = '无法渲染 Mermaid 图表，请切换到源码检查语法。';
        });
    }, 100);
  }
  function selectNode(): void {
    const position = getPos();
    if (editor.isEditable && typeof position === 'number') {
      try {
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)));
      } catch {
        /* The block may have been removed. */
      }
    }
  }
  function showSource(): void {
    previewMode = false;
    collapsed = false;
    clearPreview();
    refresh();
    const position = getPos();
    if (editor.isEditable && typeof position === 'number')
      editor
        .chain()
        .focus()
        .setTextSelection(position + 1)
        .run();
  }
  function fillLanguages(): void {
    const api = window.dontskbCodeSyntax;
    const value = currentLanguage();
    language.replaceChildren();
    const options = api?.languages ?? [{ value: '', label: '纯文本' }];
    if (value && !options.some(option => option.value === value)) {
      const item = document.createElement('option');
      item.value = value;
      item.textContent = `${value}（未启用高亮）`;
      language.append(item);
    }
    for (const option of options) {
      const item = document.createElement('option');
      item.value = option.value;
      item.textContent = option.label;
      language.append(item);
    }
    language.value = value;
    languageLabel.textContent = options.find(option => option.value === value)?.label ?? (value || '纯文本');
  }
  function refresh(): void {
    const current = currentLanguage();
    const isMermaid = current === 'mermaid';
    const isRich = isDontskbRichBlockLanguage(current);
    const isVisual = isMermaid || isRich;
    if (typeof node.attrs.blockId === 'string') dom.dataset.blockid = node.attrs.blockId;
    else delete dom.dataset.blockid;
    dom.dataset.language = current;
    dom.dataset.mermaid = String(isMermaid);
    dom.dataset.rich = String(isRich);
    dom.dataset.collapsed = String(collapsed);
    dom.dataset.wrap = String(wrap);
    const width = Number(node.attrs.widthPercent);
    dom.style.width = Number.isFinite(width) && width >= 20 && width <= 100 ? `${width}%` : '100%';
    const height = node.attrs.blockHeight;
    const fixed = typeof height === 'number' && Number.isInteger(height) && height >= 160 && height <= 1600;
    dom.dataset.fixed = String(fixed);
    dom.style.height = fixed ? `${height}px` : '';
    dom.style.marginLeft = node.attrs.alignment === 'center' || node.attrs.alignment === 'right' ? 'auto' : '';
    dom.style.marginRight = node.attrs.alignment === 'center' ? 'auto' : '';
    fillLanguages();
    language.hidden = !editor.isEditable;
    languageLabel.hidden = editor.isEditable;
    viewToggle.hidden = !isVisual;
    viewToggle.textContent = previewMode ? '查看源码' : isRich ? '查看视图' : '查看图表';
    viewToggle.setAttribute('aria-label', viewToggle.textContent);
    wrapToggle.hidden = isVisual && previewMode;
    wrapToggle.setAttribute('aria-pressed', String(wrap));
    copy.hidden = isVisual && previewMode;
    const count = node.textContent.split('\n').length;
    collapse.hidden = isVisual || count <= 16;
    collapse.textContent = collapsed ? '展开代码' : '收起代码';
    collapse.setAttribute('aria-label', collapse.textContent);
    collapse.setAttribute('aria-expanded', String(!collapsed));
    pre.hidden = (isVisual && previewMode) || (!isVisual && collapsed);
    preview.hidden = !(isVisual && previewMode);
    footer.textContent = `${count} 行代码 · ${new TextEncoder().encode(node.textContent).length} 字节 · UTF-8`;
  }
  language.addEventListener('change', () => {
    const position = getPos();
    if (!editor.isEditable || typeof position !== 'number' || editor.view.composing) {
      refresh();
      return;
    }
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
    const value = language.value || null;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, language: value }));
    const normalized = String(value ?? '')
      .trim()
      .toLowerCase();
    previewMode = isVisualLanguage(normalized) && !!node.textContent.trim();
    refresh();
    if (previewMode) renderPreview();
    else clearPreview();
  });
  viewToggle.addEventListener('click', () => {
    if (editor.view.composing) return;
    dom.dataset.viewInteracted = 'true';
    if (previewMode) {
      showSource();
    } else {
      selectNode();
      previewMode = true;
      refresh();
      renderPreview();
    }
  });
  wrapToggle.addEventListener('click', () => {
    wrap = !wrap;
    refresh();
  });
  collapse.addEventListener('click', () => {
    if (editor.view.composing) return;
    dom.dataset.viewInteracted = 'true';
    if (!collapsed) selectNode();
    collapsed = !collapsed;
    refresh();
    if (!collapsed && editor.isEditable) {
      const position = getPos();
      if (typeof position === 'number')
        editor
          .chain()
          .focus()
          .setTextSelection(position + 1)
          .run();
    }
  });
  copy.addEventListener('click', () => {
    void copyEditorText(node.textContent)
      .then(() => {
        if (!destroyed) notice.textContent = '已复制';
      })
      .catch(() => {
        if (!destroyed) notice.textContent = '复制失败，请手动选择代码。';
      });
  });
  const reveal = () => {
    const position = getPos();
    if (!editor.isEditable || typeof position !== 'number' || !editor.view.hasFocus()) return;
    const selection = editor.state.selection;
    if (
      selection.$from.parent.type.name === 'codeBlock' &&
      selection.from > position &&
      selection.from < position + node.nodeSize &&
      (collapsed || previewMode)
    ) {
      collapsed = false;
      previewMode = false;
      clearPreview();
      refresh();
    }
  };
  editor.on('selectionUpdate', reveal);
  editor.on('focus', reveal);
  editor.on('update', refresh);
  refresh();
  void syntax()
    .then(() => {
      if (!destroyed && !editor.isDestroyed) {
        refresh();
        editor.view.dispatch(editor.state.tr.setMeta(syntaxKey, true));
      }
    })
    .catch(() => {
      if (!destroyed) notice.textContent = '代码高亮不可用，正文仍可编辑。';
    });
  if (previewMode) renderPreview();
  return {
    dom,
    contentDOM,
    update(next: ProseMirrorNode) {
      if (next.type !== node.type) return false;
      const languageChanged = next.attrs.language !== node.attrs.language;
      const changed = next.textContent !== node.textContent || languageChanged;
      node = next;
      if (languageChanged) {
        const normalized = currentLanguage();
        previewMode = isVisualLanguage(normalized) && !!next.textContent.trim();
        if (!previewMode) clearPreview();
      }
      refresh();
      if (changed && previewMode) renderPreview();
      return true;
    },
    stopEvent(event: Event) {
      return event.target instanceof Node && !contentDOM.contains(event.target);
    },
    ignoreMutation(mutation: MutationRecord | { type: 'selection'; target: Node }) {
      return mutation.type === 'selection' ? false : !contentDOM.contains(mutation.target);
    },
    destroy() {
      destroyed = true;
      clearPreview();
      editor.off('selectionUpdate', reveal);
      editor.off('focus', reveal);
      editor.off('update', refresh);
    },
  };
}
