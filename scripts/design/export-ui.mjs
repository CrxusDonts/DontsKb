import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { screens } from './screens.mjs';

// Static design evidence only: real components with synthetic fixture data.
// Uses the repository's fixed Playwright version; no install or account access.
const require = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base-url', 'http://127.0.0.1:5225');
const refBase = option('--reference-url', 'http://127.0.0.1:5219');
const out = resolve(option('--output', '/private/tmp/dontskb-visual-audit/before'));
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const allCases = screens.map(({ name, id, path }) => [name, id, path]);
const selected = option('--only', '').split(',').filter(Boolean);
const cases = selected.length ? allCases.filter(([name]) => selected.includes(name)) : allCases;
if (!cases.length) throw new Error('No matching design surfaces.');
const measurements = [];
const fonts = new Map();
const captureCards = ['安静的写作工作区', '块级编辑与知识结构', '图表与资料整理', '一次阅读后的想法'].map(
  (title, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    kind: 'note',
    rawText: '把材料和自己的想法放在一起，整理成下一篇文章。',
    sourceUrl: null,
    sourceHostname: null,
    title,
    displayTitle: title,
    pinned: index === 0,
    archived: false,
    revision: 1,
    assets: [],
    tags: [],
    snapshot: null,
    enrichment: null,
    entryCount: 0,
    latestEntry: null,
    trashedAt: null,
    createdAt: '2026-10-11T00:00:00Z',
    updatedAt: '2026-10-11T00:00:00Z',
  }),
);
const toCaptureDetail = ({ latestEntry: _latestEntry, ...card }) => ({
  ...card,
  entries: [],
});
try {
  for (const [name, id, path] of cases) {
    for (const kind of ['reference', 'implementation']) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => console.error(`${name}/${kind}: ${error.message}`));
      if (kind === 'implementation') {
        await page.addInitScript(() => {
          if (window !== window.top) return;
          localStorage.setItem(
            'dontskb:auth:refresh:v1',
            JSON.stringify({ refreshToken: 'fixture-only', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
          );
        });
        await page.route('**/api/**', async route => {
          const path = new URL(route.request().url()).pathname;
          const json = path.endsWith('/auth/refresh')
            ? {
                tokenType: 'Bearer',
                accessToken: 'fixture-only',
                expiresIn: 900,
                refreshToken: 'fixture-only',
                refreshExpiresAt: '2099-01-01T00:00:00Z',
              }
            : path.endsWith('/auth/me')
              ? { userId: 'actor-1', workspaceId: 'workspace-1' }
              : path.endsWith('/assets/config')
                ? { directUpload: false, htmlExcludedOrigins: [] }
                : path.endsWith('/documents/tree')
                  ? { items: [] }
                  : path.endsWith('/navigation')
                    ? {
                        favorites: [],
                        recent: ['fixture-parent', 'spec', 'editor'].map((documentId, index) => ({
                          documentId,
                          title: ['开始使用 DontsKb', '页面树的交互与视觉设计规范', '编辑器体验'][index],
                          previewText: '从材料开始，保留来源，并把知识整理成可以继续使用的文章。',
                          updatedAt: '2026-10-11T00:00:00Z',
                          visitedAt: '2026-10-11T00:00:00Z',
                        })),
                      }
                    : path === '/api/v1/captures'
                      ? { code: 'success', desc: '成功', data: { items: captureCards, nextCursor: null } }
                      : path === '/api/v1/captures/tags'
                        ? { code: 'success', desc: '成功', data: { items: [] } }
                        : path === '/api/v1/captures/stats'
                          ? {
                              code: 'success',
                              desc: '成功',
                              data: { total: captureCards.length, pinned: 1, archived: 0, trashed: 0 },
                            }
                          : (() => {
                              const matched = captureCards.find(card => path === `/api/v1/captures/${card.id}`);
                              if (matched) return { code: 'success', desc: '成功', data: toCaptureDetail(matched) };
                              return path.endsWith('/documents') ? { items: [] } : [];
                            })();
          await route.fulfill({ json });
        });
      }
      await page.goto(kind === 'reference' ? `${refBase}/${id}.html` : `${base}${path}`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      if (kind === 'implementation' && ['editor', 'editor-previous', 'blocks'].includes(name)) {
        const graph = page.getByRole('img', { name: 'Mermaid 图表' });
        await graph.waitFor();
        await graph.evaluate(async element => {
          await element.decode();
        });
      }
      if (kind === 'implementation' && name === 'reader')
        await page.getByRole('button', { name: '助手', exact: true }).click();
      if (kind === 'implementation' && ['editor-main', 'editor'].includes(name))
        await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
      if (kind === 'implementation' && name === 'outline') {
        await page.getByText('普通链接的引用上下文', { exact: true }).waitFor();
        await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
        await page.getByRole('tab', { name: '引用', exact: true }).click();
      }
      if (kind === 'implementation' && name === 'captures')
        await page.getByRole('button', { name: `打开收集：${captureCards[0].displayTitle}`, exact: true }).waitFor();
      if (kind === 'implementation' && name === 'home')
        await page.getByRole('heading', { name: '最近访问', exact: true }).waitFor();
      if (kind === 'implementation' && name === 'history')
        await page.getByRole('button', { name: '打开版本审阅', exact: true }).click();
      if (kind === 'implementation' && name === 'models')
        await page.getByRole('button', { name: 'AI 与助手', exact: true }).click();
      if (kind === 'implementation' && ['blog-site', 'blog-posts'].includes(name)) {
        await page.getByRole('button', { name: '博客', exact: true }).click();
        if (name === 'blog-posts') await page.getByRole('tab', { name: '文章管理', exact: true }).click();
      }
      if (kind === 'implementation' && name === 'publish')
        await page.getByRole('button', { name: '发布到博客', exact: true }).click();
      if (kind === 'implementation' && name === 'capture-create')
        await page.getByRole('textbox', { name: '快速收集', exact: true }).click();
      if (kind === 'implementation' && ['capture-detail', 'capture-merge'].includes(name)) {
        await page.getByRole('button', { name: `打开收集：${captureCards[0].displayTitle}`, exact: true }).click();
        await page.getByRole('textbox', { name: '卡片标题', exact: true }).waitFor();
      }
      if (kind === 'implementation' && name === 'agent-review')
        await page.getByRole('button', { name: '查看修改', exact: true }).click();
      if (kind === 'implementation' && name === 'search') await page.getByRole('option').first().waitFor();
      if (kind === 'implementation') {
        for (const loading of await page.locator('.loading-placeholder:visible').all())
          await loading.waitFor({ state: 'hidden' });
      }
      if (kind === 'implementation' && name === 'reader') {
        await page.locator('.agent-thread').evaluate(element => {
          element.scrollTop = 0;
        });
      }
      if (name === 'blocks') {
        if (kind === 'implementation') {
          await page.getByRole('img', { name: 'Mermaid 图表' }).waitFor();
          await page.getByRole('button', { name: '查看嵌入式 Mermaid DSL 片段' }).click();
          await page.locator('[data-blockid="mermaid"]').scrollIntoViewIfNeeded();
        } else {
          await page
            .getByText('图表渲染', { exact: true })
            .first()
            .evaluate(element => {
              element.closest('.group').scrollIntoView({ block: 'center', behavior: 'instant' });
            });
        }
      }
      const extraCss = [];
      for (const href of await page.locator('link[rel="stylesheet"]').evaluateAll(els => els.map(el => el.href))) {
        try {
          extraCss.push(await (await page.request.get(href, { timeout: 6000 })).text());
        } catch {}
      }
      // Keep the reference's actual font glyphs in the HTML, including icon fonts.
      // Only font resources are fetched here; remote images remain in the asset report.
      for (let i = 0; i < extraCss.length; i++) {
        const urls = [...extraCss[i].matchAll(/url\(['"]?(https:\/\/fonts\.gstatic\.com\/[^)'"\s]+)['"]?\)/g)].map(
          match => match[1],
        );
        for (const url of new Set(urls)) {
          if (!fonts.has(url)) {
            try {
              const response = await page.request.get(url, { timeout: 6000 });
              if (response.ok())
                fonts.set(
                  url,
                  `data:${response.headers()['content-type'] || 'font/woff2'};base64,${(await response.body()).toString('base64')}`,
                );
            } catch {
              /* A missing font remains an explicit external reference. */
            }
          }
          if (fonts.has(url)) extraCss[i] = extraCss[i].replaceAll(url, fonts.get(url));
        }
      }
      const data = await page.evaluate(async extraCss => {
        const rules = [...document.styleSheets]
          .flatMap(sheet => {
            try {
              return [...sheet.cssRules].map(rule => rule.cssText);
            } catch {
              return [];
            }
          })
          .join('\n');
        const clone = document.documentElement.cloneNode(true);
        const originalElements = [...document.querySelectorAll('*')];
        [...clone.querySelectorAll('*')].forEach((element, index) => {
          const source = originalElements[index + 1];
          if (source?.scrollTop) element.setAttribute('data-snapshot-scroll-top', String(source.scrollTop));
          if (source?.scrollLeft) element.setAttribute('data-snapshot-scroll-left', String(source.scrollLeft));
        });
        clone.querySelectorAll('script, link, style, vite-error-overlay').forEach(el => el.remove());
        const frames = [...document.querySelectorAll('iframe')];
        for (const [i, el] of [...clone.querySelectorAll('iframe')].entries()) {
          const source = frames[i]?.src;
          if (source?.startsWith('blob:')) {
            try {
              el.setAttribute('srcdoc', await (await fetch(source)).text());
              el.removeAttribute('src');
            } catch {
              /* Preserve inaccessible embedded resources as a reported boundary. */
            }
          }
        }
        // Preserve live values without serializing framework state or credentials.
        const inputs = [...document.querySelectorAll('input,textarea')];
        [...clone.querySelectorAll('input,textarea')].forEach((el, i) => {
          if (el.type === 'password') {
            el.removeAttribute('value');
            return;
          }
          if (el.tagName === 'TEXTAREA') el.textContent = inputs[i].value;
          else el.setAttribute('value', inputs[i].value);
          if (inputs[i].checked) el.setAttribute('checked', '');
        });
        const images = [...document.images];
        for (const [i, el] of [...clone.querySelectorAll('img')].entries()) {
          const src = images[i]?.currentSrc;
          if (src?.startsWith('blob:') || src?.startsWith(location.origin)) {
            try {
              const blob = await (await fetch(src)).blob();
              el.src = await new Promise(resolve => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.readAsDataURL(blob);
              });
              el.removeAttribute('srcset');
            } catch {
              /* Explicitly listed in asset report below. */
            }
          }
        }
        const style = document.createElement('style');
        style.textContent = rules + '\n' + extraCss.join('\n');
        clone.querySelector('head').append(style);
        // Export is a static record, not a second editing surface.
        clone.querySelectorAll('[contenteditable]').forEach(el => el.setAttribute('contenteditable', 'false'));
        const probes = {
          page: document.body,
          navigation: document.querySelector('.page-tree,body>aside'),
          canvas: document.querySelector('.workspace-main,main'),
          title: document.querySelector('.document-title-input,h1'),
          toolbar: document.querySelector('.code-block-toolbar,header'),
          select: document.querySelector('.brand-select-trigger'),
          card: document.querySelector('.writing-canvas,.settings-card,.capture-card'),
        };
        return {
          html: '<!doctype html>\n' + clone.outerHTML,
          scroll: { x: scrollX, y: scrollY },
          unresolvedImages: [...clone.querySelectorAll('img')]
            .map(el => el.src)
            .filter(src => /^https?:|^blob:/.test(src)),
          unresolvedFonts: [...style.textContent.matchAll(/url\(['"]?(https?:[^)'"\s]+)['"]?\)/g)].map(
            match => match[1],
          ),
          styles: Object.fromEntries(
            Object.entries(probes)
              .filter(([, el]) => el)
              .map(([key, el]) => {
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return [
                  key,
                  Object.fromEntries(
                    [
                      'backgroundColor',
                      'color',
                      'borderColor',
                      'borderRadius',
                      'boxShadow',
                      'fontFamily',
                      'fontSize',
                      'fontWeight',
                      'lineHeight',
                      'padding',
                    ]
                      .map(p => [p, cs[p]])
                      .concat([
                        ['width', r.width],
                        ['height', r.height],
                      ]),
                  ),
                ];
              }),
          ),
        };
      }, extraCss);
      await writeFile(`${out}/${name}-${kind}.html`, data.html);
      await page.screenshot({ path: `${out}/${name}-${kind}.png`, animations: 'disabled' });
      await page.screenshot({ path: `${out}/${name}-${kind}-full.png`, animations: 'disabled', fullPage: true });
      // Actual node screenshots cover the long editor below the first viewport.
      if (kind === 'implementation' && ['editor', 'blocks'].includes(name)) {
        for (const blockId of [
          'structure-callout',
          'structure-columns',
          'structure-three-columns',
          'structure-details',
          'mermaid',
          'drawio',
          'html',
          'image',
          'attachment',
        ]) {
          const block = page.locator(`.document-editor-content [data-blockid="${blockId}"]`);
          if (await block.count()) {
            if (blockId === 'html') {
              await block.scrollIntoViewIfNeeded();
              await block.getByText('正在加载预览…', { exact: true }).waitFor({ state: 'hidden' });
            }
            await block.screenshot({ path: `${out}/${name}-node-${blockId}.png`, animations: 'disabled' });
          }
        }
        const table = page.locator('.document-editor-content table').first();
        if (await table.count())
          await table.screenshot({ path: `${out}/${name}-node-table.png`, animations: 'disabled' });
      }
      measurements.push({ name, kind, ...data, html: undefined });
      await writeFile(`${out}/measurements.json`, JSON.stringify(measurements, null, 2));
      await context.close();
      console.log(`${name}/${kind}: exported`);
    }
  }
  await writeFile(`${out}/measurements.json`, JSON.stringify(measurements, null, 2));
} finally {
  await browser.close();
}
