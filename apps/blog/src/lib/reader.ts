import { enhanceCodeBlock, transferMediaPresentation } from './code-block';
import { closeMediaViewer, makeZoomable, refreshMediaViewer } from './media-viewer';
import { type ReaderTheme, readerTheme, renderDiagram } from './mermaid';
import { enhanceMotion } from './motion';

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
      // Decode separately so a late theme render cannot replace a newer image.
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

export async function enhanceContent(root: ParentNode = document): Promise<void> {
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
    const language = [...code.classList]
      .find(name => /^language-/i.test(name))
      ?.slice(9)
      .toLowerCase();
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
      summary.textContent = '查看源码';
      details.append(summary, pre);
      figure.append(image, status, details);
      makeZoomable(image, '放大图表');
      const state: Diagram = { figure, source, image, details, status, generation: 0 };
      diagrams.add(state);
      tasks.push(render(state));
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
    enhanceCodeBlock(code, source, language);
  }
  for (const image of root.querySelectorAll<HTMLImageElement>('.prose figure img')) {
    makeZoomable(image);
    tasks.push(waitForImage(image));
  }
  enhanceMotion(root);
  await Promise.all(tasks);
  // A theme change can supersede the initial render while a preview is waiting.
  // Only report completion after the latest connected generations have settled.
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
    for (const state of diagrams) {
      state.generation++;
      if (state.url) URL.revokeObjectURL(state.url);
    }
    diagrams.clear();
  });
}
