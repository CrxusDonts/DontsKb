import { createMermaidRenderer, type MermaidTheme } from '@dontskb/editor/browser/mermaid-renderer';

export type ReaderTheme = MermaidTheme;

const BLOG_THEME_VARIABLES = {
  dark: {
    darkMode: true,
    background: '#202a34',
    primaryColor: '#253949',
    primaryTextColor: '#e5ebf0',
    primaryBorderColor: '#789aaf',
    lineColor: '#a0c4d8',
    secondaryColor: '#202a34',
    tertiaryColor: '#171f27',
  },
  light: {
    background: '#fafcfd',
    primaryColor: '#dbe8ee',
    primaryTextColor: '#18232b',
    primaryBorderColor: '#54839b',
    lineColor: '#54839b',
    secondaryColor: '#eff4f7',
    tertiaryColor: '#fafcfd',
  },
} as const;

let blogRenderer: ((source: string, theme?: ReaderTheme) => Promise<string>) | undefined;

export function readerTheme(): ReaderTheme {
  const theme = document.documentElement.dataset.theme;
  return theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
    ? 'dark'
    : 'light';
}

export function toggleReaderTheme(): ReaderTheme {
  const next: ReaderTheme = readerTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  return next;
}

export function renderDiagram(source: string, theme: ReaderTheme): Promise<string> {
  blogRenderer ??= createMermaidRenderer({
    themeVariables: BLOG_THEME_VARIABLES,
    serialize: true,
    idPrefix: 'blog-mermaid',
    lengthErrorMessage: '图表源码过长',
    invalidSvgErrorMessage: '图表格式无效',
  });
  return blogRenderer(source, theme);
}
