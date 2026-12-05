import {
  createMermaidRenderer,
  type MermaidTheme,
  type MermaidThemeVariables,
} from '@dontskb/editor/browser/mermaid-renderer';

const NATIVE_MERMAID_THEME_VARIABLES: Readonly<Record<MermaidTheme, MermaidThemeVariables>> = {
  light: {
    primaryColor: '#ecece9',
    primaryTextColor: '#111113',
    primaryBorderColor: '#b4791f',
    lineColor: '#6e6e73',
    secondaryColor: '#f7ead7',
    tertiaryColor: '#fbfbfa',
  },
  dark: {
    primaryColor: '#2a2a2e',
    primaryTextColor: '#f5f5f7',
    primaryBorderColor: '#e9b45c',
    lineColor: '#98989f',
    secondaryColor: '#241c12',
    tertiaryColor: '#151518',
  },
};

const renderNativeMermaid = createMermaidRenderer({
  themeVariables: NATIVE_MERMAID_THEME_VARIABLES,
});

interface MermaidPngResult {
  pngBase64: string;
  width: number;
  height: number;
}

const MAX_RASTER_DIM = 2400;
const MAX_RASTER_AREA = 6_000_000;

function parseSvgSize(svg: string): { width: number; height: number } {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  if (root.localName === 'svg') {
    const rawW = Number.parseFloat(root.getAttribute('width') ?? '');
    const rawH = Number.parseFloat(root.getAttribute('height') ?? '');
    if (Number.isFinite(rawW) && rawW > 0 && Number.isFinite(rawH) && rawH > 0) {
      return { width: Math.ceil(rawW), height: Math.ceil(rawH) };
    }
    const viewBox = root
      .getAttribute('viewBox')
      ?.trim()
      .split(/[\s,]+/)
      .map(Number);
    if (viewBox?.length === 4 && viewBox.every(Number.isFinite) && viewBox[2]! > 0 && viewBox[3]! > 0) {
      return { width: Math.ceil(viewBox[2]!), height: Math.ceil(viewBox[3]!) };
    }
  }
  return { width: 640, height: 360 };
}

async function renderMermaidPng(
  source: string,
  theme: 'light' | 'dark' = 'light',
  pixelRatio = 2,
): Promise<MermaidPngResult> {
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('Mermaid source is empty.');
  }
  if (source.length > 50_000) {
    throw new Error('Mermaid source exceeds the preview limit.');
  }
  const resolvedTheme: MermaidTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = resolvedTheme;

  const svg = await renderNativeMermaid(source, resolvedTheme);
  const { width: cssW, height: cssH } = parseSvgSize(svg);
  const dpr = Math.min(3, Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 2));
  const maxDimScale = MAX_RASTER_DIM / Math.max(cssW, cssH);
  const maxAreaScale = Math.sqrt(MAX_RASTER_AREA / (cssW * cssH));
  const scale = Math.min(dpr, maxDimScale, maxAreaScale);
  const pxW = Math.max(1, Math.round(cssW * scale));
  const pxH = Math.max(1, Math.round(cssH * scale));

  const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = blobUrl;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = pxW;
    canvas.height = pxH;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    context.drawImage(image, 0, 0, pxW, pxH);
    const dataUrl = canvas.toDataURL('image/png');
    const prefix = 'data:image/png;base64,';
    if (!dataUrl.startsWith(prefix)) {
      throw new Error('Unexpected PNG encoding.');
    }
    return {
      pngBase64: dataUrl.slice(prefix.length),
      width: pxW,
      height: pxH,
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

Object.assign(window, {
  dontskbMermaidRender: renderNativeMermaid,
  dontskbMermaidRenderPng: renderMermaidPng,
});
