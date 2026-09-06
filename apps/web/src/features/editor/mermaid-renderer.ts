import type { Mermaid } from 'mermaid';

let renderer: Promise<Mermaid> | undefined;

function loadRenderer() {
  renderer ??= import('mermaid').then(({ default: mermaid }) => {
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
      themeVariables: {
        primaryColor: '#eeeee8', primaryTextColor: '#292925', primaryBorderColor: '#888b7b',
        lineColor: '#747868', secondaryColor: '#f5f3ed', tertiaryColor: '#faf9f6',
      },
      // Diagram directives cannot loosen the host's security or inject page CSS.
      secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges',
        'suppressErrorRendering', 'htmlLabels', 'themeCSS', 'fontFamily'],
    });
    return mermaid;
  }).catch((error: unknown) => { renderer = undefined; throw error; });
  return renderer;
}

export async function renderMermaid(source: string): Promise<string> {
  if (source.length > 50_000) throw new Error('Mermaid source exceeds the preview limit.');
  const mermaid = await loadRenderer();
  // Mermaid needs a mounted measuring surface, separate from ProseMirror's DOM.
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position:fixed;left:-100000px;top:0;width:1200px;visibility:hidden;pointer-events:none;';
  document.body.append(container);
  try {
    const { svg } = await mermaid.render(`mermaid-${crypto.randomUUID()}`, source, container);
    // Percentage SVG dimensions fall back to 300×150 as an <img>, making zoom unreadable.
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
    const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
    if (root.localName === 'svg' && box?.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0) {
      root.setAttribute('width', String(box[2]));
      root.setAttribute('height', String(box[3]));
      return new XMLSerializer().serializeToString(root);
    }
    return svg;
  } finally {
    container.remove();
  }
}
