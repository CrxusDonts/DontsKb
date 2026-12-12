// Fixed offline worker. Runs only in the private E2B template, never in the business host.
process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = '/opt/dontskb-render';
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 30 * 1024 * 1024;
const MAX_PNG_BYTES = 10 * 1024 * 1024;
const MAX_PAGE_NAME_LENGTH = 500;
const DIAGRAM_VIEWPORT = { width: 1600, height: 1200 };
const DIAGRAM_DEVICE_SCALE_FACTOR = 2;
const DIAGRAM_MIN_WIDTH = 480;
const DIAGRAM_MAX_WIDTH = 2000;
const DIAGRAM_PAGE_HTML =
  "<!doctype html><html><head><style>body { margin: 0; background: #ffffff; font-family: Arial, 'Noto Sans CJK SC', sans-serif; } #output { display: inline-block; padding: 16px; background: #ffffff; }</style></head><body><div id='output'></div></body></html>";
const HTML_VIEWPORT = { width: 1280, height: 800 };
const HTML_MAX_HEIGHT = 3200;
const HTML_LOAD_TIMEOUT_MS = 2000;
const HTML_FONTS_TIMEOUT_MS = 2000;
const HTML_MEASURE_TIMEOUT_MS = 5000;
const HTML_SETTLE_MS = 300;
const HTML_MAX_ERRORS = 10;
const HTML_MAX_ERROR_CHARS = 240;
const HTML_MAX_RAW_ERROR_CHARS = 4096;

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function withTimeout(promise, ms, { rejectOnTimeout = false, fallbackValue = undefined } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (rejectOnTimeout) {
        const err = new Error('timeout');
        err.name = 'TimeoutError';
        reject(err);
      } else {
        resolve(fallbackValue);
      }
    }, ms);
    Promise.resolve(promise).then(
      value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (rejectOnTimeout) {
          reject(error);
        } else {
          resolve(fallbackValue);
        }
      },
    );
  });
}

function isAllowedHtmlUrl(url) {
  if (typeof url !== 'string' || url.length === 0) return false;
  return /^(?:about:(?:blank|srcdoc)(?:[?#].*)?$|data:)/i.test(url.trim());
}

function sanitizeDiagnostic(raw) {
  try {
    const text = (typeof raw === 'string' ? raw : String(raw ?? '')).slice(0, HTML_MAX_RAW_ERROR_CHARS);
    const firstLine = text.split(/\r?\n/).find(line => line.trim().length > 0) || '';
    const redacted = firstLine
      .replace(/\bfile:\/\/[^\s)'"`]+/gi, '[redacted-path]')
      .replace(/\(\/[^)\s]+:\d+(?::\d+)?\)/g, '([redacted-path])')
      .replace(
        /(^|[\s(:,'"`])\/(?:opt|home|tmp|usr|var|etc|root|proc|sys|dev|ms-playwright)(?:\/[^\s):,'"`]*)?/gi,
        '$1[redacted-path]',
      )
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!redacted) return 'Unknown error';
    if (redacted.length > HTML_MAX_ERROR_CHARS) {
      return redacted.slice(0, HTML_MAX_ERROR_CHARS - 3) + '...';
    }
    return redacted;
  } catch {
    return 'Unknown error';
  }
}

function normalizeHtmlPageName(name) {
  if (typeof name !== 'string') return 'HTML';
  const cleaned = name.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  if (!cleaned) return 'HTML';
  return cleaned.slice(0, MAX_PAGE_NAME_LENGTH);
}

function clampHtmlHeight(measured) {
  const numeric = Number(measured);
  if (!Number.isFinite(numeric) || numeric <= 0) return HTML_VIEWPORT.height;
  return Math.max(1, Math.min(HTML_MAX_HEIGHT, Math.ceil(numeric)));
}

function computeNormalizedSvgSize(rawWidth, rawHeight) {
  const width = Number(rawWidth);
  const height = Number(rawHeight);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  let targetWidth = width;
  let targetHeight = height;
  if (targetWidth < DIAGRAM_MIN_WIDTH) {
    targetHeight = (height * DIAGRAM_MIN_WIDTH) / width;
    targetWidth = DIAGRAM_MIN_WIDTH;
  } else if (targetWidth > DIAGRAM_MAX_WIDTH) {
    targetHeight = (height * DIAGRAM_MAX_WIDTH) / width;
    targetWidth = DIAGRAM_MAX_WIDTH;
  }
  return {
    width: Math.max(DIAGRAM_MIN_WIDTH, Math.min(DIAGRAM_MAX_WIDTH, Math.ceil(targetWidth))),
    height: Math.max(1, Math.ceil(targetHeight)),
  };
}

function formatError(error, stage) {
  // Only fixed categories cross the boundary. Raw browser messages may contain user source.
  const message = String(error?.message || '');
  const reason =
    error?.name === 'TimeoutError'
      ? 'timeout'
      : message.includes('has been closed')
        ? 'browser_closed'
        : message.includes('not defined') || error?.code === 'MODULE_NOT_FOUND'
          ? 'dependency_missing'
          : message.includes('shape')
            ? 'unsupported_shape'
            : 'other';
  const unavailable = stage === 'browser_start' || stage === 'mermaid_load' || stage === 'drawio_load';
  return { error: unavailable ? 'RENDERER_UNAVAILABLE' : 'RENDER_CONTENT_FAILED', stage, reason };
}

async function renderDiagram(browser, input, setStage) {
  setStage('page_setup');
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
    viewport: { ...DIAGRAM_VIEWPORT },
    deviceScaleFactor: DIAGRAM_DEVICE_SCALE_FACTOR,
  });
  let external = false;
  await context.route('**/*', route => {
    external = true;
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.setContent(DIAGRAM_PAGE_HTML);
  const load = file => page.addScriptTag({ path: path.join(ROOT, 'vendor', file) });
  const pages = [];
  async function capture(name) {
    setStage('capture');
    const output = page.locator('#output');
    const box = await output.boundingBox();
    if (!box || box.width < 1 || box.height < 1) throw Error('bounds');
    const width = Math.round(box.width * DIAGRAM_DEVICE_SCALE_FACTOR);
    const height = Math.round(box.height * DIAGRAM_DEVICE_SCALE_FACTOR);
    if (width < 1 || height < 1 || width > 4096 || height > 4096 || width * height > 16000000) throw Error('bounds');
    const png = await output.screenshot({ type: 'png', timeout: 10000 });
    const buf = Buffer.isBuffer(png) ? png : Buffer.from(png);
    if (buf.length === 0 || buf.length > MAX_PNG_BYTES) throw Error('size');
    pages.push({ name, png: buf.toString('base64'), width, height });
  }
  if (input.kind === 'mermaid') {
    setStage('mermaid_load');
    await load('mermaid-11.17.2.min.js');
    setStage('mermaid_render');
    await page.evaluate(() =>
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        maxTextSize: 50000,
        maxEdges: 500,
        flowchart: { htmlLabels: false },
        secure: [
          'secure',
          'securityLevel',
          'startOnLoad',
          'maxTextSize',
          'maxEdges',
          'htmlLabels',
          'flowchart',
          'themeCSS',
        ],
      }),
    );
    const parsed = await page.evaluate(async source => {
      try {
        await mermaid.parse(source);
        return { ok: true };
      } catch (error) {
        const loc = error?.hash?.loc;
        return {
          ok: false,
          line: Number.isInteger(loc?.first_line) ? Math.max(1, Math.min(50000, loc.first_line)) : 1,
          column: Number.isInteger(loc?.first_column) ? Math.max(0, Math.min(50000, loc.first_column)) : 0,
        };
      }
    }, input.source);
    if (!parsed.ok) return { error: 'MERMAID_PARSE_FAILED', line: parsed.line, column: parsed.column };
    const rawSize = await page.evaluate(async source => {
      const result = await mermaid.render('dontskb_fixed_diagram', source);
      const output = document.querySelector('#output');
      output.innerHTML = result.svg;
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const svg =
        (typeof output.querySelector === 'function' ? output.querySelector('svg') : null) ||
        document.querySelector('#output svg');
      if (!svg) return null;
      const vb = svg.viewBox && svg.viewBox.baseVal;
      if (vb && vb.width > 0 && vb.height > 0) {
        return { width: vb.width, height: vb.height };
      }
      if (typeof svg.getBBox === 'function') {
        const bbox = svg.getBBox();
        if (bbox && bbox.width > 0 && bbox.height > 0) {
          return { width: bbox.width, height: bbox.height };
        }
      }
      return null;
    }, input.source);
    const normalizedSize = rawSize ? computeNormalizedSvgSize(rawSize.width, rawSize.height) : null;
    if (normalizedSize) {
      await page.evaluate(({ width, height }) => {
        const svg = document.querySelector('#output svg');
        if (!svg) return;
        svg.setAttribute('width', String(width));
        svg.setAttribute('height', String(height));
        if (svg.style) {
          svg.style.maxWidth = '';
          if (typeof svg.style.removeProperty === 'function') {
            svg.style.removeProperty('max-width');
          }
        }
      }, normalizedSize);
    }
    await capture('Mermaid');
  } else {
    setStage('drawio_load');
    await page.evaluate(() => {
      window.isLocalStorage = false;
      window.mxLoadStylesheets = false;
      window.mxLoadResources = false;
      window.getUrlParam = () => null;
    });
    await load('app.min.js');
    await load('stencils.min.js');
    await load('shapes.min.js');
    await page.evaluate(() => {
      mxObjectCodec.allowEval = false;
      mxGraphView.prototype.allowEval = false;
      mxStencilRegistry.allowEval = false;
    });
    if (!Array.isArray(input.pages) || input.pages.length > 10) throw Error('pages');
    for (const source of input.pages) {
      setStage('drawio_render');
      await page.evaluate(xml => {
        const doc = mxUtils.parseXml(xml);
        if (doc.getElementsByTagName('parsererror').length) throw Error('xml');
        for (const cell of doc.getElementsByTagName('mxCell')) {
          for (const entry of (cell.getAttribute('style') || '').split(';')) {
            if (entry.startsWith('shape=')) {
              const name = entry.slice(6);
              if (name && !mxCellRenderer.defaultShapes[name] && !mxStencilRegistry.getStencil(name))
                throw Error('shape');
            }
          }
        }
        const host = document.createElement('div');
        document.body.appendChild(host);
        const graph = new Graph(host);
        graph.setEnabled(false);
        new mxCodec(doc).decode(doc.documentElement, graph.getModel());
        graph.view.validate();
        const svg = graph.getSvg('#ffffff', 1, 8);
        document.querySelector('#output').replaceChildren(svg);
        graph.destroy();
        host.remove();
      }, source.xml);
      await page.evaluate(() => document.fonts.ready);
      await capture(source.name);
    }
  }
  if (external) return { error: 'DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN' };
  const result = { pages };
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_OUTPUT_BYTES) throw Error('output');
  return result;
}

async function renderHtml(browser, input, setStage, options = {}) {
  if (typeof input.source !== 'string' || input.source.trim().length === 0) throw Error('source');
  const settleMs =
    Number.isInteger(options.htmlSettleMs) && options.htmlSettleMs >= 0 ? options.htmlSettleMs : HTML_SETTLE_MS;
  const fontsTimeoutMs =
    Number.isInteger(options.htmlFontsTimeoutMs) && options.htmlFontsTimeoutMs >= 0
      ? options.htmlFontsTimeoutMs
      : HTML_FONTS_TIMEOUT_MS;
  const loadTimeoutMs =
    Number.isInteger(options.htmlLoadTimeoutMs) && options.htmlLoadTimeoutMs >= 0
      ? options.htmlLoadTimeoutMs
      : HTML_LOAD_TIMEOUT_MS;
  const measureTimeoutMs =
    Number.isInteger(options.htmlMeasureTimeoutMs) && options.htmlMeasureTimeoutMs >= 0
      ? options.htmlMeasureTimeoutMs
      : HTML_MEASURE_TIMEOUT_MS;

  setStage('page_setup');
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: false,
    viewport: { ...HTML_VIEWPORT },
    deviceScaleFactor: 1,
  });
  let externalBlocked = false;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (isAllowedHtmlUrl(url)) return route.continue();
    externalBlocked = true;
    return route.abort('blockedbyclient');
  });
  if (typeof context.routeWebSocket === 'function') {
    await context.routeWebSocket('**/*', ws => {
      externalBlocked = true;
      ws.close();
    });
  }
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  if (typeof context.on === 'function') {
    context.on('page', extra => {
      if (extra !== page && typeof extra.close === 'function') extra.close().catch(() => {});
    });
  }
  const errors = [];
  const recordError = (source, raw) => {
    try {
      if (errors.length >= HTML_MAX_ERRORS) return;
      errors.push({ source, message: sanitizeDiagnostic(raw) });
    } catch {}
  };
  if (typeof page.on === 'function') {
    page.on('dialog', dialog => {
      if (dialog && typeof dialog.dismiss === 'function') dialog.dismiss().catch(() => {});
    });
    page.on('pageerror', err => {
      const summary =
        err && err.name && err.message ? `${err.name}: ${err.message}` : err && err.message ? err.message : err;
      recordError('pageerror', summary);
    });
    page.on('console', msg => {
      try {
        if (msg && typeof msg.type === 'function' && msg.type() === 'error') {
          recordError('console.error', typeof msg.text === 'function' ? msg.text() : '');
        }
      } catch {}
    });
  }

  setStage('html_render');
  await page.setContent(input.source, { waitUntil: 'domcontentloaded', timeout: 10000 });
  if (typeof page.waitForLoadState === 'function') {
    await page.waitForLoadState('load', { timeout: loadTimeoutMs }).catch(() => {});
  }
  await withTimeout(
    page.evaluate(() =>
      document.fonts
        ? document.fonts.ready.then(
            () => true,
            () => true,
          )
        : true,
    ),
    fontsTimeoutMs,
    { fallbackValue: false },
  );
  if (settleMs > 0) await delay(settleMs);

  setStage('capture');
  const measuredHeight = await withTimeout(
    page.evaluate(() => {
      const doc = document.documentElement;
      const body = document.body;
      return Math.max(
        doc ? doc.scrollHeight : 0,
        doc ? doc.offsetHeight : 0,
        body ? body.scrollHeight : 0,
        body ? body.offsetHeight : 0,
        800,
      );
    }),
    measureTimeoutMs,
    { rejectOnTimeout: true },
  );
  const targetHeight = clampHtmlHeight(measuredHeight);
  if (targetHeight > HTML_VIEWPORT.height) {
    await page.setViewportSize({ width: HTML_VIEWPORT.width, height: targetHeight });
    await withTimeout(
      page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true)))),
      100,
      { fallbackValue: false },
    );
  }
  const png = await page.screenshot({
    type: 'png',
    clip: { x: 0, y: 0, width: HTML_VIEWPORT.width, height: targetHeight },
    timeout: 10000,
  });
  const buf = Buffer.isBuffer(png) ? png : Buffer.from(png);
  if (buf.length === 0 || buf.length > MAX_PNG_BYTES) throw Error('size');
  const result = {
    pages: [
      {
        name: normalizeHtmlPageName(input.name),
        png: buf.toString('base64'),
        width: HTML_VIEWPORT.width,
        height: targetHeight,
      },
    ],
    externalBlocked,
    errors,
  };
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_OUTPUT_BYTES) throw Error('output');
  return result;
}

async function renderInput(input, options = {}) {
  let stage = 'input';
  const setStage = next => {
    stage = next;
  };
  try {
    if (!input || !['mermaid', 'drawio', 'html'].includes(input.kind)) throw Error('kind');
    if (input.kind === 'html' && (typeof input.source !== 'string' || input.source.trim().length === 0)) {
      throw Error('source');
    }
    setStage('browser_start');
    const chromium = options.chromium || require('playwright').chromium;
    const browser = await chromium.launch({ headless: true, chromiumSandbox: true, timeout: 15000 });
    try {
      if (input.kind === 'html') {
        return await renderHtml(browser, input, setStage, options);
      }
      return await renderDiagram(browser, input, setStage);
    } finally {
      await browser.close();
    }
  } catch (error) {
    return formatError(error, stage);
  }
}

async function main() {
  const bytes = fs.readFileSync(0);
  if (bytes.length > MAX_INPUT_BYTES) {
    return formatError(Error('input'), 'input');
  }
  let input;
  try {
    input = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    return formatError(error, 'input');
  }
  return renderInput(input);
}

if (require.main === module) {
  main().then(
    result => process.stdout.write(JSON.stringify(result)),
    error => process.stdout.write(JSON.stringify(formatError(error, 'input'))),
  );
}

module.exports = {
  DIAGRAM_VIEWPORT,
  DIAGRAM_DEVICE_SCALE_FACTOR,
  DIAGRAM_MIN_WIDTH,
  DIAGRAM_MAX_WIDTH,
  DIAGRAM_PAGE_HTML,
  HTML_VIEWPORT,
  HTML_MAX_HEIGHT,
  HTML_MAX_ERRORS,
  HTML_MAX_ERROR_CHARS,
  HTML_MAX_RAW_ERROR_CHARS,
  MAX_PNG_BYTES,
  withTimeout,
  isAllowedHtmlUrl,
  sanitizeDiagnostic,
  normalizeHtmlPageName,
  clampHtmlHeight,
  computeNormalizedSvgSize,
  formatError,
  renderInput,
};
