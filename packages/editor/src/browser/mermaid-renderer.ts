import type { Mermaid } from 'mermaid';

export type MermaidTheme = 'light' | 'dark';
export type MermaidThemeVariables = Record<string, string | boolean>;

export interface MermaidRendererOptions {
  themeVariables?: Readonly<Record<MermaidTheme, MermaidThemeVariables>> | undefined;
  serialize?: boolean | undefined;
  idPrefix?: string | undefined;
  lengthErrorMessage?: string | undefined;
  invalidSvgErrorMessage?: string | undefined;
}

const DEFAULT_THEME_VARIABLES: Readonly<Record<MermaidTheme, MermaidThemeVariables>> = {
  light: {
    primaryColor: '#f5f3ee',
    primaryTextColor: '#1a1918',
    primaryBorderColor: '#c4573a',
    lineColor: '#66635c',
    secondaryColor: '#f9ede9',
    tertiaryColor: '#fcfaf6',
  },
  dark: {
    primaryColor: '#1c1b19',
    primaryTextColor: '#f2efea',
    primaryBorderColor: '#df7358',
    lineColor: '#9a958c',
    secondaryColor: '#2a1e1b',
    tertiaryColor: '#141312',
  },
};

const SECURE_MERMAID_KEYS = [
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
];

let mermaidModule: Promise<Mermaid> | undefined;
let initializedTheme: MermaidTheme | undefined;
let initializedThemeVariables: Readonly<Record<MermaidTheme, MermaidThemeVariables>> | undefined;
let renderQueue: Promise<unknown> = Promise.resolve();
let diagramSequence = 0;

function loadMermaid(): Promise<Mermaid> {
  mermaidModule ??= import('mermaid')
    .then(module => module.default)
    .catch((error: unknown) => {
      mermaidModule = undefined;
      throw error;
    });
  return mermaidModule;
}

export function createMermaidRenderer(options: MermaidRendererOptions = {}) {
  const themeVariablesByTheme = options.themeVariables ?? DEFAULT_THEME_VARIABLES;
  const serialize = options.serialize ?? false;
  const idPrefix = options.idPrefix ?? 'mermaid';
  const lengthErrorMessage = options.lengthErrorMessage ?? 'Mermaid source exceeds the preview limit.';
  const invalidSvgErrorMessage = options.invalidSvgErrorMessage;

  async function renderOnce(source: string, themeOverride?: MermaidTheme): Promise<string> {
    if (source.length > 50_000) throw new Error(lengthErrorMessage);
    // 主题切换后需要用对应调色板重新初始化 mermaid
    const theme: MermaidTheme =
      themeOverride ?? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    const mermaid = await loadMermaid();
    if (initializedTheme !== theme || initializedThemeVariables !== themeVariablesByTheme) {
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
        themeVariables: themeVariablesByTheme[theme],
        // Diagram directives cannot loosen the host's security or inject page CSS.
        secure: SECURE_MERMAID_KEYS,
      });
      initializedTheme = theme;
      initializedThemeVariables = themeVariablesByTheme;
    }
    // Mermaid needs a mounted measuring surface, separate from ProseMirror's DOM.
    const container = document.createElement('div');
    container.setAttribute('aria-hidden', 'true');
    container.style.cssText = 'position:fixed;left:-100000px;top:0;width:1200px;visibility:hidden;pointer-events:none;';
    document.body.append(container);
    try {
      const { svg } = await mermaid.render(`${idPrefix}-${++diagramSequence}`, source, container);
      // Percentage SVG dimensions fall back to 300×150 as an <img>, making zoom unreadable.
      const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
      if (invalidSvgErrorMessage && root.localName !== 'svg') throw new Error(invalidSvgErrorMessage);
      const box = root
        .getAttribute('viewBox')
        ?.trim()
        .split(/[\s,]+/)
        .map(Number);
      if (root.localName === 'svg' && box?.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0) {
        root.setAttribute('width', String(box[2]));
        root.setAttribute('height', String(box[3]));
        return new XMLSerializer().serializeToString(root);
      }
      return invalidSvgErrorMessage ? new XMLSerializer().serializeToString(root) : svg;
    } finally {
      container.remove();
    }
  }

  return (source: string, theme?: MermaidTheme): Promise<string> => {
    if (!serialize) return renderOnce(source, theme);
    const task = renderQueue.then(() => renderOnce(source, theme));
    renderQueue = task.catch(() => undefined);
    return task;
  };
}

const defaultRenderer = createMermaidRenderer();

export async function renderMermaid(source: string): Promise<string> {
  return defaultRenderer(source);
}
