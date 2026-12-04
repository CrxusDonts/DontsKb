import {
  computeHtmlFit,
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

/**
 * Wrap a blog `<figure> > <iframe srcdoc>` in a responsive measurement stage so
 * fixed-width diagrams downscale proportionally to the reading column width and
 * automatically grow/shrink vertically unless the author locked `blockHeight`.
 */
export function enhanceHtmlWork(frame: HTMLIFrameElement): () => void {
  const parent = frame.parentElement;
  if (!parent || frame.dataset.htmlWorkEnhanced === 'true') return () => {};
  frame.dataset.htmlWorkEnhanced = 'true';

  const rawSrcdoc = frame.getAttribute('srcdoc') ?? (frame as { srcdoc?: string }).srcdoc ?? '';
  if (!rawSrcdoc) return () => {};
  rawSources.set(frame, rawSrcdoc);

  const figure = parent.tagName?.toLowerCase() === 'figure' ? parent : null;
  const lockedHeight = Boolean(figure?.style?.height);

  const stage = document.createElement('div');
  stage.className = 'html-work-stage';
  frame.before(stage);
  stage.append(frame);

  let naturalWidth = 0;
  let naturalHeight = 0;
  let lastStageWidth = 0;
  let lastStageHeight = 0;
  let growthCount = 0;

  const fallbackHeight = (() => {
    const attrH = Number.parseFloat(frame.getAttribute('height') ?? '');
    return Number.isFinite(attrH) && attrH >= 48 ? attrH : 480;
  })();

  const applyLayout = () => {
    const stageWidth =
      stage.clientWidth ||
      figure?.clientWidth ||
      (typeof frame.getBoundingClientRect === 'function' ? frame.getBoundingClientRect().width : 0);
    if (!naturalWidth || !naturalHeight || stageWidth <= 1) return;

    if (Math.abs(stageWidth - lastStageWidth) > 1) {
      lastStageWidth = stageWidth;
      growthCount = 0;
    }

    const fit = computeHtmlFit({ containerWidth: stageWidth, naturalWidth, naturalHeight });
    frame.style.width = `${fit.frameWidth}px`;
    frame.style.height = `${fit.frameHeight}px`;
    frame.style.transform = fit.needsScale ? `scale(${fit.scale})` : '';
    frame.removeAttribute('height');
    frame.removeAttribute('width');

    if (!lockedHeight) {
      if (lastStageHeight > 0 && fit.stageHeight > lastStageHeight && fit.stageHeight - lastStageHeight <= 64) {
        growthCount += 1;
        if (growthCount > 6) return;
      } else {
        growthCount = 0;
      }
      if (Math.abs(fit.stageHeight - lastStageHeight) > 1) {
        lastStageHeight = fit.stageHeight;
        stage.style.height = `${fit.stageHeight}px`;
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
    applyLayout();
  } else if (!lockedHeight) {
    stage.style.height = `${fallbackHeight}px`;
  }

  const instanceId = nextInstanceId();
  const enhancedSrcdoc = injectHtmlMeasureScript(rawSrcdoc, instanceId);
  frame.setAttribute('srcdoc', enhancedSrcdoc);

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

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', onMessage);
    }
    observer?.disconnect();
  };
}
