import json
from pathlib import Path
import shutil
import subprocess
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]
RENDERER = ROOT / 'scripts/e2b-renderer/render.cjs'


def run_node_script(script: str) -> dict:
    completed = subprocess.run(
        ['node', '-e', script, str(RENDERER)],
        capture_output=True,
        text=True,
        check=False,
        timeout=15,
    )
    if completed.returncode != 0:
        raise AssertionError(f'node failed ({completed.returncode}): {completed.stderr or completed.stdout}')
    return json.loads(completed.stdout)


@unittest.skipUnless(shutil.which('node'), 'node is required to validate render.cjs')
class E2bRendererTest(unittest.TestCase):
    def test_render_script_passes_node_syntax_check(self):
        completed = subprocess.run(
            ['node', '--check', str(RENDERER)],
            capture_output=True,
            text=True,
            check=False,
            timeout=15,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_html_url_allowlist_and_diagnostic_sanitization(self):
        result = run_node_script(r"""
const mod = require(process.argv[1]);
const allowed = [
  'about:blank',
  'about:blank#section',
  'about:srcdoc',
  'data:image/png;base64,iVBORw0KGgo=',
  'DATA:text/css,body{}',
].map(u => [u, mod.isAllowedHtmlUrl(u)]);
const blocked = [
  'http://example.com/a.js',
  'https://cdn.example.com/lib.js',
  'ws://127.0.0.1:8080/ws',
  'wss://example.com/live',
  'file:///etc/passwd',
  'ftp://example.com/x',
  'about:blank/../../etc/passwd',
  '',
].map(u => [u, mod.isAllowedHtmlUrl(u)]);
const sanitizedStack = mod.sanitizeDiagnostic(
  'ReferenceError: foo is not defined at /opt/dontskb-render/render.cjs:10:2\n    at /home/user/secret.js:9:1'
);
const sanitizedFileUrl = mod.sanitizeDiagnostic(
  'Failed to load file:///tmp/dontskb-render-input.json (/var/private/app.js:42:5)'
);
const sanitizedLong = mod.sanitizeDiagnostic('A'.repeat(400));
const heights = [
  mod.clampHtmlHeight(500),
  mod.clampHtmlHeight(2400.2),
  mod.clampHtmlHeight(9999),
  mod.clampHtmlHeight(Number.NaN),
  mod.clampHtmlHeight(-10),
];
process.stdout.write(JSON.stringify({ allowed, blocked, sanitizedStack, sanitizedFileUrl, sanitizedLong, heights }));
""")
        for url, flag in result['allowed']:
            self.assertTrue(flag, f'expected allowed: {url}')
        for url, flag in result['blocked']:
            self.assertFalse(flag, f'expected blocked: {url}')

        self.assertNotIn('/opt/dontskb-render', result['sanitizedStack'])
        self.assertNotIn('/home/user', result['sanitizedStack'])
        self.assertNotIn('\n', result['sanitizedStack'])
        self.assertIn('[redacted-path]', result['sanitizedStack'])

        self.assertNotIn('file://', result['sanitizedFileUrl'])
        self.assertNotIn('/tmp/', result['sanitizedFileUrl'])
        self.assertNotIn('/var/private', result['sanitizedFileUrl'])

        self.assertEqual(len(result['sanitizedLong']), 240)
        self.assertTrue(result['sanitizedLong'].endswith('...'))
        self.assertEqual(result['heights'], [500, 2401, 3200, 800, 800])

    def test_html_render_enforces_offline_viewport_height_cap_and_bounded_diagnostics(self):
        result = run_node_script(r"""
const mod = require(process.argv[1]);
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeMockChromium({ scrollHeight = 4500, requests = [], wsOpened = false, pageErrors = [], consoleMsgs = [], pngBytes = fakePng }) {
  const state = {
    contextOpts: null,
    viewportUpdates: [],
    screenshotOpts: null,
    routeActions: [],
    wsClosed: false,
    browserClosed: false,
    setContentOpts: null,
  };
  return {
    state,
    chromium: {
      async launch() {
        return {
          async newContext(opts) {
            state.contextOpts = opts;
            let routeHandler = null;
            let wsHandler = null;
            return {
              async route(_pattern, handler) { routeHandler = handler; },
              async routeWebSocket(_pattern, handler) { wsHandler = handler; },
              on() {},
              async newPage() {
                const listeners = {};
                return {
                  setDefaultTimeout() {},
                  on(event, fn) { (listeners[event] ||= []).push(fn); },
                  async setContent(_html, opts) {
                    state.setContentOpts = opts;
                    for (const url of requests) {
                      let action = null;
                      await routeHandler({
                        request: () => ({ url: () => url }),
                        continue: () => { action = 'continue'; },
                        abort: reason => { action = `abort:${reason || ''}`; },
                      });
                      state.routeActions.push([url, action]);
                    }
                    if (wsOpened && wsHandler) {
                      wsHandler({ close: () => { state.wsClosed = true; } });
                    }
                    for (const err of pageErrors) {
                      for (const fn of (listeners.pageerror || [])) fn(err);
                    }
                    for (const msg of consoleMsgs) {
                      for (const fn of (listeners.console || [])) fn(msg);
                    }
                  },
                  async waitForLoadState() {},
                  async evaluate(fn) {
                    const src = String(fn);
                    if (src.includes('scrollHeight')) return scrollHeight;
                    return true;
                  },
                  async setViewportSize(size) { state.viewportUpdates.push(size); },
                  async screenshot(opts) { state.screenshotOpts = opts; return pngBytes; },
                };
              },
            };
          },
          async close() { state.browserClosed = true; },
        };
      },
    },
  };
}

(async () => {
  const manyErrors = Array.from({ length: 12 }, (_, i) => ({
    name: 'TypeError',
    message: `boom ${i} at /home/user/workspace/app.js:1:1\n    at /opt/dontskb-render/render.cjs:9:9`,
  }));
  const mock1 = makeMockChromium({
    scrollHeight: 4800,
    requests: [
      'about:blank',
      'data:image/png;base64,AA==',
      'https://cdn.example.com/chart.js',
      'http://evil.invalid/pixel.png',
      'ws://evil.invalid/socket',
    ],
    wsOpened: true,
    pageErrors: manyErrors.slice(0, 6),
    consoleMsgs: [
      { type: () => 'log', text: () => 'ignored info log' },
      { type: () => 'warn', text: () => 'ignored warning' },
      ...Array.from({ length: 7 }, (_, i) => ({
        type: () => 'error',
        text: () => `console fail ${i} file:///tmp/secret.html`,
      })),
    ],
  });
  const out1 = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>hi</body></html>', name: 'Sales Report' },
    { chromium: mock1.chromium, htmlSettleMs: 0, htmlFontsTimeoutMs: 50, htmlLoadTimeoutMs: 50 },
  );

  const mock2 = makeMockChromium({
    scrollHeight: 600,
    requests: ['about:blank', 'data:text/css,body{}'],
  });
  const out2 = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>clean</body></html>' },
    { chromium: mock2.chromium, htmlSettleMs: 0, htmlFontsTimeoutMs: 50, htmlLoadTimeoutMs: 50 },
  );

  const mockOversized = makeMockChromium({
    scrollHeight: 800,
    pngBytes: Buffer.alloc(10 * 1024 * 1024 + 1),
  });
  const outOversized = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>huge</body></html>' },
    { chromium: mockOversized.chromium, htmlSettleMs: 0, htmlFontsTimeoutMs: 50, htmlLoadTimeoutMs: 50 },
  );

  const outEmptySource = await mod.renderInput(
    { kind: 'html', source: '   ' },
    { chromium: mock2.chromium, htmlSettleMs: 0 },
  );

  process.stdout.write(JSON.stringify({
    out1,
    state1: mock1.state,
    out2,
    state2: mock2.state,
    outOversized,
    outEmptySource,
  }));
})();
""")
        out1 = result['out1']
        state1 = result['state1']
        self.assertEqual(state1['contextOpts'], {
            'offline': True,
            'serviceWorkers': 'block',
            'acceptDownloads': False,
            'viewport': {'width': 1280, 'height': 800},
            'deviceScaleFactor': 1,
        })
        self.assertTrue(state1['browserClosed'])
        self.assertTrue(state1['wsClosed'])
        self.assertEqual(state1['viewportUpdates'], [{'width': 1280, 'height': 3200}])
        self.assertEqual(state1['screenshotOpts']['clip'], {'x': 0, 'y': 0, 'width': 1280, 'height': 3200})
        self.assertNotIn('fullPage', state1['screenshotOpts'])
        self.assertEqual(state1['routeActions'], [
            ['about:blank', 'continue'],
            ['data:image/png;base64,AA==', 'continue'],
            ['https://cdn.example.com/chart.js', 'abort:blockedbyclient'],
            ['http://evil.invalid/pixel.png', 'abort:blockedbyclient'],
            ['ws://evil.invalid/socket', 'abort:blockedbyclient'],
        ])
        self.assertEqual(len(out1['pages']), 1)
        self.assertEqual(out1['pages'][0]['name'], 'Sales Report')
        self.assertTrue(out1['externalBlocked'])
        self.assertEqual(len(out1['errors']), 10)
        self.assertEqual([e['source'] for e in out1['errors']], ['pageerror'] * 6 + ['console.error'] * 4)
        for entry in out1['errors']:
            self.assertNotIn('/home/user', entry['message'])
            self.assertNotIn('/opt/dontskb-render', entry['message'])
            self.assertNotIn('file://', entry['message'])

        out2 = result['out2']
        state2 = result['state2']
        self.assertEqual(out2['pages'][0]['name'], 'HTML')
        self.assertFalse(out2['externalBlocked'])
        self.assertEqual(out2['errors'], [])
        self.assertEqual(state2['viewportUpdates'], [])
        self.assertEqual(state2['screenshotOpts']['clip'], {'x': 0, 'y': 0, 'width': 1280, 'height': 600})

        self.assertEqual(result['outOversized'], {
            'error': 'RENDER_CONTENT_FAILED',
            'stage': 'capture',
            'reason': 'other',
        })
        self.assertEqual(result['outEmptySource'], {
            'error': 'RENDER_CONTENT_FAILED',
            'stage': 'input',
            'reason': 'other',
        })

    def test_mermaid_and_drawio_paths_remain_strictly_compatible(self):
        result = run_node_script(r"""
const mod = require(process.argv[1]);
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeDiagramChromium({ triggerExternal = false }) {
  const state = { contextOpts: null, loadedScripts: [], browserClosed: false };
  return {
    state,
    chromium: {
      async launch() {
        return {
          async newContext(opts) {
            state.contextOpts = opts;
            let routeHandler = null;
            return {
              async route(_pattern, handler) { routeHandler = handler; },
              async newPage() {
                return {
                  setDefaultTimeout() {},
                  async setContent() {},
                  async addScriptTag({ path }) { state.loadedScripts.push(path); },
                  async evaluate(fn) {
                    const src = String(fn);
                    if (src.includes('mermaid.parse')) return { ok: true };
                    if (triggerExternal && routeHandler) {
                      await routeHandler({ abort: () => {} });
                    }
                    return undefined;
                  },
                  locator() {
                    return {
                      async boundingBox() { return { width: 400, height: 200 }; },
                      async screenshot() { return fakePng; },
                    };
                  },
                };
              },
            };
          },
          async close() { state.browserClosed = true; },
        };
      },
    },
  };
}

(async () => {
  const m1 = makeDiagramChromium({ triggerExternal: false });
  const mermaidOk = await mod.renderInput({ kind: 'mermaid', source: 'graph TD; A-->B' }, { chromium: m1.chromium });

  const m2 = makeDiagramChromium({ triggerExternal: true });
  const mermaidExt = await mod.renderInput({ kind: 'mermaid', source: 'graph TD; A-->B' }, { chromium: m2.chromium });

  const d1 = makeDiagramChromium({ triggerExternal: false });
  const drawioOk = await mod.renderInput(
    { kind: 'drawio', pages: [{ name: 'Arch', xml: '<mxGraphModel/>' }] },
    { chromium: d1.chromium },
  );

  const badKind = await mod.renderInput({ kind: 'svg', source: '<svg/>' }, { chromium: m1.chromium });

  process.stdout.write(JSON.stringify({
    mermaidOk,
    mermaidViewport: m1.state.contextOpts.viewport,
    mermaidExt,
    drawioOk,
    badKind,
  }));
})();
""")
        self.assertEqual(list(result['mermaidOk'].keys()), ['pages'])
        self.assertEqual(result['mermaidOk']['pages'][0]['name'], 'Mermaid')
        self.assertEqual(result['mermaidViewport'], {'width': 1600, 'height': 1200})
        self.assertEqual(result['mermaidExt'], {'error': 'DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN'})
        self.assertEqual(list(result['drawioOk'].keys()), ['pages'])
        self.assertEqual(result['drawioOk']['pages'][0]['name'], 'Arch')
        self.assertEqual(result['badKind'], {
            'error': 'RENDER_CONTENT_FAILED',
            'stage': 'input',
            'reason': 'other',
        })

    def test_html_render_clears_timers_and_bounds_height_measure_timeout(self):
        started = time.monotonic()
        result = run_node_script(r"""
const mod = require(process.argv[1]);
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeFastChromium() {
  return {
    async launch() {
      return {
        async newContext() {
          return {
            async route() {},
            async routeWebSocket() {},
            on() {},
            async newPage() {
              return {
                setDefaultTimeout() {},
                on() {},
                async setContent() {},
                async waitForLoadState() {},
                async evaluate(fn) {
                  if (String(fn).includes('scrollHeight')) return 1200;
                  return true;
                },
                async setViewportSize() {},
                async screenshot() { return fakePng; },
              };
            },
          };
        },
        async close() {},
      };
    },
  };
}

function makeHangingMeasureChromium() {
  const state = { browserClosed: false };
  return {
    state,
    chromium: {
      async launch() {
        return {
          async newContext() {
            return {
              async route() {},
              async routeWebSocket() {},
              on() {},
              async newPage() {
                return {
                  setDefaultTimeout() {},
                  on() {},
                  async setContent() {},
                  async waitForLoadState() {},
                  evaluate(fn) {
                    if (String(fn).includes('scrollHeight')) {
                      return new Promise(() => {});
                    }
                    return Promise.resolve(true);
                  },
                  async setViewportSize() {},
                  async screenshot() { return fakePng; },
                };
              },
            };
          },
          async close() { state.browserClosed = true; },
        };
      },
    },
  };
}

(async () => {
  const fastOut = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>ok</body></html>' },
    {
      chromium: makeFastChromium(),
      htmlSettleMs: 0,
      htmlFontsTimeoutMs: 5000,
      htmlMeasureTimeoutMs: 5000,
      htmlLoadTimeoutMs: 5000,
    },
  );
  const hanging = makeHangingMeasureChromium();
  const timeoutOut = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>hang</body></html>' },
    {
      chromium: hanging.chromium,
      htmlSettleMs: 0,
      htmlFontsTimeoutMs: 50,
      htmlMeasureTimeoutMs: 30,
      htmlLoadTimeoutMs: 50,
    },
  );
  const hugeSanitized = mod.sanitizeDiagnostic(
    'Err at /home/user/a.js ' + 'X'.repeat(500000) + '\n/opt/dontskb-render/render.cjs',
  );
  process.stdout.write(JSON.stringify({
    fastOk: fastOut.pages && fastOut.pages.length === 1,
    timeoutOut,
    hangingBrowserClosed: hanging.state.browserClosed,
    hugeLen: hugeSanitized.length,
    hugeHasPath: hugeSanitized.includes('/home/user') || hugeSanitized.includes('/opt/dontskb-render'),
  }));
})();
""")
        elapsed = time.monotonic() - started
        self.assertTrue(result['fastOk'])
        self.assertLess(elapsed, 2.0, f'Lingering timer delayed process exit: {elapsed:.2f}s')
        self.assertEqual(result['timeoutOut'], {
            'error': 'RENDER_CONTENT_FAILED',
            'stage': 'capture',
            'reason': 'timeout',
        })
        self.assertTrue(result['hangingBrowserClosed'])
        self.assertEqual(result['hugeLen'], 240)
        self.assertFalse(result['hugeHasPath'])
