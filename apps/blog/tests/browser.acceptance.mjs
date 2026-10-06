import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import {
  mobilePostRowsAcceptance,
  motionDisclosureAcceptance,
  motionDrawerRaceAcceptance,
  pureMotionAcceptance,
} from './motion.acceptance.mjs';
import { article, motionArticle, publicMedia, publicMediaPng, richArticle, site, summary } from './public-fixture.mjs';
import { publishingWizardAcceptance } from './publishing-wizard.acceptance.mjs';
import {
  richPreviewAcceptance,
  richPreviewRaceAcceptance,
  richPreviewThemeRaceAcceptance,
  richPublicAcceptance,
} from './rich-content.acceptance.mjs';
import { pagingFocusAcceptance, searchDialogAcceptance } from './search-dialog.acceptance.mjs';

let mode = 'normal';
let searchQuery = null;
const searchRequests = [];
const api = createServer((request, response) => {
  response.setHeader('Content-Type', 'application/json');
  if (mode === 'unavailable') {
    response.writeHead(503).end('{}');
    return;
  }
  const url = new URL(request.url, 'http://fixture');
  const path = url.pathname.replace('/api/v1/public/blog/', '');
  if (Object.values(publicMedia).some(media => path === media.slice(1))) {
    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Content-Length', publicMediaPng.length);
    response.end(publicMediaPng);
    return;
  }
  if (path === 'search') {
    searchQuery = url.searchParams.get('q');
    searchRequests.push({
      q: searchQuery,
      page: url.searchParams.get('page'),
      authorization: request.headers.authorization,
      cookie: request.headers.cookie,
    });
  }
  if (path === 'site') response.end(JSON.stringify(site));
  else if (path === 'posts' || path === 'search')
    response.end(
      JSON.stringify({
        items:
          mode === 'empty'
            ? []
            : [
                summary,
                {
                  ...summary,
                  id: '22222222-2222-4222-8222-222222222222',
                  slug: 'another',
                  pinned: false,
                  title: '让个人知识库成为思考的花园',
                },
              ],
        page: 1,
        total: mode === 'empty' ? 0 : 2,
      }),
    );
  else if (path === 'tags') response.end(JSON.stringify([{ name: '写作', slug: 'writing', count: 2 }]));
  else if (path === 'posts/quiet-writing') response.end(JSON.stringify(article));
  else if (path === 'posts/rich-content') response.end(JSON.stringify(richArticle));
  else if (path === 'posts/motion-reading') response.end(JSON.stringify(motionArticle));
  else response.writeHead(404).end('{}');
});
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
const apiPort = api.address().port;
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const base = `http://127.0.0.1:${port}`;
const webSocket = createServer();
await new Promise(resolve => webSocket.listen(0, '127.0.0.1', resolve));
const webPort = webSocket.address().port;
await new Promise(resolve => webSocket.close(resolve));
const webBase = `http://127.0.0.1:${webPort}`;
const web = spawn(
  'corepack',
  ['pnpm', '--filter', '@dontskb/web', 'dev', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
  { cwd: new URL('../../../', import.meta.url), detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
let webLogs = '';
web.stdout.on('data', value => {
  webLogs += value;
});
web.stderr.on('data', value => {
  webLogs += value;
});
const server = spawn(process.execPath, ['dist/server/entry.mjs'], {
  cwd: new URL('../', import.meta.url),
  env: {
    PATH: process.env.PATH,
    HOST: '127.0.0.1',
    PORT: String(port),
    BLOG_API_ORIGIN: `http://127.0.0.1:${apiPort}`,
    BLOG_ORIGIN: base,
    APP_ORIGIN: webBase,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', value => {
  logs += value;
});
server.stderr.on('data', value => {
  logs += value;
});
let browser;
const output = new URL('../.data/acceptance/', import.meta.url);
await mkdir(output, { recursive: true });
try {
  let ready = false;
  for (let count = 0; count < 100; count++) {
    try {
      if ((await fetch(`${base}/health`)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(ready, logs);
  browser = await chromium.launch();
  const page = await browser.newPage();
  await mobilePostRowsAcceptance(browser, base);
  await searchDialogAcceptance(browser, base, output, {
    requests: searchRequests,
    setMode: value => {
      mode = value;
    },
  });
  await pagingFocusAcceptance(browser, base);
  await motionDrawerRaceAcceptance(browser, base);
  await motionDisclosureAcceptance(browser, base);
  await pureMotionAcceptance(browser, base, output);
  await richPublicAcceptance(browser, page, base, output);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const response = await page.goto(base);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    assert.equal(await page.locator('.home-section h2').first().textContent(), 'About');
    assert.ok((await page.locator('.post-row').count()) > 0);
    const searchLink = page.getByRole('link', { name: '搜索文章', exact: true });
    const target = await searchLink.boundingBox();
    assert.ok(target.width >= 44 && target.height >= 44, 'Search needs a clear, usable navigation target');
    const icon = await searchLink.locator('svg').boundingBox();
    assert.ok(icon.width >= 20 && icon.height >= 20, 'Search icon must not depend on a tiny font glyph');
    const themeTarget = await page.getByRole('button', { name: '切换主题' }).boundingBox();
    assert.ok(themeTarget.width >= 44 && themeTarget.height >= 44);
    assert.ok(await page.locator('.theme-moon').isVisible());
    assert.ok(!(await page.locator('.theme-sun').isVisible()));

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL(`home-${width}.png`, output).pathname, fullPage: true });
    await page.goto(`${base}/blog/quiet-writing`);
    assert.equal(await page.locator('.toc a').count(), 3);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL(`article-${width}.png`, output).pathname, fullPage: true });
  }
  await page.getByRole('button', { name: '切换主题' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.ok(await page.locator('.theme-sun').isVisible());
  assert.ok(!(await page.locator('.theme-moon').isVisible()));
  await page.screenshot({ path: new URL('article-dark.png', output).pathname, fullPage: true });
  const articleUrl = page.url();
  await page.getByRole('link', { name: '搜索文章', exact: true }).focus();
  await page.keyboard.press('Enter');
  const searchDialog = page.getByRole('dialog', { name: '搜索文章', exact: true });
  await searchDialog.getByLabel('寻找一段文字').fill('中文 思考');
  await searchDialog.getByText('找到 2 篇文章').waitFor();
  assert.equal(page.url(), articleUrl);
  assert.equal(searchQuery, '中文 思考');
  await page.screenshot({ path: new URL('search-dark.png', output).pathname, fullPage: true });
  await page.keyboard.press('Escape');
  await page.goto(`${base}/search?q=中文`);
  await page.getByText('找到 2 篇文章').waitFor();
  assert.equal(searchQuery, '中文');
  for (const path of ['/about', '/archive', '/tags', '/tags/writing', '/search?q=中文'])
    assert.equal((await page.goto(`${base}${path}`)).status(), 200);
  assert.equal((await page.goto(`${base}/blog/missing`)).status(), 404);
  assert.ok((await (await fetch(`${base}/rss.xml`)).text()).includes('isPermaLink="false"'));
  assert.ok((await (await fetch(`${base}/sitemap.xml`)).text()).includes(`${base}/blog/quiet-writing`));
  mode = 'empty';
  await page.goto(base);
  assert.equal(await page.locator('.post-row').count(), 0);
  assert.ok((await page.locator('.empty').textContent()).includes('还没有'));
  mode = 'unavailable';
  assert.equal((await page.goto(base)).status(), 503);
  assert.ok((await page.locator('body').textContent()).includes('暂时无法读取'));
  let webReady = false;
  for (let count = 0; count < 150; count++) {
    try {
      if ((await fetch(`${webBase}/tests/fixtures/blog-publish.html`)).ok) {
        webReady = true;
        break;
      }
    } catch {}
    await delay(100);
  }
  assert.ok(webReady, webLogs);
  mode = 'normal';
  await richPreviewAcceptance(page, webBase, base, output);
  await richPreviewRaceAcceptance(page, webBase);
  await richPreviewThemeRaceAcceptance(page, webBase);
  await publishingWizardAcceptance(page, webBase, base, output);
  await page.goto(`${webBase}/tests/fixtures/blog-settings.html?blog=${encodeURIComponent(base)}`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('heading', { name: '通用', exact: true }).waitFor();
  await page.screenshot({ path: new URL('settings-general.png', output).pathname, fullPage: true });
  await page.getByRole('button', { name: '博客', exact: true }).click();
  await page.getByLabel('站点名称', { exact: true }).waitFor();
  await page.waitForTimeout(300);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: new URL(`settings-blog-${width}.png`, output).pathname, fullPage: true });
    await page.getByRole('heading', { name: '外部链接', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: new URL(`settings-blog-links-${width}.png`, output).pathname, fullPage: true });
    await page.locator('main').evaluate(element => {
      element.scrollTop = 0;
    });
  }
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: new URL('settings-blog-dark.png', output).pathname, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByLabel('站点名称', { exact: true }).fill('更清晰的博客');
  await page.getByRole('button', { name: '重新读取', exact: true }).click();
  await page.getByRole('dialog', { name: '重新读取资料？' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), '继续编辑');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByLabel('站点名称', { exact: true }).inputValue(), '更清晰的博客');
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  await page.getByLabel('链接 2 名称', { exact: true }).fill('我的站点');
  await page.getByLabel('链接 2 网址', { exact: true }).fill('https://example.com');
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await page.getByRole('status').getByText('草稿已保存，博客尚未更新。').waitFor();
  let settingsAudit = await page.evaluate(() => window.settingsAudit);
  const saved = settingsAudit.find(value => value.method === 'PUT');
  assert.equal(saved.body.draft.about.content[0].attrs.blockId, 'preserved-about');
  assert.equal(saved.body.draft.links.length, 2);
  assert.ok(!settingsAudit.some(value => value.path.endsWith('/publications')));
  await page.getByRole('button', { name: '撤回', exact: true }).click();
  await page.getByRole('dialog', { name: '撤回文章？' }).getByRole('button', { name: '保留文章' }).click();
  assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(value => value.path.endsWith('/withdrawals')));
  const image = {
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0d8AAAAASUVORK5CYII=',
      'base64',
    ),
  };
  await page.locator('input[type=file]').setInputFiles(image);
  await page.getByRole('status').getByText('模拟上传失败').waitFor();
  await page.locator('input[type=file]').setInputFiles(image);
  await page.getByAltText('当前头像').waitFor();
  await page.waitForFunction(() => document.querySelector('img[alt="当前头像"]')?.naturalWidth > 0);
  await page.getByRole('button', { name: '预览站点资料', exact: true }).click();
  await page.frameLocator('iframe[title="博客发布预览"]').getByRole('heading', { name: '更清晰的博客' }).waitFor();
  const publish = page.getByRole('button', { name: '确认发布站点资料', exact: true });
  await publish.waitFor();
  assert.ok(!(await page.evaluate(() => window.settingsAudit)).some(value => value.path.endsWith('/publications')));
  await publish.click();
  await page.getByRole('status').getByText('站点资料已发布。').waitFor();
  settingsAudit = await page.evaluate(() => window.settingsAudit);
  assert.equal(settingsAudit.filter(value => value.path.endsWith('/publications')).length, 1);
  console.log(
    'Blog settings browser acceptance passed: shared settings layout, 390 / 768 / 1440px, draft preservation, confirmation focus and cancellation, same-file avatar retry, explicit site preview and publish.',
  );
  console.log(
    'Web publishing browser acceptance passed: Chinese input → durable draft → confirmed save → exact preview; offline/conflict block preparation; unknown result retries the same operation.',
  );
  console.log(
    'Blog browser acceptance passed: 320 / 390 / 768 / 1440px, light / dark, accessible navigation icons and keyboard search, reading routes, empty, 404, 503, RSS and sitemap.',
  );
  console.log(`Screenshots: ${output.pathname}`);
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  if (web.pid) process.kill(-web.pid, 'SIGTERM');
  await new Promise(resolve => api.close(resolve));
}
