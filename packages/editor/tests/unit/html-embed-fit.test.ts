// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  HTML_FIT_MESSAGE_TYPE,
  buildHtmlMeasureScript,
  computeHtmlFit,
  createHtmlHeightGuard,
  escapeScriptValue,
  extractStaticSvgSize,
  injectHtmlMeasureScript,
  parseHtmlMetrics,
} from '../../src/browser/html-embed-fit';

describe('html-embed-fit', () => {
  it('computes uniform downscale when fixed canvas exceeds container width and native 1:1 when container fits', () => {
    // 952x552 (920px SVG + 16px*2 padding) inside ~700px blog article column
    const desktop = computeHtmlFit({ containerWidth: 700, naturalWidth: 952, naturalHeight: 552 });
    expect(desktop.needsScale).toBe(true);
    expect(desktop.scale).toBeCloseTo(700 / 952, 4);
    expect(desktop.frameWidth).toBe(952);
    expect(desktop.frameHeight).toBe(552);
    expect(desktop.stageHeight).toBe(Math.ceil((552 * 700) / 952));

    // Narrow mobile viewport (343px)
    const mobile = computeHtmlFit({ containerWidth: 343, naturalWidth: 952, naturalHeight: 552 });
    expect(mobile.needsScale).toBe(true);
    expect(mobile.scale).toBeCloseTo(343 / 952, 4);
    expect(mobile.stageHeight).toBe(Math.ceil((552 * 343) / 952));

    // Wide canvas or responsive layout <= container width renders natively at scale 1
    const wide = computeHtmlFit({ containerWidth: 1080, naturalWidth: 952, naturalHeight: 552 });
    expect(wide.needsScale).toBe(false);
    expect(wide.scale).toBe(1);
    expect(wide.frameWidth).toBe(1080);
    expect(wide.stageHeight).toBe(552);
  });

  it('validates and clamps metrics payloads strictly by instanceId and bounds', () => {
    expect(parseHtmlMetrics(null, 'id-1')).toBeNull();
    expect(parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'wrong', width: 952, height: 552 }, 'id-1')).toBeNull();
    expect(parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 0, height: 552 }, 'id-1')).toBeNull();
    expect(parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 952, height: 47 }, 'id-1')).toBeNull();
    expect(parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 952, height: 9999 }, 'id-1')).toBeNull();
    expect(
      parseHtmlMetrics(
        { type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 951.4, height: 551.2, scaledHeight: 405.3 },
        'id-1',
      ),
    ).toEqual({ width: 952, height: 552, scaledHeight: 406 });
  });

  it('injects the measure script idempotently before </head> without displacing CSP head meta', () => {
    const html =
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><style>body{padding:16px}</style></head><body><div>hi</div></body></html>';
    const injected = injectHtmlMeasureScript(html, 'fit</script>1');
    expect(injected).toContain('data-dontskb-fit="1"');
    expect(injected).not.toContain('fit</script>1');
    expect(injected.indexOf('Content-Security-Policy')).toBeLessThan(injected.indexOf('data-dontskb-fit="1"'));
    expect(injected.indexOf('data-dontskb-fit="1"')).toBeLessThan(injected.indexOf('</head>'));
    expect(injectHtmlMeasureScript(injected, 'fit-2')).toBe(injected);
    expect(buildHtmlMeasureScript('abc')).toContain(HTML_FIT_MESSAGE_TYPE);
  });

  it('extracts static SVG viewBox and svg min-width dimensions cleanly', () => {
    const srcdoc =
      '<style>body{padding:16px} svg{width:100%;min-width:920px;height:auto}</style><svg viewBox="0 0 920 520"></svg>';
    expect(extractStaticSvgSize(srcdoc)).toEqual({ width: 952, height: 552 });
    const htmlAndBodySrcdoc =
      '<style>html, body { padding: 16px } svg { width: 100%; min-width: 920px; height: auto }</style><svg viewBox="0 0 920 520"></svg>';
    expect(extractStaticSvgSize(htmlAndBodySrcdoc)).toEqual({ width: 984, height: 584 });
    expect(extractStaticSvgSize('<div>no svg</div>')).toBeNull();
  });

  it('guards against small-step height feedback oscillation while resetting on width change', () => {
    const guard = createHtmlHeightGuard();
    expect(guard.accept(300, 700)).toBe(300);
    // 1px deadband is ignored
    expect(guard.accept(301, 700)).toBeNull();
    // Up to 6 consecutive small growth steps <= 64px are accepted
    for (let step = 1; step <= 6; step += 1) {
      expect(guard.accept(300 + step * 20, 700)).toBe(300 + step * 20);
    }
    // 7th consecutive small growth step is blocked
    expect(guard.accept(440, 700)).toBeNull();
    // Large growth > 64px or container width change resets the guard
    expect(guard.accept(520, 700)).toBe(520);
    expect(guard.accept(540, 480)).toBe(540);
    guard.reset();
    expect(guard.accept(200)).toBe(200);
    expect(escapeScriptValue('a</script>b')).toBe('"a\\u003c/script\\u003eb"');
  });
});
