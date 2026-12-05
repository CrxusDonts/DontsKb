import {
  computeHtmlFit,
  createHtmlHeightGuard,
  extractStaticSvgSize,
  injectHtmlMeasureScript,
  parseHtmlMetrics,
} from '@dontskb/editor/browser/html-embed-fit';

const rawSources = new WeakMap<HTMLIFrameElement, string>();
let nextIdCounter = 0;

function nextInstanceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  nextIdCounter += 1;
  return `blog-html-${nextIdCounter}`;
}

export function getRawHtmlWorkSrcdoc(frame: HTMLIFrameElement): string | undefined {
  return rawSources.get(frame);
}

export interface EnhancedHtmlWork {
  frame: HTMLIFrameElement;
  cleanup: () => void;
}

export type InlineThemePreference = 'light' | 'dark' | 'system';

export function currentThemePreference(): InlineThemePreference {
  const attr = document.documentElement.dataset.theme;
  return attr === 'light' || attr === 'dark' ? attr : 'system';
}

export function syncInlineHtmlWorkTheme(host: HTMLElement, preference: InlineThemePreference): void {
  if (preference === 'light' || preference === 'dark') {
    host.dataset.theme = preference;
  } else {
    delete host.dataset.theme;
  }
}

/**
 * Upgrade Declarative Shadow DOM `<template shadowrootmode="open">` when content was injected
 * dynamically (such as author preview via `innerHTML`) and sync the host's explicit theme state.
 */
export function hydrateInlineHtmlWork(
  host: HTMLElement,
  preference: InlineThemePreference = currentThemePreference(),
): void {
  if (!host.shadowRoot) {
    const template = host.querySelector<HTMLTemplateElement>(':scope > template[shadowrootmode="open"]');
    if (template && typeof host.attachShadow === 'function') {
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.append(template.content.cloneNode(true));
      template.remove();
    }
  }
  syncInlineHtmlWorkTheme(host, preference);
}

/**
 * Wrap a blog `<figure> > <iframe srcdoc>` in a responsive measurement stage by mounting a fresh
 * sandboxed `<iframe>` once with its final `srcdoc`, avoiding reparenting + double `srcdoc`
 * navigation races that can blank inline frames under aggressive script deferrers.
 */
export function enhanceHtmlWork(sourceFrame: HTMLIFrameElement): EnhancedHtmlWork {
  const parent = sourceFrame.parentElement;
  if (!parent || sourceFrame.dataset.htmlWorkEnhanced === 'true') {
    return { frame: sourceFrame, cleanup: () => {} };
  }

  const rawSrcdoc = sourceFrame.getAttribute('srcdoc') ?? (sourceFrame as { srcdoc?: string }).srcdoc ?? '';
  if (!rawSrcdoc) {
    sourceFrame.dataset.htmlWorkEnhanced = 'true';
    return { frame: sourceFrame, cleanup: () => {} };
  }

  const figure = parent.tagName?.toLowerCase() === 'figure' ? parent : null;
  const lockedHeight = Boolean(figure?.style?.height);

  const fallbackHeight = (() => {
    const attrH = Number.parseFloat(sourceFrame.getAttribute('height') ?? '');
    return Number.isFinite(attrH) && attrH >= 48 ? attrH : 480;
  })();

  const stage = document.createElement('div');
  stage.className = 'html-work-stage';

  const frame = document.createElement('iframe');
  frame.dataset.htmlWorkEnhanced = 'true';
  frame.setAttribute('sandbox', sourceFrame.getAttribute('sandbox') ?? 'allow-scripts');
  frame.setAttribute('referrerpolicy', sourceFrame.getAttribute('referrerpolicy') ?? 'no-referrer');
  const title = sourceFrame.getAttribute('title');
  if (title !== null) {
    frame.setAttribute('title', title);
  }
  const initialStyle = sourceFrame.getAttribute('style');
  if (initialStyle) {
    frame.setAttribute('style', initialStyle);
  } else {
    frame.style.display = 'block';
    frame.style.width = '100%';
    frame.style.border = '0';
  }
  rawSources.set(frame, rawSrcdoc);

  let naturalWidth = 0;
  let naturalHeight = 0;
  const heightGuard = createHtmlHeightGuard();

  const applyLayout = () => {
    const stageWidth =
      stage.clientWidth ||
      figure?.clientWidth ||
      (typeof frame.getBoundingClientRect === 'function' ? frame.getBoundingClientRect().width : 0);
    if (!naturalWidth || !naturalHeight || stageWidth <= 1) return;

    const fit = computeHtmlFit({ containerWidth: stageWidth, naturalWidth, naturalHeight });
    frame.style.width = `${fit.frameWidth}px`;
    frame.style.height = `${fit.frameHeight}px`;
    frame.style.transform = fit.needsScale ? `scale(${fit.scale})` : '';
    frame.removeAttribute('height');
    frame.removeAttribute('width');

    if (!lockedHeight) {
      const acceptedHeight = heightGuard.accept(fit.stageHeight, stageWidth);
      if (acceptedHeight !== null) {
        stage.style.height = `${acceptedHeight}px`;
      }
    } else {
      stage.style.height = `${fit.stageHeight}px`;
    }
  };

  const syncNaturalDataset = (w: number, h: number) => {
    if (w > 1) frame.dataset.naturalWidth = String(w);
    else delete frame.dataset.naturalWidth;
    frame.dataset.naturalHeight = String(h);
  };

  const staticSize = extractStaticSvgSize(rawSrcdoc);
  if (staticSize) {
    naturalWidth = staticSize.width;
    naturalHeight = staticSize.height;
    syncNaturalDataset(naturalWidth, naturalHeight);
  } else if (!lockedHeight) {
    stage.style.height = `${fallbackHeight}px`;
    frame.style.height = `${fallbackHeight}px`;
  }

  const instanceId = nextInstanceId();
  const enhancedSrcdoc = injectHtmlMeasureScript(rawSrcdoc, instanceId);
  frame.setAttribute('srcdoc', enhancedSrcdoc);

  stage.append(frame);
  sourceFrame.replaceWith(stage);

  if (staticSize) {
    applyLayout();
  }

  const onMessage = (event: MessageEvent) => {
    if (frame.contentWindow && event.source !== frame.contentWindow) return;
    const metrics = parseHtmlMetrics(event.data, instanceId);
    if (!metrics) return;
    naturalWidth = metrics.width;
    naturalHeight = metrics.height;
    syncNaturalDataset(naturalWidth, naturalHeight);
    applyLayout();
  };

  let observer: ResizeObserver | undefined;
  if (typeof window !== 'undefined') {
    window.addEventListener('message', onMessage);
  }
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(applyLayout);
    observer.observe(stage);
  }

  return {
    frame,
    cleanup: () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', onMessage);
      }
      observer?.disconnect();
    },
  };
}
