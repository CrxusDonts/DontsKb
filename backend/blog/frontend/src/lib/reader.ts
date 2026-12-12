import { type CopyCode, codeBlockLanguage, enhanceCodeBlock, transferMediaPresentation } from './code-block';
import { createFigureIcon } from './figure-icon';
import {
  currentThemePreference,
  enhanceHtmlWork,
  hydrateInlineHtmlWork,
  syncInlineHtmlWorkTheme,
} from './html-work-fit';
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
const inlineHtmlWorks = new Set<HTMLElement>();
const htmlWorkCleanups = new Set<() => void>();

function mindMapStageHeight(nodeCount: number): string {
  if (nodeCount > 24) return '520px';
  if (nodeCount > 12) return '450px';
  return '380px';
}

function mountBlogMindMap(figure: HTMLElement, data: MindMapBlockData): Promise<void> {
  const wrapper = document.createElement('div');
  wrapper.className = 'blog-mindmap-shell';

  const bar = document.createElement('div');
  bar.className = 'blog-mindmap-bar';

  const headingGroup = document.createElement('div');
  headingGroup.className = 'blog-mindmap-heading';
  const heading = document.createElement('span');
  heading.className = 'blog-mindmap-title';
  heading.textContent = `思维导图 · ${data.nodeCount} 个节点`;
  const hint = document.createElement('span');
  hint.className = 'blog-mindmap-hint';
  hint.textContent = '可拖拽画布 · 全屏看全貌';
  headingGroup.append(heading, hint);

  const controls = document.createElement('div');
  controls.className = 'blog-mindmap-controls';

  const makeCtrl = (label: string, aria: string, extraClass?: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.className = extraClass ? `blog-mindmap-btn ${extraClass}` : 'blog-mindmap-btn';
    btn.setAttribute('aria-label', aria);
    return btn;
  };

  const zoomOutBtn = makeCtrl('−', '缩小思维导图');
  const zoomLabelBtn = makeCtrl('100%', '重置缩放为 100%', 'blog-mindmap-scale');
  const zoomInBtn = makeCtrl('+', '放大思维导图');
  const fitBtn = makeCtrl('全览', '适应画布查看全貌');
  const fullBtn = makeCtrl('全屏', '全屏查看思维导图', 'blog-mindmap-btn-primary');
  controls.append(zoomOutBtn, zoomLabelBtn, zoomInBtn, fitBtn, fullBtn);
  bar.append(headingGroup, controls);

  const stage = document.createElement('div');
  stage.className = 'blog-mindmap-stage';
  stage.style.height = mindMapStageHeight(data.nodeCount);
  stage.setAttribute('role', 'region');
  stage.setAttribute('aria-label', `思维导图：${data.root.text}`);

  const noteBar = document.createElement('div');
  noteBar.className = 'blog-mindmap-note';
  noteBar.hidden = true;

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
      const updateScaleBadge = (scale: number) => {
        zoomLabelBtn.textContent = `${Math.round(scale * 100)}%`;
      };
      controller = await mountMindMapCanvas(stage, {
        data,
        editable: false,
        theme: BLOG_MINDMAP_THEME[theme],
        isDark: theme === 'dark',
        touchScrollPass: isCoarse,
        minInitialScale: 0.72,
        onSelectNode: selected => renderNote(selected),
        onScaleChange: updateScaleBadge,
      });
      updateScaleBadge(controller.getScale());
      zoomOutBtn.addEventListener('click', () => controller?.zoomOut());
      zoomLabelBtn.addEventListener('click', () => controller?.resetZoom());
      zoomInBtn.addEventListener('click', () => controller?.zoomIn());
      fitBtn.addEventListener('click', () => controller?.fit());
      fullBtn.addEventListener('click', () => {
        if (destroyed || modalOverlay) return;
        const overlay = document.createElement('div');
        overlay.className = 'blog-mindmap-overlay';

        const dialog = document.createElement('div');
        dialog.className = 'blog-mindmap-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', data.root.text);
        dialog.style.background = BLOG_MINDMAP_THEME[readerTheme()].bg;

        const mHead = document.createElement('div');
        mHead.className = 'blog-mindmap-bar';
        mHead.style.color = BLOG_MINDMAP_THEME[readerTheme()].ink;
        const mTitle = document.createElement('strong');
        mTitle.className = 'blog-mindmap-dialog-title';
        mTitle.textContent = `${data.root.text}（${data.nodeCount} 个节点）`;
        const mControls = document.createElement('div');
        mControls.className = 'blog-mindmap-controls';
        const mZoomOut = makeCtrl('−', '缩小思维导图');
        const mZoomLabel = makeCtrl('100%', '重置缩放为 100%', 'blog-mindmap-scale');
        const mZoomIn = makeCtrl('+', '放大思维导图');
        const mFit = makeCtrl('全览', '适应窗口查看全貌');
        const mClose = makeCtrl('关闭', '关闭全屏思维导图');
        mClose.addEventListener('click', closeModal);
        mControls.append(mZoomOut, mZoomLabel, mZoomIn, mFit, mClose);
        mHead.append(mTitle, mControls);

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
        const updateModalScale = (scale: number) => {
          mZoomLabel.textContent = `${Math.round(scale * 100)}%`;
        };
        void mountMindMapCanvas(mStage, {
          data,
          editable: false,
          theme: BLOG_MINDMAP_THEME[t],
          isDark: t === 'dark',
          touchScrollPass: false,
          onSelectNode: selected => renderNote(selected),
          onScaleChange: updateModalScale,
        }).then(mc => {
          if (!modalOverlay || destroyed) {
            mc.destroy();
            return;
          }
          modalController = mc;
          updateModalScale(mc.getScale());
          mZoomOut.addEventListener('click', () => modalController?.zoomOut());
          mZoomLabel.addEventListener('click', () => modalController?.resetZoom());
          mZoomIn.addEventListener('click', () => modalController?.zoomIn());
          mFit.addEventListener('click', () => modalController?.fit());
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
  for (const host of inlineHtmlWorks) {
    if (!host.isConnected) inlineHtmlWorks.delete(host);
  }
  const tasks: Promise<unknown>[] = [];
  for (const code of root.querySelectorAll<HTMLElement>('.prose pre > code')) {
    if (code.dataset.readerEnhanced) continue;
    code.dataset.readerEnhanced = 'true';
    const source = code.textContent ?? '';
    const language = codeBlockLanguage(code);
    let keepSourceCodeBlock = true;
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
      if (!parsed.ok) {
        const details = document.createElement('details');
        details.className = 'diagram-source';
        const summary = document.createElement('summary');
        summary.textContent = '查看源码';
        details.append(summary, pre);
        const status = document.createElement('p');
        status.className = 'diagram-status';
        status.setAttribute('role', 'alert');
        status.textContent = `思维导图数据无效：${parsed.error}`;
        details.open = true;
        figure.append(status, details);
      } else {
        pre.remove?.();
        keepSourceCodeBlock = false;
        tasks.push(mountBlogMindMap(figure, parsed.data));
      }
    } else if (language && isDontskbRichBlockLanguage(language)) {
      const pre = code.parentElement!;
      const figure = document.createElement('figure');
      figure.className = 'rich-block-figure';
      transferMediaPresentation(pre, figure);
      pre.before(figure);
      const rendered = renderRichBlockElement(language, source);
      if (!rendered.ok) {
        const details = document.createElement('details');
        details.className = 'diagram-source';
        const summary = document.createElement('summary');
        summary.textContent = '查看源码';
        details.open = true;
        details.append(summary, pre);
        figure.append(rendered.element, details);
      } else {
        pre.remove?.();
        keepSourceCodeBlock = false;
        figure.append(rendered.element);
      }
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
    if (keepSourceCodeBlock) {
      enhanceCodeBlock(code, source, language, copyCode);
    }
  }
  for (const image of root.querySelectorAll<HTMLImageElement>('.prose figure img')) {
    makeZoomable(image);
    tasks.push(waitForImage(image));
  }
  const themePreference = currentThemePreference();
  for (const inlineHost of root.querySelectorAll<HTMLElement>('.prose figure > .html-work-inline')) {
    hydrateInlineHtmlWork(inlineHost, themePreference);
    inlineHtmlWorks.add(inlineHost);
    makeWorkZoomable(inlineHost);
  }
  for (const work of root.querySelectorAll<HTMLIFrameElement>(
    '.prose figure > iframe[srcdoc][sandbox="allow-scripts"]',
  )) {
    const enhanced = enhanceHtmlWork(work);
    htmlWorkCleanups.add(enhanced.cleanup);
    makeWorkZoomable(enhanced.frame);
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
    const themePreference = currentThemePreference();
    for (const state of diagrams) if (state.figure.isConnected) void render(state);
    for (const state of mindMaps) if (state.figure.isConnected) state.updateTheme(theme);
    for (const host of inlineHtmlWorks) if (host.isConnected) syncInlineHtmlWorkTheme(host, themePreference);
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
    inlineHtmlWorks.clear();
    diagrams.clear();
  });
}
