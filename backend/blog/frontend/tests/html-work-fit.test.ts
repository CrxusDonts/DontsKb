// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HTML_FIT_MESSAGE_TYPE } from '@dontskb/editor/browser/html-embed-fit';
import {
  enhanceHtmlWork,
  getRawHtmlWorkSrcdoc,
  hydrateInlineHtmlWork,
  syncInlineHtmlWorkTheme,
} from '../src/lib/html-work-fit';
import { makeWorkZoomable } from '../src/lib/media-viewer';

describe('blog html work adaptive container', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('scales wide fixed SVG diagrams to column width, adapts stage height, and preserves raw source for lightbox', () => {
    const originalSrcdoc =
      '<!doctype html><html><head><style>body{padding:16px}svg{width:100%;min-width:920px;height:auto}</style></head><body><svg viewBox="0 0 920 520"></svg></body></html>';
    const figure = document.createElement('figure');
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('height', '480');
    iframe.setAttribute('title', '图 1');
    iframe.setAttribute('srcdoc', originalSrcdoc);
    figure.append(iframe);
    document.body.append(figure);

    const stage = () => figure.querySelector<HTMLElement>('.html-work-stage')!;
    const enhanced = enhanceHtmlWork(iframe);
    cleanups.push(enhanced.cleanup);
    const liveFrame = enhanced.frame;
    expect(liveFrame).not.toBe(iframe);
    expect(iframe.isConnected).toBe(false);
    expect(liveFrame.isConnected).toBe(true);
    makeWorkZoomable(liveFrame);

    Object.defineProperty(stage(), 'clientWidth', { configurable: true, value: 700 });
    window.dispatchEvent(new Event('resize'));

    // Immediately receives raw source & static SVG dimensions before script execution
    expect(getRawHtmlWorkSrcdoc(liveFrame)).toBe(originalSrcdoc);
    expect(liveFrame.getAttribute('srcdoc')).toContain('data-dontskb-fit="1"');
    expect(figure.querySelector('.html-work-zoom')?.parentElement).toBe(figure);
    expect(liveFrame.dataset.naturalWidth).toBe('952');
    expect(liveFrame.dataset.naturalHeight).toBe('552');

    // Simulate resize + metrics message from sandbox contentWindow
    Object.defineProperty(liveFrame, 'contentWindow', { configurable: true, value: window });
    const injectedSrcdoc = liveFrame.getAttribute('srcdoc') ?? '';
    const match = /fitId = "([^"]+)"/.exec(injectedSrcdoc);
    expect(match).not.toBeNull();
    const instanceId = match![1]!;

    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 952, height: 552 },
      }),
    );

    expect(liveFrame.style.width).toBe('952px');
    expect(liveFrame.style.height).toBe('552px');
    expect(liveFrame.style.transform).toContain('scale(');
    expect(stage().style.height).toBe(`${Math.ceil((552 * 700) / 952)}px`);

    // Respects locked figure height while still fitting horizontally
    const lockedFigure = document.createElement('figure');
    lockedFigure.style.height = '320px';
    const lockedFrame = document.createElement('iframe');
    lockedFrame.setAttribute('sandbox', 'allow-scripts');
    lockedFrame.setAttribute('srcdoc', originalSrcdoc);
    lockedFigure.append(lockedFrame);
    document.body.append(lockedFigure);
    cleanups.push(enhanceHtmlWork(lockedFrame).cleanup);
    expect(lockedFigure.style.height).toBe('320px');
  });

  it('accounts for combined html, body padding and keeps responsive html unscaled', () => {
    const htmlBodySrcdoc =
      '<!doctype html><html><head><style>html, body { padding: 16px } svg { width: 100%; min-width: 920px; height: auto }</style></head><body><svg viewBox="0 0 920 520"></svg></body></html>';
    const figBoth = document.createElement('figure');
    const frameBoth = document.createElement('iframe');
    frameBoth.setAttribute('sandbox', 'allow-scripts');
    frameBoth.setAttribute('srcdoc', htmlBodySrcdoc);
    figBoth.append(frameBoth);
    document.body.append(figBoth);
    const enhancedBoth = enhanceHtmlWork(frameBoth);
    cleanups.push(enhancedBoth.cleanup);
    expect(enhancedBoth.frame.dataset.naturalWidth).toBe('984');
    expect(enhancedBoth.frame.dataset.naturalHeight).toBe('584');

    const responsiveSrcdoc =
      '<!doctype html><html><head><style>body{padding:16px}</style></head><body><p>Responsive</p></body></html>';
    const respFigure = document.createElement('figure');
    const respFrame = document.createElement('iframe');
    respFrame.setAttribute('sandbox', 'allow-scripts');
    respFrame.setAttribute('srcdoc', responsiveSrcdoc);
    respFigure.append(respFrame);
    document.body.append(respFigure);

    const enhancedResp = enhanceHtmlWork(respFrame);
    cleanups.push(enhancedResp.cleanup);
    const liveResp = enhancedResp.frame;
    const respStage = respFigure.querySelector<HTMLElement>('.html-work-stage')!;
    Object.defineProperty(respStage, 'clientWidth', { configurable: true, value: 480 });
    Object.defineProperty(liveResp, 'contentWindow', { configurable: true, value: window });
    const respId = /fitId = "([^"]+)"/.exec(liveResp.getAttribute('srcdoc') ?? '')![1]!;

    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { type: HTML_FIT_MESSAGE_TYPE, instanceId: respId, width: 1, height: 260 },
      }),
    );

    expect(liveResp.dataset.naturalWidth).toBeUndefined();
    expect(liveResp.dataset.naturalHeight).toBe('260');
    expect(liveResp.style.transform).toBe('');
    expect(respStage.style.height).toBe('260px');
  });

  it('hydrates declarative shadow DOM inline works, syncs explicit theme, and attaches zoom trigger', () => {
    const figure = document.createElement('figure');
    figure.innerHTML =
      '<div class="html-work-inline" data-html-work-title="架构图" data-natural-width="960" data-natural-height="560"><template shadowrootmode="open"><style>:host{display:block}</style><div class="html-work-doc"><div class="html-work-body"><svg viewBox="0 0 960 560"></svg></div></div></template></div>';
    document.body.append(figure);
    const host = figure.querySelector<HTMLElement>('.html-work-inline')!;

    hydrateInlineHtmlWork(host, 'dark');
    expect(host.shadowRoot).not.toBeNull();
    expect(host.shadowRoot?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 960 560');
    expect(host.querySelector('template')).toBeNull();
    expect(host.dataset.theme).toBe('dark');

    syncInlineHtmlWorkTheme(host, 'system');
    expect(host.dataset.theme).toBeUndefined();

    makeWorkZoomable(host);
    const zoomBtn = figure.querySelector<HTMLButtonElement>('.html-work-zoom');
    expect(zoomBtn).not.toBeNull();
    expect(zoomBtn?.getAttribute('aria-label')).toBe('放大图表：架构图');
  });
});
