import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';
import {
  isDontskbRichBlockLanguage,
  type MindMapBlockData,
  type MindMapLayout,
  mindMapToOutlineBlocks,
  parseMindMapMarkdown,
  serializeMindMapMarkdown,
} from '@dontskb/editor/rich-blocks';
import type { Editor } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import { closeHistory } from '@tiptap/pm/history';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { copyEditorText } from './copy-text';
import type { NativeMindMapInstance, NativeMindMapMountOptions } from './mindmap-entry';
import { createNativeSelect, type NativeSelectOption } from './native-select';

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
    dontskbMindMapMount?: (container: HTMLElement, options: NativeMindMapMountOptions) => NativeMindMapInstance;
  }
}
const syntaxKey = new PluginKey('dontskbCodeSyntax');
let syntaxLoading: Promise<SyntaxApi> | undefined;
let mermaidLoading: Promise<(source: string) => Promise<string>> | undefined;
let mindmapLoading: Promise<(container: HTMLElement, options: NativeMindMapMountOptions) => NativeMindMapInstance> | undefined;
function loadScript(name: 'syntax' | 'mermaid' | 'mindmap'): Promise<void> {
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
function mindmap(): Promise<(container: HTMLElement, options: NativeMindMapMountOptions) => NativeMindMapInstance> {
  if (window.dontskbMindMapMount) return Promise.resolve(window.dontskbMindMapMount);
  mindmapLoading ??= loadScript('mindmap')
    .then(() => {
      if (!window.dontskbMindMapMount) throw new Error('mindmap unavailable');
      return window.dontskbMindMapMount;
    })
    .catch(error => {
      mindmapLoading = undefined;
      throw error;
    });
  return mindmapLoading;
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

const NATIVE_CHART_PALETTE: readonly string[] = [
  'var(--kb-amber)',
  'var(--kb-ink)',
  'var(--kb-ink-2)',
  'var(--kb-glow)',
  'var(--kb-ink-3)',
  'color-mix(in srgb, var(--kb-amber) 55%, transparent)',
];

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
  let mindMapInstance: NativeMindMapInstance | undefined;
  let lastEmittedMindMapSource: string | undefined;
  const dom = document.createElement('div');
  dom.className = 'native-code';
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', '代码块');
  const toolbar = document.createElement('div');
  toolbar.className = 'native-code-toolbar';
  toolbar.contentEditable = 'false';
  const languageSelect = createNativeSelect({
    ariaLabel: '代码语言',
    className: 'native-code-select',
    onChange: nextValue => {
      const position = getPos();
      if (!editor.isEditable || typeof position !== 'number' || editor.view.composing) {
        refresh();
        return;
      }
      const current = editor.state.doc.nodeAt(position);
      if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
      const value = nextValue || null;
      editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...current.attrs, language: value }));
      const normalized = String(value ?? '')
        .trim()
        .toLowerCase();
      previewMode = isVisualLanguage(normalized) && !!node.textContent.trim();
      refresh();
      if (previewMode) renderPreview();
      else clearPreview();
    },
  });
  const languageLabel = document.createElement('span');
  languageLabel.className = 'native-code-language';
  const layoutToggle = button('向右大纲');
  const expandOutline = button('展开为正文大纲');
  const viewToggle = button('查看图表');
  const wrapToggle = button('自动换行');
  const copy = button('复制代码');
  const collapse = button('收起代码');
  toolbar.append(languageSelect.trigger, languageLabel, layoutToggle, expandOutline, viewToggle, wrapToggle, copy, collapse);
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
  function commitMindMapSource(nextData: MindMapBlockData): void {
    const position = getPos();
    if (!editor.isEditable || typeof position !== 'number') return;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
    const nextSource = serializeMindMapMarkdown(nextData);
    if (nextSource === current.textContent) return;
    lastEmittedMindMapSource = nextSource;
    const tr = closeHistory(editor.state.tr).replaceWith(
      position + 1,
      position + current.nodeSize - 1,
      editor.state.schema.text(nextSource),
    );
    editor.view.dispatch(tr);
    editor.view.dispatch(closeHistory(editor.state.tr));
  }
  function clearPreview(): void {
    renderGeneration++;
    clearTimeout(renderTimer);
    if (svgUrl) URL.revokeObjectURL(svgUrl);
    svgUrl = undefined;
    mindMapInstance?.destroy();
    mindMapInstance = undefined;
    preview.replaceChildren();
  }
  function renderPreview(): void {
    const current = currentLanguage();
    if (!previewMode || !isVisualLanguage(current)) {
      clearPreview();
      return;
    }
    const source = node.textContent;
    if (current === 'dontskb-mindmap') {
      const parsed = parseMindMapMarkdown(source);
      if (!parsed.ok) {
        clearPreview();
        const err = document.createElement('p');
        err.className = 'diagram-status';
        err.setAttribute('role', 'alert');
        err.textContent = `思维导图格式暂无法渲染：${parsed.error}`;
        preview.replaceChildren(err);
        return;
      }
      if (mindMapInstance) {
        mindMapInstance.setEditable(editor.isEditable);
        mindMapInstance.updateData(parsed.data);
        return;
      }
      clearPreview();
      const version = renderGeneration;
      preview.textContent = '正在加载思维导图…';
      void mindmap()
        .then(mount => {
          if (destroyed || version !== renderGeneration || !previewMode || currentLanguage() !== 'dontskb-mindmap') {
            return;
          }
          const latest = parseMindMapMarkdown(node.textContent);
          if (!latest.ok) return;
          const fixed =
            typeof node.attrs.blockHeight === 'number' &&
            Number.isInteger(node.attrs.blockHeight) &&
            node.attrs.blockHeight >= 160 &&
            node.attrs.blockHeight <= 1600;
          mindMapInstance = mount(preview, {
            data: latest.data,
            editable: editor.isEditable,
            fixedHeight: fixed,
            onChange: nextData => commitMindMapSource(nextData),
            onUndo: () => {
              editor.commands.undo();
            },
            onRedo: () => {
              editor.commands.redo();
            },
            onLayoutChange: nextLayout => {
              const curr = parseMindMapMarkdown(node.textContent);
              if (curr.ok) commitMindMapSource({ ...curr.data, layout: nextLayout });
            },
          });
        })
        .catch(() => {
          if (!destroyed && version === renderGeneration) {
            preview.textContent = '无法加载思维导图画布，请切换到源码查看。';
          }
        });
      return;
    }
    clearPreview();
    if (isDontskbRichBlockLanguage(current)) {
      if (!source.trim()) {
        preview.textContent = '在源码中输入 JSON 数据，再切换到视图。';
        return;
      }
      const rendered = renderRichBlockElement(current, source, { chartPalette: NATIVE_CHART_PALETTE });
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
    const baseOptions = api?.languages ?? [{ value: '', label: '纯文本' }];
    const items: NativeSelectOption[] = [];
    if (value && !baseOptions.some(option => option.value === value)) {
      items.push({ value, label: `${value}（未启用高亮）` });
    }
    for (const option of baseOptions) {
      items.push({ value: option.value, label: option.label });
    }
    languageSelect.setOptions(items, value);
    languageLabel.textContent = baseOptions.find(option => option.value === value)?.label ?? (value || '纯文本');
  }
  function refresh(): void {
    const current = currentLanguage();
    const isMermaid = current === 'mermaid';
    const isMindMap = current === 'dontskb-mindmap';
    const isRich = isDontskbRichBlockLanguage(current);
    const isVisual = isMermaid || isRich;
    const parsedMindMap = isMindMap ? parseMindMapMarkdown(node.textContent) : null;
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
    mindMapInstance?.setFixedHeight(fixed);
    mindMapInstance?.setEditable(editor.isEditable);
    dom.style.marginLeft = node.attrs.alignment === 'center' || node.attrs.alignment === 'right' ? 'auto' : '';
    dom.style.marginRight = node.attrs.alignment === 'center' ? 'auto' : '';
    fillLanguages();
    languageSelect.setHidden(!editor.isEditable);
    languageLabel.hidden = editor.isEditable;
    const showMindMapActions = isMindMap && editor.isEditable && previewMode && Boolean(parsedMindMap?.ok);
    layoutToggle.hidden = !showMindMapActions;
    if (parsedMindMap?.ok) {
      layoutToggle.textContent = parsedMindMap.data.layout === 'both' ? '双向发散' : '向右大纲';
      layoutToggle.setAttribute('aria-label', '切换思维导图布局');
    }
    expandOutline.hidden = !showMindMapActions;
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
    footer.textContent = isMindMap
      ? `${count} 行大纲${parsedMindMap?.ok ? ` · ${parsedMindMap.data.nodeCount} 个节点` : ''}`
      : `${count} 行代码 · ${new TextEncoder().encode(node.textContent).length} 字节 · UTF-8`;
  }
  layoutToggle.addEventListener('click', () => {
    const parsed = parseMindMapMarkdown(node.textContent);
    if (!parsed.ok) return;
    const nextLayout: MindMapLayout = parsed.data.layout === 'both' ? 'right' : 'both';
    commitMindMapSource({ ...parsed.data, layout: nextLayout });
  });
  expandOutline.addEventListener('click', () => {
    const position = getPos();
    const parsed = parseMindMapMarkdown(node.textContent);
    if (!editor.isEditable || typeof position !== 'number' || !parsed.ok) return;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.type.name !== 'codeBlock' || current.attrs.blockId !== node.attrs.blockId) return;
    const outlineBlocks = mindMapToOutlineBlocks(parsed.data);
    if (outlineBlocks.length === 0) {
      notice.textContent = '先添加分支节点，再展开为正文大纲';
      return;
    }
    const pmNodes = outlineBlocks.map(block => editor.state.schema.nodeFromJSON(block));
    const tr = closeHistory(editor.state.tr).insert(position + current.nodeSize, pmNodes);
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
    notice.textContent = '已展开为正文大纲';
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
  let lastRenderedTheme = document.documentElement.dataset.theme ?? 'light';
  const themeObserver = new MutationObserver(() => {
    const nextTheme = document.documentElement.dataset.theme ?? 'light';
    if (nextTheme === lastRenderedTheme) return;
    lastRenderedTheme = nextTheme;
    if (!destroyed && previewMode) {
      if (currentLanguage() === 'mermaid') renderPreview();
      else if (currentLanguage() === 'dontskb-mindmap') mindMapInstance?.refreshTheme();
    }
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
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
      const textChanged = next.textContent !== node.textContent;
      const changed = textChanged || languageChanged;
      const isSelfEmitted =
        !languageChanged &&
        currentLanguage() === 'dontskb-mindmap' &&
        lastEmittedMindMapSource !== undefined &&
        next.textContent === lastEmittedMindMapSource;
      if (isSelfEmitted) lastEmittedMindMapSource = undefined;
      node = next;
      if (languageChanged) {
        const normalized = currentLanguage();
        previewMode = isVisualLanguage(normalized) && !!next.textContent.trim();
        clearPreview();
      }
      refresh();
      if (changed && previewMode && !isSelfEmitted) renderPreview();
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
      languageSelect.destroy();
      themeObserver.disconnect();
      clearPreview();
      editor.off('selectionUpdate', reveal);
      editor.off('focus', reveal);
      editor.off('update', refresh);
    },
  };
}
