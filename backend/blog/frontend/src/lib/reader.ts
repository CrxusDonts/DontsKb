import { type CopyCode, codeBlockLanguage, enhanceCodeBlock, transferMediaPresentation } from './code-block';
import { createFigureIcon } from './figure-icon';
import { enhanceHtmlWork } from './html-work-fit';
import { closeMediaViewer, makeWorkZoomable, makeZoomable, refreshMediaViewer } from './media-viewer';
import { type ReaderTheme, readerTheme, renderDiagram } from './mermaid';
import { enhanceMotion } from './motion';
import { isDontskbRichBlockLanguage, parseMindMapMarkdown, type MindMapBlockData } from '@dontskb/editor/rich-blocks';
import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';
import type { MindMapCanvasController, MindMapThemeTokens } from '@dontskb/editor/browser/mindmap-adapter';

type Diagram = {
  figure: HTMLElement;
  source: string;
  details: HTMLDetailsElement;
  image: HTMLImageElement;
  status: HTMLElement;
  theme?: ReaderTheme;
  generation: number;
  url?: string;
  pending?: Promise<void>;
};
const BLOG_MINDMAP_THEME: Readonly<Record<ReaderTheme, MindMapThemeTokens>> = {
  light: {
    bg: '#fafcfd',
    surface: '#eff4f7',
    rootBg: '#dbe8ee',
    rootBorder: '#54839b',
    border: '#c7d6df',
    line: '#54839b',
    ink: '#18232b',
    inkMuted: '#516270',
    accent: '#54839b',
    accentSoft: '#dbe8ee',
    fontFamily: 'system-ui, -apple-system, "PingFang SC", sans-serif',
  },
  dark: {
    bg: '#202a34',
    surface: '#171f27',
    rootBg: '#253949',
    rootBorder: '#789aaf',
    border: '#364a5b',
    line: '#a0c4d8',
    ink: '#e5ebf0',
    inkMuted: '#9db1c0',
    accent: '#a0c4d8',
    accentSoft: '#253949',
    fontFamily: 'system-ui, -apple-system, "PingFang SC", sans-serif',
  },
};

type MountedBlogMindMap = {
  figure: HTMLElement;
  updateTheme: (theme: ReaderTheme) => void;
  destroy: () => void;
};

const diagrams = new Set<Diagram>();
const mindMaps = new Set<MountedBlogMindMap>();
const htmlWorkCleanups = new Set<() => void>();

function mountBlogMindMap(figure: HTMLElement, data: MindMapBlockData): Promise<void> {
  const wrapper = document.createElement('div');
  wrapper.className = 'blog-mindmap-shell';
  wrapper.style.borderRadius = '14px';
  wrapper.style.overflow = 'hidden';
  wrapper.style.border = '1px solid var(--border, #c7d6df)';

  const bar = document.createElement('div');
  bar.style.display = 'flex';
  bar.style.alignItems = 'center';
  bar.style.justifyContent = 'space-between';
  bar.style.gap = '8px';
  bar.style.padding = '8px 12px';
  bar.style.fontSize = '12px';
  bar.style.borderBottom = '1px solid var(--border, #c7d6df)';
  bar.style.background = 'var(--surface, #eff4f7)';

  const heading = document.createElement('span');
  heading.textContent = `思维导图 · ${data.nodeCount} 个节点`;
  heading.style.fontWeight = '600';

  const controls = document.createElement('div');
  controls.style.display = 'inline-flex';
  controls.style.gap = '4px';

  const makeCtrl = (label: string, aria: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('aria-label', aria);
    btn.style.cursor = 'pointer';
    btn.style.border = '1px solid var(--border, #c7d6df)';
    btn.style.background = 'transparent';
    btn.style.color = 'inherit';
    btn.style.borderRadius = '999px';
    btn.style.padding = '2px 8px';
    btn.style.fontSize = '12px';
    return btn;
  };

  const zoomOutBtn = makeCtrl('−', '缩小思维导图');
  const fitBtn = makeCtrl('适应', '适应画布居中');
  const zoomInBtn = makeCtrl('+', '放大思维导图');
  const fullBtn = makeCtrl('全屏', '全屏查看思维导图');
  controls.append(zoomOutBtn, fitBtn, zoomInBtn, fullBtn);
  bar.append(heading, controls);

  const stage = document.createElement('div');
  stage.style.width = '100%';
  stage.style.height = '380px';
  stage.style.position = 'relative';
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', `思维导图：${data.root.text}`);

  const noteBar = document.createElement('div');
  noteBar.hidden = true;
  noteBar.style.padding = '8px 12px';
  noteBar.style.fontSize = '12.5px';
  noteBar.style.borderTop = '1px solid var(--border, #c7d6df)';
  noteBar.style.background = 'var(--surface, #eff4f7)';
  noteBar.style.lineHeight = '1.5';

  wrapper.append(bar, stage, noteBar);
  figure.prepend(wrapper);

  let destroyed = false;
  let controller: MindMapCanvasController | null = null;
  let modalOverlay: HTMLElement | null = null;
  let modalController: MindMapCanvasController | null = null;

  const isCoarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const closeModal = () => {
    modalController?.destroy();
    modalController = null;
    modalOverlay?.remove();
    modalOverlay = null;
  };

  const renderNote = (selected: { text: string; note: string } | null) => {
    if (!selected || !selected.note.trim()) {
      noteBar.hidden = true;
      noteBar.textContent = '';
      return;
    }
    noteBar.hidden = false;
    noteBar.textContent = `${selected.text}：${selected.note}`;
  };

  const record: MountedBlogMindMap = {
    figure,
    updateTheme(theme) {
      const tokens = BLOG_MINDMAP_THEME[theme];
      controller?.updateTheme(tokens, theme === 'dark');
      modalController?.updateTheme(tokens, theme === 'dark');
    },
    destroy() {
      destroyed = true;
      closeModal();
      controller?.destroy();
      controller = null;
    },
  };
  mindMaps.add(record);

  return import('@dontskb/editor/browser/mindmap-adapter')
    .then(async ({ mountMindMapCanvas }) => {
      if (destroyed || !figure.isConnected) return;
      const theme = readerTheme();
      controller = await mountMindMapCanvas(stage, {
        data,
        editable: false,
        theme: BLOG_MINDMAP_THEME[theme],
        isDark: theme === 'dark',
        touchScrollPass: isCoarse,
        onSelectNode: selected => renderNote(selected),
      });
      zoomOutBtn.addEventListener('click', () => controller?.zoomOut());
      zoomInBtn.addEventListener('click', () => controller?.zoomIn());
      fitBtn.addEventListener('click', () => controller?.fit());
      fullBtn.addEventListener('click', () => {
        if (destroyed || modalOverlay) return;
        const overlay = document.createElement('div');
        overlay.style.position = 'fixed';
        overlay.style.inset = '0';
        overlay.style.zIndex = '9999';
        overlay.style.background = 'rgba(0, 0, 0, 0.52)';
        overlay.style.display = 'flex';
        overlay.style.alignItems = 'center';
        overlay.style.justifyContent = 'center';
        overlay.style.padding = '16px';

        const dialog = document.createElement('div');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', data.root.text);
        dialog.style.width = 'min(94vw, 1160px)';
        dialog.style.height = 'min(88vh, 800px)';
        dialog.style.borderRadius = '18px';
        dialog.style.overflow = 'hidden';
        dialog.style.display = 'flex';
        dialog.style.flexDirection = 'column';
        dialog.style.background = BLOG_MINDMAP_THEME[readerTheme()].bg;

        const mHead = document.createElement('div');
        mHead.style.display = 'flex';
        mHead.style.justifyContent = 'space-between';
        mHead.style.alignItems = 'center';
        mHead.style.padding = '10px 16px';
        mHead.style.borderBottom = '1px solid var(--border, #c7d6df)';
        mHead.style.color = BLOG_MINDMAP_THEME[readerTheme()].ink;
        const mTitle = document.createElement('strong');
        mTitle.textContent = data.root.text;
        const mClose = makeCtrl('关闭', '关闭全屏思维导图');
        mClose.addEventListener('click', closeModal);
        mHead.append(mTitle, mClose);

        const mStage = document.createElement('div');
        mStage.style.flex = '1 1 auto';
        mStage.style.minHeight = '0';
        dialog.append(mHead, mStage);
        overlay.append(dialog);
        overlay.addEventListener('click', event => {
          if (event.target === overlay) closeModal();
        });
        document.body.append(overlay);
        modalOverlay = overlay;

        const t = readerTheme();
        void mountMindMapCanvas(mStage, {
          data,
          editable: false,
          theme: BLOG_MINDMAP_THEME[t],
          isDark: t === 'dark',
          touchScrollPass: false,
          onSelectNode: selected => renderNote(selected),
        }).then(mc => {
          if (!modalOverlay || destroyed) {
            mc.destroy();
            return;
          }
          modalController = mc;
        });
      });
    })
    .catch(() => {
      if (destroyed || !figure.isConnected) return;
      const fallback = renderRichBlockElement('dontskb-mindmap', '');
      stage.replaceChildren(fallback.element);
    });
}
let highlighter: Promise<typeof import('highlight.js/lib/common')> | undefined;
let initialized = false;

async function waitForImage(image: HTMLImageElement) {
  if (!image.getAttribute('src')) return;
  try {
    await image.decode();
  } catch {
    if (image.isConnected && !image.closest('.mermaid-figure') && !image.dataset.readerImageFailed) {
      image.dataset.readerImageFailed = 'true';
      const hint = document.createElement('p');
      hint.className = 'diagram-status';
      hint.textContent = '图片暂时无法加载。';
      hint.setAttribute('role', 'status');
      image.closest('figure')?.append(hint);
    }
  }
}

function render(state: Diagram): Promise<void> {
  const theme = readerTheme();
  if (state.theme === theme) return state.pending ?? Promise.resolve();
  state.theme = theme;
  const generation = ++state.generation;
  state.status.textContent = '正在绘制图表…';
  state.status.setAttribute('role', 'status');
  state.status.hidden = false;
  state.figure.setAttribute('aria-busy', 'true');
  const task = (async () => {
    let url: string | undefined;
    try {
      const svg = await renderDiagram(state.source, theme);
      if (generation !== state.generation || !state.figure.isConnected) return;
      url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      // 单独解码图片，避免较晚完成的主题渲染覆盖新图片。
      const candidate = new Image();
      candidate.src = url;
      await candidate.decode();
      if (generation !== state.generation || !state.figure.isConnected) return;
      const previous = state.url;
      state.url = url;
      state.image.src = url;
      url = undefined;
      state.image.hidden = false;
      refreshMediaViewer(state.image);
      await waitForImage(state.image);
      if (previous) URL.revokeObjectURL(previous);
      if (generation === state.generation) state.status.hidden = true;
    } catch {
      if (generation !== state.generation || !state.figure.isConnected) return;
      state.status.textContent = '图表暂时无法绘制，可以展开源码阅读。';
      state.status.setAttribute('role', 'alert');
      state.details.open = true;
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (generation === state.generation) state.figure.removeAttribute('aria-busy');
    }
  })();
  state.pending = task;
  return task;
}

export async function enhanceContent(root: ParentNode = document, copyCode?: CopyCode): Promise<void> {
  for (const state of diagrams) {
    if (!state.figure.isConnected) {
      state.generation++;
      if (state.url) URL.revokeObjectURL(state.url);
      diagrams.delete(state);
    }
  }
  for (const state of mindMaps) {
    if (!state.figure.isConnected) {
      state.destroy();
      mindMaps.delete(state);
    }
  }
  const tasks: Promise<unknown>[] = [];
  for (const code of root.querySelectorAll<HTMLElement>('.prose pre > code')) {
    if (code.dataset.readerEnhanced) continue;
    code.dataset.readerEnhanced = 'true';
    const source = code.textContent ?? '';
    const language = codeBlockLanguage(code);
    if (language === 'mermaid') {
      const pre = code.parentElement!;
      const figure = document.createElement('figure');
      figure.className = 'mermaid-figure';
      transferMediaPresentation(pre, figure);
      pre.before(figure);
      const image = document.createElement('img');
      image.alt = 'Mermaid 图表';
      image.hidden = true;
      const status = document.createElement('p');
      status.className = 'diagram-status';
      const details = document.createElement('details');
      details.className = 'diagram-source';
      const summary = document.createElement('summary');
      summary.append(createFigureIcon('m9 6-6 6 6 6m6-12 6 6-6 6'), '查看源码');
      details.append(summary, pre);
      figure.append(image, status, details);
      makeZoomable(image, '放大图表');
      const state: Diagram = { figure, source, image, details, status, generation: 0 };
      diagrams.add(state);
      tasks.push(render(state));
    } else if (language === 'dontskb-mindmap') {
      const pre = code.parentElement!;
      const figure = document.createElement('figure');
      figure.className = 'rich-block-figure mindmap-figure';
      transferMediaPresentation(pre, figure);
      pre.before(figure);
      const parsed = parseMindMapMarkdown(source);
      const details = document.createElement('details');
      details.className = 'diagram-source';
      const summary = document.createElement('summary');
      summary.textContent = '查看源码';
      details.append(summary, pre);
      if (!parsed.ok) {
        const status = document.createElement('p');
        status.className = 'diagram-status';
        status.setAttribute('role', 'alert');
        status.textContent = `思维导图数据无效：${parsed.error}`;
        details.open = true;
        figure.append(status, details);
      } else {
        figure.append(details);
        tasks.push(mountBlogMindMap(figure, parsed.data));
      }
    } else if (language && isDontskbRichBlockLanguage(language)) {
      const pre = code.parentElement!;
      const figure = document.createElement('figure');
      figure.className = 'rich-block-figure';
      transferMediaPresentation(pre, figure);
      pre.before(figure);
      const rendered = renderRichBlockElement(language, source);
      const details = document.createElement('details');
      details.className = 'diagram-source';
      const summary = document.createElement('summary');
      summary.textContent = '查看源码';
      if (!rendered.ok) details.open = true;
      details.append(summary, pre);
      figure.append(rendered.element, details);
    } else if (language) {
      tasks.push(
        (async () => {
          try {
            highlighter ??= import('highlight.js/lib/common');
            const { default: hljs } = await highlighter;
            if (hljs.getLanguage(language)) {
              code.innerHTML = hljs.highlight(source, { language, ignoreIllegals: true }).value;
              code.classList.add('hljs');
            }
          } catch {
            /* Plain code remains readable if highlighting is unavailable. */
          }
        })(),
      );
    }
    enhanceCodeBlock(code, source, language, copyCode);
  }
  for (const image of root.querySelectorAll<HTMLImageElement>('.prose figure img')) {
    makeZoomable(image);
    tasks.push(waitForImage(image));
  }
  for (const work of root.querySelectorAll<HTMLIFrameElement>('.prose figure > iframe[srcdoc][sandbox="allow-scripts"]')) {
    htmlWorkCleanups.add(enhanceHtmlWork(work));
    makeWorkZoomable(work);
  }
  enhanceMotion(root);
  await Promise.all(tasks);
  // 等待预览时可能又切换了主题；等最新一轮渲染完成后再报告完成。
  let pending: (Promise<void> | undefined)[];
  let current: Diagram[];
  do {
    current = [...diagrams].filter(state => (root as Node).contains(state.figure));
    pending = current.map(state => state.pending);
    await Promise.all(pending);
  } while (current.some((state, index) => state.figure.isConnected && state.pending !== pending[index]));
}

export function initializeReader() {
  if (initialized) return;
  initialized = true;
  void enhanceContent();
  const refresh = () => {
    const theme = readerTheme();
    for (const state of diagrams) if (state.figure.isConnected) void render(state);
    for (const state of mindMaps) if (state.figure.isConnected) state.updateTheme(theme);
  };
  const observer = new MutationObserver(refresh);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const system = matchMedia('(prefers-color-scheme: dark)');
  system.addEventListener('change', refresh);
  addEventListener('pagehide', event => {
    closeMediaViewer();
    if (event.persisted) return;
    observer.disconnect();
    system.removeEventListener('change', refresh);
    for (const cleanup of htmlWorkCleanups) cleanup();
    htmlWorkCleanups.clear();
    for (const state of diagrams) {
      state.generation++;
      if (state.url) URL.revokeObjectURL(state.url);
    }
    for (const state of mindMaps) state.destroy();
    mindMaps.clear();
    diagrams.clear();
  });
}
