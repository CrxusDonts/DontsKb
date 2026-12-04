import { type CopyCode, codeBlockLanguage, enhanceCodeBlock, transferMediaPresentation } from './code-block';
import { createFigureIcon } from './figure-icon';
import { enhanceHtmlWork } from './html-work-fit';
import { closeMediaViewer, makeWorkZoomable, makeZoomable, refreshMediaViewer } from './media-viewer';
import { type ReaderTheme, readerTheme, renderDiagram } from './mermaid';
import { enhanceMotion } from './motion';
import { isDontskbRichBlockLanguage } from '@dontskb/editor/rich-blocks';
import { renderRichBlockElement } from '@dontskb/editor/browser/rich-block-renderer';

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
const diagrams = new Set<Diagram>();
const htmlWorkCleanups = new Set<() => void>();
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
    for (const state of diagrams) if (state.figure.isConnected) void render(state);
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
    diagrams.clear();
  });
}
