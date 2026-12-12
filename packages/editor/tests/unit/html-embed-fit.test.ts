// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HTML_FIT_DEFAULT_BURST_WINDOW_MS,
  HTML_FIT_DEFAULT_MAX_RAPID_GROWTH_STEPS,
  HTML_FIT_HOST_RESIZE_MESSAGE_TYPE,
  HTML_FIT_MESSAGE_TYPE,
  buildHtmlMeasureBody,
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
    expect(
      parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'wrong', width: 952, height: 552 }, 'id-1'),
    ).toBeNull();
    expect(
      parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 0, height: 552 }, 'id-1'),
    ).toBeNull();
    expect(
      parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 952, height: 47 }, 'id-1'),
    ).toBeNull();
    expect(
      parseHtmlMetrics({ type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 952, height: 9999 }, 'id-1'),
    ).toBeNull();
    expect(
      parseHtmlMetrics(
        { type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 951.4, height: 551.2, scaledHeight: 405.3 },
        'id-1',
      ),
    ).toEqual({ width: 952, height: 552, scaledHeight: 406 });
    expect(
      parseHtmlMetrics(
        { type: HTML_FIT_MESSAGE_TYPE, instanceId: 'id-1', width: 500, height: 420, interactive: true },
        'id-1',
      ),
    ).toEqual({ width: 500, height: 420, interactive: true });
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

  it('guards against rapid unprompted height feedback oscillation while allowing interactive and spaced updates', () => {
    let now = 1000;
    const guard = createHtmlHeightGuard({ now: () => now });
    expect(guard.accept(300, 700)).toBe(300);
    // 1px deadband is ignored
    expect(guard.accept(301, 700)).toBeNull();

    // Rapid consecutive unprompted small growth steps (<= 64px within < 250ms) are accepted up to ceiling
    for (let step = 1; step <= HTML_FIT_DEFAULT_MAX_RAPID_GROWTH_STEPS; step += 1) {
      now += 16;
      expect(guard.accept(300 + step * 20, 700)).toBe(300 + step * 20);
    }
    const cappedHeight = 300 + HTML_FIT_DEFAULT_MAX_RAPID_GROWTH_STEPS * 20;

    // Subsequent rapid unprompted small-growth attempts remain blocked across frames
    for (let extra = 1; extra <= 20; extra += 1) {
      now += 16;
      expect(guard.accept(cappedHeight + 20, 700)).toBeNull();
    }

    // User-driven interactive update resets the streak immediately
    now += 16;
    expect(guard.accept(cappedHeight + 20, 700, { interactive: true })).toBe(cappedHeight + 20);

    // Spaced-out updates (>= burstWindowMs apart) never lock
    let h = cappedHeight + 20;
    for (let step = 1; step <= 20; step += 1) {
      now += HTML_FIT_DEFAULT_BURST_WINDOW_MS + 10;
      h += 20;
      expect(guard.accept(h, 700)).toBe(h);
    }

    // Large growth > 64px or container width change resets the guard
    now += 16;
    expect(guard.accept(h + 80, 700)).toBe(h + 80);
    now += 16;
    expect(guard.accept(h + 100, 480)).toBe(h + 100);
    guard.reset();
    expect(guard.accept(200)).toBe(200);
    expect(escapeScriptValue('a</script>b')).toBe('"a\\u003c/script\\u003eb"');
  });

  describe('runtime measurement script behavior', () => {
    const cleanups: Array<() => void> = [];

    afterEach(() => {
      while (cleanups.length > 0) {
        cleanups.pop()!();
      }
      document.documentElement.style.cssText = '';
      document.body.style.cssText = '';
      document.body.innerHTML = '';
      vi.restoreAllMocks();
    });

    function setupMeasureHarness() {
      // jsdom resolves unset border-width ("medium") to 16px even with border-style: none
      document.documentElement.style.cssText = 'margin:0;padding:0;border:0';
      document.body.style.cssText = 'margin:0;padding:0;border:0';

      const originalAdd = window.addEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
        originalAdd(type, listener, options);
        cleanups.push(() => window.removeEventListener(type, listener, options));
      });

      let currentTime = 1000;
      vi.spyOn(Date, 'now').mockImplementation(() => currentTime);
      const rafQueue: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
        rafQueue.push(cb);
        return rafQueue.length;
      });
      const posted: Array<Record<string, unknown>> = [];
      const post = (payload: Record<string, unknown>) => {
        posted.push(payload);
      };
      const flushRaf = () => {
        while (rafQueue.length > 0) {
          const cb = rafQueue.shift()!;
          cb(currentTime);
        }
      };
      const advance = (ms: number) => {
        currentTime += ms;
      };
      const mount = (instanceId = 'fit-test') => {
        const fn = new Function('post', buildHtmlMeasureBody(instanceId, 'post'));
        fn(post);
        flushRaf();
      };
      return { posted, flushRaf, advance, mount };
    }

    it('resets lastOverflowW on user interaction so switching to a narrower tab removes scaling', () => {
      const { posted, flushRaf, advance, mount } = setupMeasureHarness();
      let innerW = 700;
      let scrollW = 960;
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => innerW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 320 });
      Object.defineProperty(document.documentElement, 'scrollWidth', { configurable: true, get: () => scrollW });
      Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 260 });
      Object.defineProperty(document.body, 'scrollWidth', { configurable: true, get: () => scrollW });
      Object.defineProperty(document.body, 'clientWidth', { configurable: true, get: () => innerW });
      Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => 260 });

      const tabPanel = document.createElement('div');
      tabPanel.getBoundingClientRect = () => ({
        top: 0,
        bottom: 260,
        left: 0,
        right: innerW,
        width: innerW,
        height: 260,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      document.body.append(tabPanel);

      mount('ratchet-1');
      expect(posted.at(-1)).toMatchObject({ width: 960, height: 260 });

      // Host widens iframe to 960px and scales down; without interaction, latch holds steady (no oscillation)
      innerW = 960;
      scrollW = 960;
      advance(32);
      window.dispatchEvent(new Event('resize'));
      flushRaf();
      expect(posted).toHaveLength(1);

      // User clicks a narrower tab -> lastOverflowW resets and emits natural unscaled width (1)
      scrollW = 400;
      advance(100);
      tabPanel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      flushRaf();
      expect(posted.at(-1)).toMatchObject({ width: 1, height: 260, interactive: true });

      // Host resize notification also clears latch cleanly
      innerW = 700;
      scrollW = 920;
      advance(1200);
      window.dispatchEvent(new Event('resize'));
      flushRaf();
      expect(posted.at(-1)).toMatchObject({ width: 920 });

      scrollW = 680;
      innerW = 920;
      advance(100);
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window.parent,
          data: { type: HTML_FIT_HOST_RESIZE_MESSAGE_TYPE, instanceId: 'ratchet-1' },
        }),
      );
      flushRaf();
      expect(posted.at(-1)).toMatchObject({ width: 1 });
    });

    it('never freezes height during interactive slider/accordion growth beyond 8 emissions', () => {
      const { posted, flushRaf, advance, mount } = setupMeasureHarness();
      let contentH = 200;
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 320 });
      Object.defineProperty(document.documentElement, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => contentH });
      Object.defineProperty(document.body, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'clientWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => contentH });

      const box = document.createElement('div');
      box.getBoundingClientRect = () => ({
        top: 0,
        bottom: contentH,
        left: 0,
        right: 700,
        width: 700,
        height: contentH,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      document.body.append(box);

      mount('interactive-1');
      expect(posted.at(-1)).toMatchObject({ height: 200 });

      // 15 consecutive small 24px increments triggered by input events must all be emitted
      for (let step = 1; step <= 15; step += 1) {
        contentH = 200 + step * 24;
        advance(20);
        box.dispatchEvent(new Event('input', { bubbles: true }));
        flushRaf();
        expect(posted.at(-1)).toMatchObject({ height: contentH, interactive: true });
      }
      expect(posted).toHaveLength(16);
    });

    it('expands past initial 320px when a viewport-filling layout clips a scrollable descendant', () => {
      const { posted, mount } = setupMeasureHarness();
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 320 });
      Object.defineProperty(document.documentElement, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 320 });
      Object.defineProperty(document.body, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'clientWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => 320 });

      const shell = document.createElement('div');
      shell.style.height = '100vh';
      shell.getBoundingClientRect = () => ({
        top: 0,
        bottom: 320,
        left: 0,
        right: 700,
        width: 700,
        height: 320,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      Object.defineProperty(shell, 'scrollHeight', { configurable: true, get: () => 320 });

      const main = document.createElement('main');
      main.style.overflowY = 'auto';
      Object.defineProperty(main, 'clientHeight', { configurable: true, get: () => 272 });
      Object.defineProperty(main, 'scrollHeight', { configurable: true, get: () => 560 });
      shell.append(main);
      document.body.append(shell);

      mount('viewport-clip-1');
      // 320 + (560 - 272) = 608 instead of falsely locking at 320px
      expect(posted.at(-1)).toMatchObject({ height: 608 });
    });

    it('damps unprompted rapid height oscillation and recovers on user interaction', () => {
      const { posted, flushRaf, advance, mount } = setupMeasureHarness();
      let contentH = 300;
      Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => 320 });
      Object.defineProperty(document.documentElement, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => contentH });
      Object.defineProperty(document.body, 'scrollWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'clientWidth', { configurable: true, get: () => 700 });
      Object.defineProperty(document.body, 'scrollHeight', { configurable: true, get: () => contentH });

      const box = document.createElement('div');
      box.getBoundingClientRect = () => ({
        top: 0,
        bottom: contentH,
        left: 0,
        right: 700,
        width: 700,
        height: contentH,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      document.body.append(box);

      mount('loop-1');
      expect(posted).toHaveLength(1);

      // 16 rapid unprompted +20px feedback loop steps (like calc(100vh + 20px)) damp after 12 steps
      for (let step = 1; step <= 16; step += 1) {
        const appliedH = Number(posted.at(-1)?.height ?? 300);
        contentH = appliedH + 20;
        advance(16);
        window.dispatchEvent(new Event('resize'));
        flushRaf();
      }
      expect(posted).toHaveLength(1 + HTML_FIT_DEFAULT_MAX_RAPID_GROWTH_STEPS);

      // User click immediately unlocks height updates again
      contentH = Number(posted.at(-1)?.height ?? 300) + 20;
      advance(16);
      box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      flushRaf();
      expect(posted.at(-1)).toMatchObject({ height: contentH, interactive: true });
    });
  });
});
