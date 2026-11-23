import type { Mermaid } from 'mermaid';

export type ReaderTheme = 'light' | 'dark';
let renderer: Promise<Mermaid> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let diagramSequence = 0;

export function readerTheme(): ReaderTheme {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    ? 'dark'
    : 'light';
}

export function renderDiagram(source: string, theme: ReaderTheme): Promise<string> {
  const task = queue.then(async () => {
    if (source.length > 50_000) throw new Error('图表源码过长');
    renderer ??= import('mermaid')
      .then(module => module.default)
      .catch(error => {
        renderer = undefined;
        throw error;
      });
    const mermaid = await renderer;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      maxTextSize: 50_000,
      maxEdges: 500,
      htmlLabels: false,
      theme: 'base',
      themeCSS: '',
      fontFamily: 'system-ui, sans-serif',
      themeVariables:
        theme === 'dark'
          ? {
              darkMode: true,
              background: '#202a34',
              primaryColor: '#253949',
              primaryTextColor: '#e5ebf0',
              primaryBorderColor: '#789aaf',
              lineColor: '#a0c4d8',
              secondaryColor: '#202a34',
              tertiaryColor: '#171f27',
            }
          : {
              background: '#fafcfd',
              primaryColor: '#dbe8ee',
              primaryTextColor: '#18232b',
              primaryBorderColor: '#54839b',
              lineColor: '#54839b',
              secondaryColor: '#eff4f7',
              tertiaryColor: '#fafcfd',
            },
      secure: [
        'secure',
        'securityLevel',
        'startOnLoad',
        'maxTextSize',
        'maxEdges',
        'suppressErrorRendering',
        'htmlLabels',
        'theme',
        'themeVariables',
        'themeCSS',
        'fontFamily',
      ],
    });
    const container = document.createElement('div');
    container.setAttribute('aria-hidden', 'true');
    container.style.cssText = 'position:fixed;left:-100000px;top:0;width:1200px;visibility:hidden;pointer-events:none';
    document.body.append(container);
    try {
      const { svg } = await mermaid.render(`blog-mermaid-${++diagramSequence}`, source, container);
      const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      const box = root
        .getAttribute('viewBox')
        ?.trim()
        .split(/[\s,]+/)
        .map(Number);
      if (root.localName !== 'svg') throw new Error('图表格式无效');
      if (box?.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0) {
        root.setAttribute('width', String(box[2]));
        root.setAttribute('height', String(box[3]));
      }
      return new XMLSerializer().serializeToString(root);
    } finally {
      container.remove();
    }
  });
  queue = task.catch(() => undefined);
  return task;
}
