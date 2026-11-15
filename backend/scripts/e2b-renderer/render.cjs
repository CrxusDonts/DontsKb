// Fixed offline worker. Runs only in the private E2B template, never in the business host.
process.env.PLAYWRIGHT_BROWSERS_PATH = '/ms-playwright';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = '/opt/dontskb-render';
const MAX = 20 * 1024 * 1024;
let stage = 'input';
async function main() {
  const bytes = fs.readFileSync(0);
  if (bytes.length > MAX) throw Error('input');
  const input = JSON.parse(bytes.toString('utf8'));
  if (!['mermaid', 'drawio'].includes(input.kind)) throw Error('kind');
  stage = 'browser_start';
  const browser = await chromium.launch({ headless: true, chromiumSandbox: true, timeout: 15000 });
  try {
    stage = 'page_setup';
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false,
      viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
    let external = false;
    await context.route('**/*', route => { external = true; return route.abort(); });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.setContent("<!doctype html><html><head><style>body{margin:0;font-family:Arial,'Noto Sans CJK SC',sans-serif}#output{display:inline-block;padding:8px}</style></head><body><div id='output'></div></body></html>");
    const load = file => page.addScriptTag({ path: path.join(ROOT, 'vendor', file) });
    const pages = [];
    async function capture(name) {
      stage = 'capture';
      const output = page.locator('#output');
      const box = await output.boundingBox();
      if (!box || box.width < 1 || box.height < 1 || box.width > 4096 || box.height > 4096 || box.width * box.height > 16000000) throw Error('bounds');
      const png = await output.screenshot({ type: 'png', timeout: 10000 });
      if (png.length > 10 * 1024 * 1024) throw Error('size');
      pages.push({ name, png: png.toString('base64') });
    }
    if (input.kind === 'mermaid') {
      stage = 'mermaid_load';
      await load('mermaid-11.17.2.min.js');
      stage = 'mermaid_render';
      await page.evaluate(() => mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false,
        maxTextSize: 50000, maxEdges: 500, flowchart: { htmlLabels: false },
        secure: ['secure','securityLevel','startOnLoad','maxTextSize','maxEdges','htmlLabels','flowchart','themeCSS'] }));
      const parsed = await page.evaluate(async source => {
        try { await mermaid.parse(source); return { ok: true }; }
        catch(error) { const loc = error?.hash?.loc; return { ok: false,
          line: Number.isInteger(loc?.first_line) ? Math.max(1, Math.min(50000, loc.first_line)) : 1,
          column: Number.isInteger(loc?.first_column) ? Math.max(0, Math.min(50000, loc.first_column)) : 0 }; }
      }, input.source);
      if (!parsed.ok) return { error: 'MERMAID_PARSE_FAILED', line: parsed.line, column: parsed.column };
      await page.evaluate(async source => {
        const result = await mermaid.render('dontskb_fixed_diagram', source);
        document.querySelector('#output').innerHTML = result.svg; await document.fonts.ready;
      }, input.source);
      await capture('Mermaid');
    } else {
      stage = 'drawio_load';
      await page.evaluate(() => { window.isLocalStorage=false;window.mxLoadStylesheets=false;window.mxLoadResources=false;window.getUrlParam=()=>null; });
      await load('app.min.js'); await load('stencils.min.js'); await load('shapes.min.js');
      await page.evaluate(() => { mxObjectCodec.allowEval=false;mxGraphView.prototype.allowEval=false;mxStencilRegistry.allowEval=false; });
      if (!Array.isArray(input.pages) || input.pages.length > 10) throw Error('pages');
      for (const source of input.pages) {
        stage = 'drawio_render';
        await page.evaluate(xml => {
          const doc=mxUtils.parseXml(xml);if(doc.getElementsByTagName('parsererror').length)throw Error('xml');
          for(const cell of doc.getElementsByTagName('mxCell')) {
            for(const entry of (cell.getAttribute('style')||'').split(';')) {
              if(entry.startsWith('shape=')) {const name=entry.slice(6);if(name&&!mxCellRenderer.defaultShapes[name]&&!mxStencilRegistry.getStencil(name))throw Error('shape');}
            }
          }
          const host=document.createElement('div');document.body.appendChild(host);
          const graph=new Graph(host);graph.setEnabled(false);new mxCodec(doc).decode(doc.documentElement,graph.getModel());graph.view.validate();
          const svg=graph.getSvg('#ffffff',1,8);document.querySelector('#output').replaceChildren(svg);graph.destroy();host.remove();
        }, source.xml);
        await page.evaluate(() => document.fonts.ready);
        await capture(source.name);
      }
    }
    if (external) return { error: 'DIAGRAM_EXTERNAL_RESOURCE_FORBIDDEN' };
    const result = { pages };
    if (Buffer.byteLength(JSON.stringify(result)) > 30 * 1024 * 1024) throw Error('output');
    return result;
  } finally { await browser.close(); }
}
main().then(result => process.stdout.write(JSON.stringify(result)), error => {
  // Only fixed categories cross the boundary. Raw browser messages may contain user source.
  const message = String(error?.message || '');
  const reason = error?.name === 'TimeoutError' ? 'timeout'
    : message.includes('has been closed') ? 'browser_closed'
    : message.includes('not defined') ? 'dependency_missing'
    : message.includes('shape') ? 'unsupported_shape' : 'other';
  const unavailable = stage === 'browser_start' || stage === 'mermaid_load' || stage === 'drawio_load';
  process.stdout.write(JSON.stringify({ error: unavailable ? 'RENDERER_UNAVAILABLE' : 'RENDER_CONTENT_FAILED', stage, reason }));
});
