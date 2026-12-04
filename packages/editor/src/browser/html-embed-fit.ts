export const HTML_FIT_MESSAGE_TYPE = 'dontskb-html-metrics';

export const HTML_FIT_MIN_WIDTH = 1;
export const HTML_FIT_MAX_WIDTH = 2400;
export const HTML_FIT_MIN_HEIGHT = 48;
export const HTML_FIT_MAX_HEIGHT = 4000;

export interface HtmlMetrics {
  width: number;
  height: number;
  scaledHeight?: number | undefined;
}

export interface HtmlFitResult {
  scale: number;
  frameWidth: number;
  frameHeight: number;
  stageHeight: number;
  needsScale: boolean;
}

export interface HtmlHeightGuard {
  /**
   * Evaluate a candidate stage height (optionally paired with current container width).
   * Returns the accepted height to apply, or `null` if the change is within the 1px
   * deadband or blocked by the small-step growth oscillation limit (>6 consecutive steps <=64px).
   */
  accept(nextHeight: number, containerWidth?: number): number | null;
  reset(): void;
}

/**
 * Pure state machine preventing small-increment height feedback oscillation
 * across embedded HTML hosts while resetting its counter on container resize.
 */
export function createHtmlHeightGuard(): HtmlHeightGuard {
  let lastWidth: number | null = null;
  let lastHeight: number | null = null;
  let growthCount = 0;

  return {
    accept(nextHeight: number, containerWidth?: number): number | null {
      if (containerWidth !== undefined) {
        if (lastWidth === null || Math.abs(containerWidth - lastWidth) > 1) {
          lastWidth = containerWidth;
          growthCount = 0;
        }
      }
      if (lastHeight !== null && Math.abs(nextHeight - lastHeight) <= 1) {
        return null;
      }
      if (lastHeight !== null && nextHeight > lastHeight && nextHeight - lastHeight <= 64) {
        growthCount += 1;
        if (growthCount > 6) return null;
      } else {
        growthCount = 0;
      }
      lastHeight = nextHeight;
      return nextHeight;
    },
    reset(): void {
      lastWidth = null;
      lastHeight = null;
      growthCount = 0;
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function escapeScriptValue(value: string): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** Validate and clamp a metrics payload received from an embedded HTML work. */
export function parseHtmlMetrics(data: unknown, expectedInstanceId: string): HtmlMetrics | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.type !== HTML_FIT_MESSAGE_TYPE || record.instanceId !== expectedInstanceId) return null;
  const { width, height, scaledHeight } = record;
  if (
    typeof width !== 'number' ||
    !Number.isFinite(width) ||
    width < HTML_FIT_MIN_WIDTH ||
    width > HTML_FIT_MAX_WIDTH
  ) {
    return null;
  }
  if (
    typeof height !== 'number' ||
    !Number.isFinite(height) ||
    height < HTML_FIT_MIN_HEIGHT ||
    height > HTML_FIT_MAX_HEIGHT
  ) {
    return null;
  }
  if (scaledHeight !== undefined) {
    if (
      typeof scaledHeight !== 'number' ||
      !Number.isFinite(scaledHeight) ||
      scaledHeight < HTML_FIT_MIN_HEIGHT ||
      scaledHeight > HTML_FIT_MAX_HEIGHT
    ) {
      return null;
    }
  }
  return {
    width: Math.ceil(width),
    height: Math.ceil(height),
    ...(scaledHeight !== undefined ? { scaledHeight: Math.ceil(scaledHeight) } : {}),
  };
}

/**
 * Compute uniform scale-to-fit transform parameters so wide fixed canvases fit
 * horizontally without clipping and preserve natural aspect ratio height.
 */
export function computeHtmlFit({
  containerWidth,
  naturalWidth,
  naturalHeight,
}: {
  containerWidth: number;
  naturalWidth: number;
  naturalHeight: number;
}): HtmlFitResult {
  const safeContainerW = Math.max(HTML_FIT_MIN_WIDTH, Number.isFinite(containerWidth) ? containerWidth : 1);
  const frameWidth = clamp(Math.ceil(naturalWidth), HTML_FIT_MIN_WIDTH, HTML_FIT_MAX_WIDTH);
  const frameHeight = clamp(Math.ceil(naturalHeight), HTML_FIT_MIN_HEIGHT, HTML_FIT_MAX_HEIGHT);
  const needsScale = frameWidth > safeContainerW + 1;
  const scale = needsScale ? safeContainerW / frameWidth : 1;
  const stageHeight = clamp(Math.ceil(frameHeight * scale), HTML_FIT_MIN_HEIGHT, HTML_FIT_MAX_HEIGHT);
  return {
    scale,
    frameWidth: needsScale ? frameWidth : safeContainerW,
    frameHeight,
    stageHeight,
    needsScale,
  };
}

/** Extract static dimensions from inline SVG viewBox/min-width as a pre-layout heuristic. */
export function extractStaticSvgSize(srcdoc: string): { width: number; height: number } | null {
  const svgMatch = /<svg\b[^>]*\bviewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["'][^>]*>/i.exec(srcdoc);
  if (!svgMatch) return null;
  const vbWidth = Number.parseFloat(svgMatch[1] ?? '');
  const vbHeight = Number.parseFloat(svgMatch[2] ?? '');
  if (!Number.isFinite(vbWidth) || !Number.isFinite(vbHeight) || vbWidth <= 0 || vbHeight <= 0) return null;

  const minWidthMatch = /\bsvg\b[^}]*\bmin-width:\s*([\d.]+)px/i.exec(srcdoc);
  const minW = minWidthMatch ? Number.parseFloat(minWidthMatch[1] ?? '') : 0;

  let padInset = 0;
  const htmlAndBodyPad = /\bhtml\s*,\s*body\b[^}]*\bpadding:\s*([\d.]+)px/i.exec(srcdoc);
  if (htmlAndBodyPad) {
    const pad = Number.parseFloat(htmlAndBodyPad[1] ?? '');
    if (Number.isFinite(pad) && pad > 0 && pad <= 64) {
      padInset = pad * 4;
    }
  } else {
    const bodyPad = /\bbody\b[^}]*\bpadding:\s*([\d.]+)px/i.exec(srcdoc);
    const htmlPad = /(?:^|[},;\s])html\s*\{[^}]*\bpadding:\s*([\d.]+)px/i.exec(srcdoc);
    const bodyPadVal = bodyPad ? Number.parseFloat(bodyPad[1] ?? '') : 0;
    const htmlPadVal = htmlPad ? Number.parseFloat(htmlPad[1] ?? '') : 0;
    if (Number.isFinite(bodyPadVal) && bodyPadVal > 0 && bodyPadVal <= 64) padInset += bodyPadVal * 2;
    if (Number.isFinite(htmlPadVal) && htmlPadVal > 0 && htmlPadVal <= 64) padInset += htmlPadVal * 2;
  }

  const baseW = Number.isFinite(minW) && minW > vbWidth ? minW : vbWidth;
  const width = clamp(Math.ceil(baseW + padInset), HTML_FIT_MIN_WIDTH, HTML_FIT_MAX_WIDTH);
  const height = clamp(Math.ceil(vbHeight * (baseW / vbWidth) + padInset), HTML_FIT_MIN_HEIGHT, HTML_FIT_MAX_HEIGHT);
  return { width, height };
}

/**
 * Build the inner body of the sandbox measurement snippet so callers such as
 * `buildHtmlRuntime` can embed it directly without nested IIFEs.
 */
export function buildHtmlMeasureBody(instanceId: string, postExpression = 'parent.postMessage.bind(parent)'): string {
  const id = escapeScriptValue(instanceId);
  return `
    const fitId = ${id};
    const postMetrics = ${postExpression};
    const ignored = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'TEMPLATE', 'NOSCRIPT']);
    const intrinsicWidthTags = new Set(['svg', 'table', 'canvas', 'pre']);
    let raf = 0;
    let lastW = 0;
    let lastH = 0;
    let lastOverflowW = 0;
    let emissionsForWidth = 0;
    let growthSteps = 0;

    const px = (value) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    };

    const ancestorChromeX = (element) => {
      let extra = 0;
      if (element.localName !== 'svg') {
        const selfCs = getComputedStyle(element);
        extra += px(selfCs.borderLeftWidth) + px(selfCs.borderRightWidth);
      }
      let current = element.parentElement;
      while (current) {
        const cs = getComputedStyle(current);
        extra += px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
        if (current === document.body && cs.maxWidth === 'none') {
          extra += px(cs.marginLeft) + px(cs.marginRight);
        }
        current = current.parentElement;
      }
      return extra;
    };

    const measureNow = () => {
      raf = 0;
      const de = document.documentElement;
      const body = document.body;
      if (!de || !body) return;

      const deCs = getComputedStyle(de);
      const bodyCs = getComputedStyle(body);
      const innerW = window.innerWidth || de.clientWidth || 0;
      const innerH = window.innerHeight || de.clientHeight || 0;
      const deChromeX = px(deCs.paddingLeft) + px(deCs.paddingRight) + px(deCs.borderLeftWidth) + px(deCs.borderRightWidth);
      const deChromeY = px(deCs.paddingTop) + px(deCs.paddingBottom) + px(deCs.borderTopWidth) + px(deCs.borderBottomWidth);
      const bodyPadBorderY = px(bodyCs.paddingTop) + px(bodyCs.paddingBottom) + px(bodyCs.borderTopWidth) + px(bodyCs.borderBottomWidth);

      let overflowW = 0;
      if (innerW > 0 && (de.scrollWidth || 0) > innerW + 1) {
        overflowW = Math.max(overflowW, Math.ceil(de.scrollWidth));
      }
      if (innerW > 0 && (body.scrollWidth || 0) > (body.clientWidth || 0) + 1) {
        const bodyMarginX = bodyCs.maxWidth === 'none' ? px(bodyCs.marginLeft) + px(bodyCs.marginRight) : 0;
        overflowW = Math.max(
          overflowW,
          Math.ceil((body.scrollWidth || 0) + deChromeX + px(bodyCs.borderLeftWidth) + px(bodyCs.borderRightWidth) + bodyMarginX),
        );
      }

      let minRequiredW = 0;
      const nodes = body.querySelectorAll('*');
      const limit = Math.min(nodes.length, 600);
      for (let i = 0; i < limit; i += 1) {
        const el = nodes[i];
        if (!el || ignored.has(el.tagName)) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.textOverflow === 'ellipsis') continue;
        const clientW = el.clientWidth || (el.getBoundingClientRect ? el.getBoundingClientRect().width : 0);
        const hasPxMinWidth = Boolean(cs.minWidth && cs.minWidth.endsWith('px'));
        const hasScrollOverflow = (el.scrollWidth || 0) > clientW + 1;
        if (!hasPxMinWidth && !hasScrollOverflow) continue;
        const chromeX = ancestorChromeX(el);
        if (hasPxMinWidth) {
          const mw = px(cs.minWidth);
          if (mw > 0 && (intrinsicWidthTags.has(el.localName) || mw > clientW + 1)) {
            minRequiredW = Math.max(minRequiredW, Math.ceil(mw + chromeX));
          }
        }
        if (hasScrollOverflow) {
          overflowW = Math.max(overflowW, Math.ceil((el.scrollWidth || 0) + chromeX));
        }
      }

      if (overflowW > 0) {
        lastOverflowW = Math.max(lastOverflowW, overflowW);
      }
      const requiredW = Math.max(overflowW, minRequiredW, lastOverflowW);
      const width = requiredW > 0 ? requiredW : ${HTML_FIT_MIN_WIDTH};

      let minTop = Infinity;
      let maxBottom = -Infinity;
      let firstMarginTop = 0;
      let lastMarginBottom = 0;
      let hasChildBox = false;
      let hasCanvas = false;
      for (const child of body.children) {
        if (ignored.has(child.tagName)) continue;
        const cs = getComputedStyle(child);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
        if (child.localName === 'canvas' || child.querySelector('canvas')) hasCanvas = true;
        const rect = child.getBoundingClientRect();
        const childH = Math.max(rect.height, child.scrollHeight || 0);
        if (childH <= 0 && rect.width <= 0) continue;
        const mTop = px(cs.marginTop);
        const mBottom = px(cs.marginBottom);
        const boxTop = rect.top - mTop;
        const boxBottom = rect.top + childH + mBottom;
        if (!hasChildBox || boxTop < minTop) {
          minTop = boxTop;
          firstMarginTop = mTop;
        }
        if (!hasChildBox || boxBottom > maxBottom) {
          maxBottom = boxBottom;
          lastMarginBottom = mBottom;
        }
        hasChildBox = true;
      }

      const spanH = maxBottom > minTop ? maxBottom - minTop : 0;
      const bodyScrollH = body.scrollHeight || 0;
      const deScrollH = de.scrollHeight || 0;
      const bodyCollapsesTop = bodyCs.display === 'block' && px(bodyCs.paddingTop) === 0 && px(bodyCs.borderTopWidth) === 0;
      const bodyCollapsesBottom = bodyCs.display === 'block' && px(bodyCs.paddingBottom) === 0 && px(bodyCs.borderBottomWidth) === 0;
      const extraBodyMarginTop = bodyCollapsesTop ? Math.max(0, px(bodyCs.marginTop) - firstMarginTop) : px(bodyCs.marginTop);
      const extraBodyMarginBottom = bodyCollapsesBottom ? Math.max(0, px(bodyCs.marginBottom) - lastMarginBottom) : px(bodyCs.marginBottom);
      const totalChromeY = deChromeY + bodyPadBorderY + extraBodyMarginTop + extraBodyMarginBottom;

      const fillsViewportWithoutOverflow =
        innerH > 0 && Math.abs(spanH - innerH) <= 2 && Math.max(bodyScrollH, deScrollH) <= innerH + 2;

      let height = fillsViewportWithoutOverflow
        ? spanH
        : spanH > 0
          ? spanH + totalChromeY
          : Math.max(bodyScrollH + deChromeY, deScrollH);
      if (Math.max(bodyScrollH, deScrollH) > innerH + 2) {
        height = Math.max(height, deScrollH, bodyScrollH + deChromeY);
      }
      if (hasCanvas && height < 240) height = 360;

      const finalW = Math.max(${HTML_FIT_MIN_WIDTH}, Math.min(${HTML_FIT_MAX_WIDTH}, Math.ceil(width)));
      const finalH = Math.max(${HTML_FIT_MIN_HEIGHT}, Math.min(${HTML_FIT_MAX_HEIGHT}, Math.ceil(height)));
      if (Math.abs(finalW - lastW) <= 1 && Math.abs(finalH - lastH) <= 1) return;
      if (finalW !== lastW) {
        emissionsForWidth = 0;
        growthSteps = 0;
      } else {
        emissionsForWidth += 1;
        if (emissionsForWidth > 8) return;
        if (lastH > 0 && finalH > lastH && finalH - lastH <= 64) {
          growthSteps += 1;
          if (growthSteps > 6) return;
        } else {
          growthSteps = 0;
        }
      }
      lastW = finalW;
      lastH = finalH;
      postMetrics({ type: '${HTML_FIT_MESSAGE_TYPE}', instanceId: fitId, width: finalW, height: finalH }, '*');
    };

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(measureNow);
    };

    if (document.readyState === 'loading') {
      addEventListener('DOMContentLoaded', schedule, { once: true });
    } else {
      schedule();
    }
    addEventListener('load', schedule, { once: true });
    addEventListener('resize', schedule);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        emissionsForWidth = 0;
        growthSteps = 0;
        schedule();
      }, () => {});
    }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(schedule);
      const observeBody = () => {
        if (document.body) ro.observe(document.body);
      };
      if (document.body) observeBody();
      else addEventListener('DOMContentLoaded', observeBody, { once: true });
    }
    if (typeof MutationObserver !== 'undefined') {
      const mo = new MutationObserver(() => {
        emissionsForWidth = 0;
        growthSteps = 0;
        schedule();
      });
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
    }
  `;
}

/**
 * Self-contained sandbox measurement snippet that reports the document's natural
 * content width and height back to its immediate parent frame via postMessage.
 */
export function buildHtmlMeasureScript(instanceId: string): string {
  return `(() => {${buildHtmlMeasureBody(instanceId)}})();`;
}

/** Inject the sandbox fit-measurement script into pre-sanitized srcdoc without displacing head CSP metas. */
export function injectHtmlMeasureScript(srcdoc: string, instanceId: string): string {
  if (/data-dontskb-fit=/i.test(srcdoc)) return srcdoc;
  const scriptTag = `<script data-dontskb-fit="1">${buildHtmlMeasureScript(instanceId)}</script>`;
  const headClose = /<\/head>/i.exec(srcdoc);
  if (headClose && headClose.index !== undefined) {
    return `${srcdoc.slice(0, headClose.index)}${scriptTag}${srcdoc.slice(headClose.index)}`;
  }
  const bodyClose = /<\/body>/i.exec(srcdoc);
  if (bodyClose && bodyClose.index !== undefined) {
    return `${srcdoc.slice(0, bodyClose.index)}${scriptTag}${srcdoc.slice(bodyClose.index)}`;
  }
  return `${srcdoc}${scriptTag}`;
}
