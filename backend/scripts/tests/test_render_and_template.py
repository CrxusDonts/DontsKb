import ast
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
RENDERER = ROOT / 'scripts/e2b-renderer/render.cjs'
BUILDER_SCRIPT = ROOT / 'scripts/build_e2b_sandbox.py'
sys.path.insert(0, str(ROOT / 'scripts'))


def load_builder(template_cls):
    with patch.dict(sys.modules, {'e2b': types.SimpleNamespace(Template=template_cls)}):
        spec = importlib.util.spec_from_file_location('sandbox_builder_under_test', BUILDER_SCRIPT)
        builder = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(builder)
    return builder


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


class BuildE2bSandboxTemplateTest(unittest.TestCase):
    def test_dependency_specs_include_pinned_playwright(self):
        source = BUILDER_SCRIPT.read_text(encoding='utf-8')
        tree = ast.parse(source)
        specs_node = None
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id == 'DEPENDENCY_SPECS':
                        specs_node = node.value
                        break
        self.assertIsNotNone(specs_node, 'DEPENDENCY_SPECS assignment not found')
        specs = ast.literal_eval(specs_node)
        self.assertIn('playwright==1.62.0', specs)

        class DummyTemplate:
            pass

        builder = load_builder(DummyTemplate)
        self.assertIn('playwright==1.62.0', builder.DEPENDENCY_SPECS)
        self.assertIn('playwright==1.62.0', builder.DEPENDENCIES.split())

    def test_build_environment_sets_playwright_and_node_envs(self):
        calls = []

        class RecordingTemplate:
            def __init__(self, **kwargs):
                self.context = kwargs

            def __getattr__(self, name):
                def record(*args, **kwargs):
                    calls.append((name, args, kwargs))
                    return self

                return record

        builder = load_builder(RecordingTemplate)
        with tempfile.TemporaryDirectory() as directory:
            context = builder.prepare_context(Path(directory))
            builder.build_environment(context)

        pip_cmds = [args[0] for name, args, _ in calls if name == 'run_cmd' and '/opt/dontskb-python/bin/pip install' in args[0]]
        self.assertEqual(len(pip_cmds), 1)
        self.assertIn('playwright==1.62.0', pip_cmds[0])

        set_envs_calls = [args[0] for name, args, _ in calls if name == 'set_envs']
        self.assertEqual(len(set_envs_calls), 1, f'Expected exactly one set_envs call, got {set_envs_calls}')
        self.assertEqual(
            set_envs_calls[0],
            {
                'PLAYWRIGHT_BROWSERS_PATH': '/ms-playwright',
                'NODE_PATH': '/opt/dontskb-render/node_modules',
            },
        )


@unittest.skipUnless(shutil.which('node'), 'node is required to validate render.cjs')
class RenderScriptDiagramAndSizingTest(unittest.TestCase):
    def test_compute_normalized_svg_size_clamps_width_proportionally(self):
        result = run_node_script(r"""
const mod = require(process.argv[1]);
process.stdout.write(JSON.stringify({
  hasFn: typeof mod.computeNormalizedSvgSize === 'function',
  viewport: mod.DIAGRAM_VIEWPORT,
  scale: mod.DIAGRAM_DEVICE_SCALE_FACTOR,
  upscale: mod.computeNormalizedSvgSize(300, 70),
  keepMid: mod.computeNormalizedSvgSize(920, 240),
  downscale: mod.computeNormalizedSvgSize(2600, 800),
  exactMin: mod.computeNormalizedSvgSize(480, 120),
  exactMax: mod.computeNormalizedSvgSize(2000, 500),
  fractional: mod.computeNormalizedSvgSize(920.2, 240.1),
  zeroWidth: mod.computeNormalizedSvgSize(0, 100),
  negativeWidth: mod.computeNormalizedSvgSize(-10, 50),
  zeroHeight: mod.computeNormalizedSvgSize(100, 0),
  nanInput: mod.computeNormalizedSvgSize(Number.NaN, 100),
}));
""")
        self.assertTrue(result['hasFn'])
        self.assertEqual(result['viewport'], {'width': 1600, 'height': 1200})
        self.assertEqual(result['scale'], 2)
        self.assertEqual(result['upscale'], {'width': 480, 'height': 112})
        self.assertEqual(result['keepMid'], {'width': 920, 'height': 240})
        self.assertEqual(result['downscale'], {'width': 2000, 'height': 616})
        self.assertEqual(result['exactMin'], {'width': 480, 'height': 120})
        self.assertEqual(result['exactMax'], {'width': 2000, 'height': 500})
        self.assertEqual(result['fractional'], {'width': 921, 'height': 241})
        self.assertIsNone(result['zeroWidth'])
        self.assertIsNone(result['negativeWidth'])
        self.assertIsNone(result['zeroHeight'])
        self.assertIsNone(result['nanInput'])

    def test_mermaid_render_uses_retina_viewport_styles_and_normalizes_svg_from_viewbox(self):
        result = run_node_script(r"""
const vm = require('node:vm');
const mod = require(process.argv[1]);
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeBrowserDomMock({ viewBox, bbox }) {
  const state = {
    contextOpts: null,
    contentHtml: null,
    svgAttrs: { width: '100%' },
    svgStyle: { maxWidth: '300px' },
    removedStyleProps: [],
    browserClosed: false,
  };
  const svgEl = {
    viewBox: viewBox ? { baseVal: viewBox } : { baseVal: { width: 0, height: 0 } },
    getBBox() { return bbox || { width: 0, height: 0 }; },
    setAttribute(k, v) { state.svgAttrs[k] = v; },
    getAttribute(k) { return state.svgAttrs[k]; },
    style: {
      get maxWidth() { return state.svgStyle.maxWidth; },
      set maxWidth(v) { state.svgStyle.maxWidth = v; },
      removeProperty(prop) {
        state.removedStyleProps.push(prop);
        if (prop === 'max-width') state.svgStyle.maxWidth = '';
      },
    },
  };
  let rendered = false;
  const outputEl = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(val) { this._html = val; rendered = true; },
    querySelector(sel) { return rendered && sel === 'svg' ? svgEl : null; },
  };
  const sandboxGlobals = {
    document: {
      fonts: { ready: Promise.resolve() },
      querySelector(sel) {
        if (sel === '#output') return outputEl;
        if (sel === '#output svg') return rendered ? svgEl : null;
        return null;
      },
    },
    mermaid: {
      initialize() {},
      async parse() { return true; },
      async render(_id, _src) { return { svg: '<svg width="100%"></svg>' }; },
    },
  };

  return {
    state,
    chromium: {
      async launch() {
        return {
          async newContext(opts) {
            state.contextOpts = opts;
            return {
              async route() {},
              async newPage() {
                return {
                  setDefaultTimeout() {},
                  async setContent(html) { state.contentHtml = html; },
                  async addScriptTag() {},
                  async evaluate(fn, arg) {
                    const context = vm.createContext({ ...sandboxGlobals, __arg: arg });
                    return await vm.runInContext(`(${fn.toString()})(__arg)`, context);
                  },
                  locator() {
                    return {
                      async boundingBox() {
                        const w = Number(state.svgAttrs.width) || 300;
                        const h = Number(state.svgAttrs.height) || 70;
                        return { width: w + 32, height: h + 32 };
                      },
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
  const small = makeBrowserDomMock({ viewBox: { width: 300, height: 70 } });
  const smallOut = await mod.renderInput(
    { kind: 'mermaid', source: 'graph LR; A-->B' },
    { chromium: small.chromium },
  );

  const fallback = makeBrowserDomMock({ viewBox: null, bbox: { width: 2600, height: 800 } });
  const fallbackOut = await mod.renderInput(
    { kind: 'mermaid', source: 'graph LR; A-->B-->C' },
    { chromium: fallback.chromium },
  );

  process.stdout.write(JSON.stringify({
    smallOut,
    smallState: small.state,
    fallbackOut,
    fallbackState: fallback.state,
  }));
})();
""")
        small_state = result['smallState']
        self.assertEqual(small_state['contextOpts']['viewport'], {'width': 1600, 'height': 1200})
        self.assertEqual(small_state['contextOpts']['deviceScaleFactor'], 2)
        self.assertTrue(small_state['browserClosed'])

        html = small_state['contentHtml']
        self.assertIn('#output', html)
        self.assertIn('display: inline-block', html)
        self.assertIn('padding: 16px', html)
        self.assertIn('background: #ffffff', html)

        self.assertEqual(small_state['svgAttrs']['width'], '480')
        self.assertEqual(small_state['svgAttrs']['height'], '112')
        self.assertEqual(small_state['svgStyle']['maxWidth'], '')

        small_out = result['smallOut']
        self.assertEqual(list(small_out.keys()), ['pages'])
        self.assertEqual(small_out['pages'][0]['name'], 'Mermaid')
        self.assertEqual(small_out['pages'][0]['width'], (480 + 32) * 2)
        self.assertEqual(small_out['pages'][0]['height'], (112 + 32) * 2)
        self.assertTrue(small_out['pages'][0]['png'])

        fallback_state = result['fallbackState']
        self.assertEqual(fallback_state['svgAttrs']['width'], '2000')
        self.assertEqual(fallback_state['svgAttrs']['height'], '616')
        self.assertEqual(fallback_state['svgStyle']['maxWidth'], '')

        fallback_out = result['fallbackOut']
        self.assertEqual(fallback_out['pages'][0]['width'], (2000 + 32) * 2)
        self.assertEqual(fallback_out['pages'][0]['height'], (616 + 32) * 2)

    def test_drawio_and_html_pages_include_pixel_dimensions_and_enforce_scaled_bounds(self):
        result = run_node_script(r"""
const mod = require(process.argv[1]);
const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makeMockChromium({ box = { width: 600, height: 300 }, scrollHeight = 950 }) {
  const state = { contextOpts: null };
  return {
    state,
    chromium: {
      async launch() {
        return {
          async newContext(opts) {
            state.contextOpts = opts;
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
                  async addScriptTag() {},
                  async evaluate(fn) {
                    const src = String(fn);
                    if (src.includes('scrollHeight')) return scrollHeight;
                    return true;
                  },
                  async setViewportSize() {},
                  async screenshot() { return fakePng; },
                  locator() {
                    return {
                      async boundingBox() { return box; },
                      async screenshot() { return fakePng; },
                    };
                  },
                };
              },
            };
          },
          async close() {},
        };
      },
    },
  };
}

(async () => {
  const drawioMock = makeMockChromium({ box: { width: 600, height: 300 } });
  const drawioOut = await mod.renderInput(
    { kind: 'drawio', pages: [{ name: 'Architecture', xml: '<mxGraphModel/>' }] },
    { chromium: drawioMock.chromium },
  );

  const oversizedMock = makeMockChromium({ box: { width: 2100, height: 500 } });
  const oversizedOut = await mod.renderInput(
    { kind: 'drawio', pages: [{ name: 'Huge', xml: '<mxGraphModel/>' }] },
    { chromium: oversizedMock.chromium },
  );

  const htmlMock = makeMockChromium({ scrollHeight: 950 });
  const htmlOut = await mod.renderInput(
    { kind: 'html', source: '<!doctype html><html><body>ok</body></html>', name: 'Report' },
    { chromium: htmlMock.chromium, htmlSettleMs: 0, htmlFontsTimeoutMs: 50, htmlLoadTimeoutMs: 50 },
  );

  process.stdout.write(JSON.stringify({
    drawioOut,
    drawioScale: drawioMock.state.contextOpts.deviceScaleFactor,
    oversizedOut,
    htmlOut,
    htmlScale: htmlMock.state.contextOpts.deviceScaleFactor,
  }));
})();
""")
        self.assertEqual(result['drawioScale'], 2)
        self.assertEqual(result['drawioOut']['pages'][0]['name'], 'Architecture')
        self.assertEqual(result['drawioOut']['pages'][0]['width'], 1200)
        self.assertEqual(result['drawioOut']['pages'][0]['height'], 600)

        self.assertEqual(result['oversizedOut'], {
            'error': 'RENDER_CONTENT_FAILED',
            'stage': 'capture',
            'reason': 'other',
        })

        self.assertEqual(result['htmlScale'], 1)
        self.assertEqual(result['htmlOut']['pages'][0]['name'], 'Report')
        self.assertEqual(result['htmlOut']['pages'][0]['width'], 1280)
        self.assertEqual(result['htmlOut']['pages'][0]['height'], 950)
        self.assertFalse(result['htmlOut']['externalBlocked'])
        self.assertEqual(result['htmlOut']['errors'], [])


if __name__ == '__main__':
    unittest.main()
