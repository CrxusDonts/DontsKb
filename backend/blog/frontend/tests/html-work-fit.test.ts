// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HTML_FIT_MESSAGE_TYPE } from '@dontskb/editor/browser/html-embed-fit';
import { enhanceHtmlWork, getRawHtmlWorkSrcdoc } from '../src/lib/html-work-fit';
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
    cleanups.push(enhanceHtmlWork(iframe));
    makeWorkZoomable(iframe);

    Object.defineProperty(stage(), 'clientWidth', { configurable: true, value: 700 });
    window.dispatchEvent(new Event('resize'));

    // Immediately receives raw source & static SVG dimensions before script execution
    expect(getRawHtmlWorkSrcdoc(iframe)).toBe(originalSrcdoc);
    expect(iframe.getAttribute('srcdoc')).toContain('data-dontskb-fit="1"');
    expect(figure.querySelector('.html-work-zoom')?.parentElement).toBe(figure);
    expect(iframe.dataset.naturalWidth).toBe('952');
    expect(iframe.dataset.naturalHeight).toBe('552');

    // Simulate resize + metrics message from sandbox contentWindow
    Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: window });
    const injectedSrcdoc = iframe.getAttribute('srcdoc') ?? '';
    const match = /fitId = "([^"]+)"/.exec(injectedSrcdoc);
    expect(match).not.toBeNull();
    const instanceId = match![1]!;

    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { type: HTML_FIT_MESSAGE_TYPE, instanceId, width: 952, height: 552 },
      }),
    );

    expect(iframe.style.width).toBe('952px');
    expect(iframe.style.height).toBe('552px');
    expect(iframe.style.transform).toContain('scale(');
    expect(stage().style.height).toBe(`${Math.ceil((552 * 700) / 952)}px`);

    // Respects locked figure height while still fitting horizontally
    const lockedFigure = document.createElement('figure');
    lockedFigure.style.height = '320px';
    const lockedFrame = document.createElement('iframe');
    lockedFrame.setAttribute('sandbox', 'allow-scripts');
    lockedFrame.setAttribute('srcdoc', originalSrcdoc);
    lockedFigure.append(lockedFrame);
    document.body.append(lockedFigure);
    cleanups.push(enhanceHtmlWork(lockedFrame));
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
    cleanups.push(enhanceHtmlWork(frameBoth));
    expect(frameBoth.dataset.naturalWidth).toBe('984');
    expect(frameBoth.dataset.naturalHeight).toBe('584');

    const responsiveSrcdoc = '<!doctype html><html><head><style>body{padding:16px}</style></head><body><p>Responsive</p></body></html>';
    const respFigure = document.createElement('figure');
    const respFrame = document.createElement('iframe');
    respFrame.setAttribute('sandbox', 'allow-scripts');
    respFrame.setAttribute('srcdoc', responsiveSrcdoc);
    respFigure.append(respFrame);
    document.body.append(respFigure);

    cleanups.push(enhanceHtmlWork(respFrame));
    const respStage = respFigure.querySelector<HTMLElement>('.html-work-stage')!;
    Object.defineProperty(respStage, 'clientWidth', { configurable: true, value: 480 });
    Object.defineProperty(respFrame, 'contentWindow', { configurable: true, value: window });
    const respId = /fitId = "([^"]+)"/.exec(respFrame.getAttribute('srcdoc') ?? '')![1]!;

    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: { type: HTML_FIT_MESSAGE_TYPE, instanceId: respId, width: 1, height: 260 },
      }),
    );

    expect(respFrame.dataset.naturalWidth).toBeUndefined();
    expect(respFrame.dataset.naturalHeight).toBe('260');
    expect(respFrame.style.transform).toBe('');
    expect(respStage.style.height).toBe('260px');
  });
});
