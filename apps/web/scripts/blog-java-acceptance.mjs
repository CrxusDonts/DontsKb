import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect as baseExpect, chromium, webkit } from '@playwright/test';

// Called only by scripts/test_blog.py against its fresh account and dedicated middleware.
// No dotenv, trace, HAR, stored credentials, real model or production resources.
const expect = baseExpect.configure({ timeout: 20_000 });
const origin = process.env.DONTS_TEST_ORIGIN;
const backend = process.env.DONTS_TEST_BACKEND_ORIGIN;
const report = process.env.DONTS_TEST_REPORT;
assert.ok(report && process.env.DONTS_TEST_USERNAME && process.env.DONTS_TEST_PASSWORD);
for (const value of [origin, backend]) assert.equal(new URL(value).hostname, '127.0.0.1');
const evidence = join(dirname(report), 'screenshots');
await mkdir(evidence, { recursive: true });
const checks = [];
const browser = await chromium.launch();
const app = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const readers = await browser.newContext({ colorScheme: null, viewport: { width: 1440, height: 1000 } });
await readers.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
const page = await app.newPage();
const reader = await readers.newPage();
page.setDefaultTimeout(30_000);
reader.setDefaultTimeout(30_000);
let token;
const publicRequests = [];
const errors = [];
reader.on('pageerror', error => errors.push(error.message));
reader.on('request', request => {
  const path = new URL(request.url()).pathname;
  if (path.startsWith('/api/') || path.startsWith('/blog-assets/') || path.startsWith('/blog/')) {
    assert.ok(!request.headers().authorization, 'Public reader must never carry an application Bearer');
    assert.ok(!request.headers().cookie, 'Public reader must never carry cookies');
    publicRequests.push(path);
  }
});
async function call(method, path, body, auth = token, status = 200) {
  const response = await fetch(backend + path, {
    method,
    redirect: 'error',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, status, `${method} ${path}: HTTP ${response.status}`);
  const envelope = await response.json();
  if (status < 400) assert.equal(envelope.code, 'success');
  return envelope.data;
}
const paragraph = text => ({ type: 'paragraph', attrs: { blockId: randomUUID() }, content: [{ type: 'text', text }] });
const native = text => ({ schemaVersion: 4, editor: { type: 'doc', content: [paragraph(text)] } });
async function upload(bytes, fileName, contentType) {
  const ticket = await call(
    'POST',
    '/api/v1/assets/uploads',
    {
      operationId: randomUUID(),
      fileName,
      contentType,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
    token,
    201,
  );
  const headers = new Headers(ticket.headers);
  assert.equal(headers.has('authorization'), false);
  let response;
  try {
    response = await fetch(ticket.url, {
      method: 'PUT',
      headers,
      body: bytes,
      credentials: 'omit',
      redirect: 'error',
    });
  } catch {
    throw new Error('Fixture direct upload failed');
  }
  assert.ok(response.ok || response.status === 412, 'Fixture upload failed');
  return call('POST', `/api/v1/assets/uploads/${ticket.asset.id}/complete`, undefined, token, 201);
}
const workTitle = '正文交互图';
const workSelector = `figure > .html-work-stage > iframe[title="${workTitle}"]`;
async function inspectInlineWork(host) {
  const frame = host.locator(workSelector);
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  // 自适应作品测量后用实际高度替换作者给出的回退高度，定高作品保留外框。
  await expect
    .poll(() =>
      frame.evaluate(element => {
        const stage = element.parentElement.getBoundingClientRect();
        const content = element.getBoundingClientRect();
        return (
          content.width > 250 &&
          content.height > 100 &&
          Math.abs(stage.height - content.height) < 2 &&
          Math.abs(stage.width - content.width) < 2
        );
      }),
    )
    .toBe(true);
  const fixedFrame = host.locator('figure > .html-work-stage > iframe[title="定高对齐图"]');
  const layout = await fixedFrame.evaluate(element => {
    const parent = element.closest('figure');
    const figure = parent.getBoundingClientRect();
    const diagram = element.parentElement.getBoundingClientRect();
    const prose = parent.parentElement.getBoundingClientRect();
    return {
      height: figure.height,
      childHeight: diagram.height,
      width: figure.width / prose.width,
      rightOffset: Math.abs(figure.right - prose.right),
    };
  });
  assert.ok(Math.abs(layout.height - 400) < 0.5, 'Fixed work keeps its authored block height');
  assert.ok(layout.childHeight > 250 && layout.childHeight < layout.height);
  assert.ok(Math.abs(layout.width - 0.7) < 0.005 && layout.rightOffset < 1, 'Fixed work fits its aligned wrapper');
  const work = host.frameLocator(workSelector);
  const svg = work.locator('svg');
  await expect(svg).toBeVisible();
  assert.equal(await svg.getAttribute('viewBox'), '0 0 920 512');
  assert.equal(await svg.locator('rect').evaluate(rect => getComputedStyle(rect).fill), 'rgb(22, 61, 90)');
  await work.getByRole('button', { name: '切换图例' }).click();
  await expect(svg.locator('text')).toHaveText('已切换 & 已保存');
  const environment = await svg.evaluate(() => ({
    origin: self.origin,
    blockedImage: document.querySelector('#external').naturalWidth === 0,
    parentReadable: (() => {
      try {
        return !!parent.document;
      } catch {
        return false;
      }
    })(),
  }));
  assert.deepEqual(environment, { origin: 'null', blockedImage: true, parentReadable: false });
}
async function inspectViewerToolbar(dialog) {
  const bar = dialog.locator('.media-toolbar');
  const reset = bar.getByRole('button', { name: '适应窗口', exact: true });
  await expect(reset).toHaveText('100%');
  const header = await bar.boundingBox();
  assert.ok(header && header.height <= 52);
  let right = header.x;
  for (const name of ['缩小', '适应窗口', '放大', '关闭大图']) {
    const button = bar.getByRole('button', { name, exact: true });
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= right);
    assert.ok(box.y >= header.y && box.y + box.height <= header.y + header.height);
    right = box.x + box.width;
  }
  assert.ok(right <= header.x + header.width);
  return reset;
}
async function inspectWorkViewer(host, name) {
  const articleFrame = host.locator(workSelector);
  const themeToggle = host.getByRole('button', { name: '切换主题', exact: true });
  const systemScheme = await host.evaluate(() =>
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  const opposite = systemScheme === 'light' ? 'dark' : 'light';
  const readScheme = frame =>
    frame
      .contentFrame()
      .locator('body')
      .evaluate(body => ({
        css: getComputedStyle(body).getPropertyValue('--work-scheme').trim(),
        js: body.dataset.scheme,
        changes: Number(body.dataset.changes),
      }));
  const expectScheme = (frame, scheme, changes) =>
    expect.poll(() => readScheme(frame)).toEqual({ css: scheme, js: scheme, changes });
  await expectScheme(articleFrame, systemScheme, 0);
  const trigger = host.getByRole('button', { name: `放大图表：${workTitle}`, exact: true });
  await expect(trigger).toBeVisible({ timeout: 5000 });
  await expect(trigger).toHaveText('');
  await expect(trigger).toHaveAttribute('title', '放大图表');
  await expect(trigger.locator('svg[aria-hidden="true"]')).toBeVisible();
  await trigger.scrollIntoViewIfNeeded();
  const [figureBox, buttonBox] = await Promise.all([articleFrame.boundingBox(), trigger.boundingBox()]);
  assert.ok(figureBox && buttonBox && buttonBox.x > figureBox.x + figureBox.width / 2);
  assert.ok(buttonBox.y >= figureBox.y && buttonBox.y - figureBox.y < 16);
  assert.ok(buttonBox.width >= 44 && buttonBox.height >= 44);
  const articleScroll = await host.evaluate(() => scrollY);
  await trigger.click();
  const dialog = host.getByRole('dialog', { name: workTitle, exact: true });
  await expect(dialog).toBeVisible();
  const reset = await inspectViewerToolbar(dialog);
  const frame = dialog.locator('iframe');
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  const source = await articleFrame.getAttribute('srcdoc');
  // 仅正文需要向父级回报自适应尺寸，大图按原始内容渲染。
  const original = source.replace(/<script data-dontskb-fit="1">[\s\S]*?<\/script>/, '');
  assert.equal(await frame.getAttribute('srcdoc'), original);
  await expectScheme(frame, systemScheme, 0);
  const expectBoth = (scheme, changes) =>
    Promise.all([articleFrame, frame].map(work => expectScheme(work, scheme, changes)));
  // Exercise the automatic preference while both documents and their listeners are alive.
  await host.emulateMedia({ colorScheme: opposite });
  await expectBoth(opposite, 1);
  await host.emulateMedia({ colorScheme: null });
  await expectBoth(systemScheme, 2);
  // The modal makes the toolbar inert. Invoke its actual theme handler without closing the viewer.
  await themeToggle.evaluate(button => button.click());
  await expect(host.locator('html')).toHaveAttribute('data-theme', opposite);
  await expectBoth(opposite, 3);
  await themeToggle.evaluate(button => button.click());
  await expectBoth(systemScheme, 4);
  const svg = frame.contentFrame().locator('svg');
  await expect(svg).toBeVisible();
  const layoutWidth = await svg.evaluate(() => innerWidth);
  const fitted = await frame.boundingBox();
  assert.ok(fitted && fitted.width > 200 && fitted.height > 100);
  const zoom = dialog.getByRole('button', { name: '放大', exact: true });
  await zoom.click();
  await expect(reset).toHaveText('150%');
  await zoom.click();
  await expect(reset).toHaveText('225%');
  await expect.poll(async () => (await frame.boundingBox())?.width).toBeGreaterThan(fitted.width * 2);
  assert.equal(await svg.evaluate(() => innerWidth), layoutWidth);
  const stage = dialog.locator('.media-stage');
  const bounds = await stage.boundingBox();
  assert.ok(bounds);
  const centered = await frame.boundingBox();
  assert.ok(Math.abs(centered.x + centered.width / 2 - bounds.x - bounds.width / 2) < 2);
  if (name.endsWith('webkit')) {
    // WebKit exposes trackpad magnification as GestureEvents.
    await stage.evaluate(element => {
      const { left, top, width, height } = element.getBoundingClientRect();
      for (const [type, scale] of [
        ['gesturestart', 1],
        ['gesturechange', 1.5],
        ['gestureend', 1.5],
      ]) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.assign(event, { scale, clientX: left + width / 2, clientY: top + height / 2 });
        assertHandled(element, event);
      }
      function assertHandled(target, event) {
        const allowed = target.dispatchEvent(event);
        if (event.type !== 'gestureend' && allowed) throw new Error('Trackpad pinch escaped the viewer');
      }
    });
    await expect.poll(async () => (await frame.boundingBox()).width).toBeGreaterThan(fitted.width * 3);
    await expect(reset).toHaveText('338%');
    await reset.click();
    await zoom.click();
    await zoom.click();
  }
  const beforeDrag = await stage.evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop }));
  await host.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height * 0.65);
  await host.mouse.down();
  await host.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.35, { steps: 6 });
  await host.mouse.up();
  await expect
    .poll(() =>
      stage.evaluate(
        (el, start) => el.scrollLeft > start.x && (el.scrollHeight <= el.clientHeight || el.scrollTop > start.y),
        beforeDrag,
      ),
    )
    .toBe(true);
  await dialog.getByRole('button', { name: '缩小', exact: true }).click();
  await expect(reset).toHaveText('150%');
  await expect.poll(async () => (await frame.boundingBox()).width).toBeLessThan(fitted.width * 1.6);
  await reset.click();
  await expect(reset).toHaveText('100%');
  await expect.poll(async () => Math.round((await frame.boundingBox()).width)).toBe(Math.round(fitted.width));
  await expect.poll(() => stage.evaluate(el => el.scrollLeft + el.scrollTop)).toBe(0);
  await stage.dblclick();
  await expect(reset).toHaveText('200%');
  await host.keyboard.press('+');
  await expect(reset).toHaveText('300%');
  await host.keyboard.press('-');
  await expect(reset).toHaveText('200%');
  await host.keyboard.press('0');
  await expect(reset).toHaveText('100%');
  if (name.endsWith('webkit')) {
    await stage.tap();
    await stage.tap();
    await expect(reset).toHaveText('200%');
    await reset.tap();
    await expect(reset).toHaveText('100%');
  }
  await dialog.screenshot({ path: join(evidence, name + '.png') });
  await host.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  assert.ok(Math.abs((await host.evaluate(() => scrollY)) - articleScroll) < 2);
  await expect(articleFrame.contentFrame().locator('svg text')).toHaveText('已切换 & 已保存');
  await themeToggle.click();
  await articleFrame.scrollIntoViewIfNeeded();
  await expectScheme(articleFrame, opposite, 5);
  await themeToggle.click();
  await articleFrame.scrollIntoViewIfNeeded();
  await expectScheme(articleFrame, systemScheme, 6);
}
async function inspectMermaidSource(host, appearance) {
  const details = host.locator('.mermaid-figure .diagram-source').first();
  const summary = details.locator('summary');
  const code = details.locator('pre');
  await expect(summary).toHaveText('查看源码');
  await expect(summary.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(code).not.toBeVisible();
  await summary.focus();
  await summary.press('Space');
  await expect(details).toHaveAttribute('data-expanded', 'true');
  await expect(code).toBeVisible();
  await expect(details.getByRole('button', { name: '复制代码', exact: true })).toBeVisible();
  await expect(summary).toBeFocused();
  assert.ok(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await details.locator('..').screenshot({ path: join(evidence, `mermaid-source-open-${appearance}.png`) });
  await summary.press('Enter');
  await expect(details).toHaveAttribute('data-expanded', 'false');
  await expect(code).not.toBeVisible();
}
async function inspectTouchZoom(url) {
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const host = await mobile.newPage();
    await host.goto(url);
    await host.getByRole('button', { name: `放大图表：${workTitle}`, exact: true }).tap();
    const dialog = host.getByRole('dialog', { name: workTitle, exact: true });
    const reset = await inspectViewerToolbar(dialog);
    const stage = dialog.locator('.media-stage');
    const frame = dialog.locator('iframe');
    await expect(frame.contentFrame().locator('svg')).toBeVisible();
    const bounds = await stage.boundingBox();
    assert.equal(bounds.width, 390);
    assert.equal(bounds.height, 844 - 48);
    const fitted = await frame.boundingBox();
    const session = await mobile.newCDPSession(host);
    const x = Math.round(bounds.x + bounds.width / 2);
    const y = Math.round(bounds.y + bounds.height / 2);
    const pinch = async (from, to) => {
      const points = offset => [
        { x: x - offset, y, id: 1 },
        { x: x + offset, y, id: 2 },
      ];
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(from) });
      for (let step = 1; step <= 10; step++) {
        const offset = from + ((to - from) * step) / 10;
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(offset) });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await pinch(45, 105);
    await expect(reset).toHaveText('233%');
    await expect
      .poll(async () => (await frame.boundingBox()).width, { timeout: 4500 })
      .toBeGreaterThan(fitted.width * 2);
    const enlarged = await frame.boundingBox();
    assert.ok(Math.abs((x - enlarged.x) / enlarged.width - (x - fitted.x) / fitted.width) < 0.03);
    assert.ok(Math.abs((y - enlarged.y) / enlarged.height - (y - fitted.y) / fitted.height) < 0.03);
    assert.equal(await host.evaluate(() => visualViewport.scale), 1);
    await pinch(105, 50);
    await expect(reset).toHaveText('111%');
    await expect.poll(async () => (await frame.boundingBox()).width).toBeLessThan(fitted.width * 1.25);
    await host.mouse.move(x, y);
    await host.keyboard.down('Control');
    await host.mouse.wheel(0, -150);
    await host.keyboard.up('Control');
    await expect.poll(async () => (await frame.boundingBox()).width).toBeGreaterThan(fitted.width * 1.4);
    await dialog.getByRole('button', { name: '关闭大图', exact: true }).tap();
    await expect(dialog).toHaveCount(0);
  } finally {
    await mobile.close();
  }
}
async function screenshot(name, target = reader, prepare = true) {
  // Enter lazy reading sections before a full-page capture; finish transient reveal animations.
  if (prepare)
    await target.evaluate(async () => {
      if (document.querySelector('dialog[open]')) return;
      const original = scrollY;
      const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      for (let top = 0; top < document.documentElement.scrollHeight; top += innerHeight) {
        scrollTo({ top, behavior: 'instant' });
        await paint();
      }
      scrollTo({ top: original, behavior: 'instant' });
      await paint();
    });
  await target.screenshot({
    path: join(evidence, name + '.png'),
    fullPage: true,
    animations: prepare ? 'disabled' : 'allow',
  });
  console.log(`Screenshot captured: ${name}`);
}
try {
  const icon = await fetch(backend + '/blog-assets/favicon.svg');
  assert.equal(icon.status, 200);
  assert.ok(icon.headers.get('content-type')?.includes('image/svg+xml'));
  assert.equal(icon.headers.get('cache-control'), 'no-store');
  assert.equal(icon.headers.get('access-control-allow-origin'), '*');
  assert.equal(icon.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(backend + '/blog-assets/.vite/manifest.json')).status, 404);
  const pair = await call(
    'POST',
    '/api/v1/auth/login',
    {
      username: process.env.DONTS_TEST_USERNAME,
      password: process.env.DONTS_TEST_PASSWORD,
    },
    null,
  );
  token = pair.token;
  await app.addInitScript(
    ({ pair, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem(
        `dontskb:backend:session:v1:${encodeURIComponent(origin)}`,
        JSON.stringify({
          protocol: 'opaque-bearer-v1',
          origin,
          token: pair.token,
          expiresAt: pair.expiresAt,
          user: pair.user,
          sessionId: crypto.randomUUID(),
        }),
      );
    },
    { pair, origin },
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    'base64',
  );
  const image = await upload(png, 'blog-test.png', 'image/png');
  const workBytes = Buffer.from(`<!doctype html><html lang="zh-CN"><head>
    <style>svg{width:100%;max-height:400px}body{--work-scheme:light}
      @media(prefers-color-scheme:dark){body{--work-scheme:dark}}</style>
    <link rel="stylesheet" href="data:text/css,rect%7Bfill%3Argb(22%2C61%2C90)%7D"></head><body>
    <button>切换图例</button>
    <svg viewBox="0 0 920 512"><rect width="100%" height="100%"/><text x="40" y="100">初始图例</text></svg>
    <script>const appearance = matchMedia('(prefers-color-scheme: dark)');
    document.body.dataset.scheme = appearance.matches ? 'dark' : 'light';
    document.body.dataset.changes = '0';
    appearance.addEventListener('change', event => {
      document.body.dataset.scheme = event.matches ? 'dark' : 'light';
      document.body.dataset.changes = String(Number(document.body.dataset.changes) + 1);
    });
    document.querySelector('button').addEventListener('click', () => {
      document.querySelector('text').textContent = '已切换 & 已保存';
    });</script><img id="external" src="${origin}/blog-assets/apple-touch-icon.png" hidden></body></html>`);
  const workAsset = await upload(workBytes, 'diagram.html', 'text/html');
  const hidden = await upload(Buffer.from('PRIVATE-ATTACHMENT-NEEDLE'), 'private.txt', 'text/plain');
  const download = await upload(Buffer.from('PUBLIC-DOWNLOAD-NEEDLE'), 'manual.txt', 'text/plain');
  const siteKey = 'static-' + randomUUID().slice(0, 8);
  const site = await call('PUT', '/api/v1/publishing/site', {
    baseRevision: 0,
    draft: {
      siteKey,
      name: '静态博客验收',
      tagline: '低配服务器与独立前端',
      role: '作者',
      introduction: '静态页面，公开快照',
      about: native('关于作者 AboutNeedle'),
      avatarAssetId: image.id,
      links: [{ label: 'GitHub', url: 'https://github.com/CrxusDonts' }],
    },
  });
  const base = `/blog/${siteKey}`;
  assert.equal((await reader.goto(origin + base)).status(), 404);
  const sitePreview = await call('POST', '/api/v1/publishing/site/previews', { baseRevision: site.revision });
  await call('POST', '/api/v1/publishing/publications', {
    previewId: sitePreview.preview.id,
    operationId: randomUUID(),
  });
  const coldStart = performance.now();
  const coldHome = await fetch(backend + base);
  assert.equal(coldHome.status, 200);
  assert.equal(coldHome.headers.get('x-dontskb-blog-cache'), 'MISS');
  const coldHtml = await coldHome.text();
  const coldHomeMs = performance.now() - coldStart;
  const hotStart = performance.now();
  const hotHome = await fetch(backend + base);
  assert.equal(hotHome.headers.get('x-dontskb-blog-cache'), 'HIT');
  assert.equal(await hotHome.text(), coldHtml);
  const hotHomeMs = performance.now() - hotStart;
  await writeFile(
    join(dirname(report), 'cache-sample.json'),
    JSON.stringify(
      {
        environment: 'fresh isolated local acceptance; not a production benchmark',
        coldHomeMs,
        hotHomeMs,
        cold: 'MISS',
        hot: 'HIT',
      },
      null,
      2,
    ),
  );

  assert.equal((await fetch(origin + '/blog')).status, 404);
  assert.equal((await fetch(origin + '/blog-preview/')).status, 200);
  checks.push('confirmed site is immediately available as complete HTML directly from Java');
  const workAttributes = {
    assetId: workAsset.id,
    filename: 'diagram.html',
    mimeType: 'text/html',
    size: workBytes.length,
    title: workTitle,
    height: 520,
    externalResources: true,
  };
  const content = {
    schemaVersion: 4,
    editor: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { blockId: randomUUID(), level: 2 },
          content: [{ type: 'text', text: '静态正文与目录' }],
        },
        paragraph('StaticBlogNeedle 完整正文 <script>普通文字</script>'),
        {
          type: 'codeBlock',
          attrs: { blockId: randomUUID(), language: 'javascript' },
          content: [{ type: 'text', text: 'const answer = 42;\nconsole.log(answer);' }],
        },
        {
          type: 'codeBlock',
          attrs: { blockId: randomUUID(), language: 'mermaid' },
          content: [{ type: 'text', text: 'graph LR\n A[写作] --> B[公开快照]\n B --> C[静态页面]' }],
        },
        {
          type: 'assetImage',
          attrs: {
            blockId: randomUUID(),
            assetId: image.id,
            filename: image.fileName ?? 'blog-test.png',
            mimeType: 'image/png',
            size: png.length,
            alt: '博客验收图片',
            widthPercent: 60,
            alignment: 'center',
          },
        },
        {
          type: 'htmlEmbed',
          attrs: {
            blockId: randomUUID(),
            ...workAttributes,
            caption: '图中的图例可以切换',
          },
        },
        {
          type: 'htmlEmbed',
          attrs: {
            ...workAttributes,
            blockId: randomUUID(),
            title: '定高对齐图',
            caption: '固定高度包含这行说明',
            blockHeight: 400,
            widthPercent: 70,
            alignment: 'right',
          },
        },
        ...Array.from({ length: 55 }, (_, i) => paragraph(`长文第 ${i + 1} 段：公开快照与静态页面保持一致。`)),
      ],
    },
  };
  const doc = await call('POST', '/api/v1/documents', { title: '私有原稿', content }, token, 201);
  const draft = await call('POST', '/api/v1/publishing/posts/drafts', {
    sourceDocumentId: doc.id,
    baseRevision: 0,
    metadata: {
      title: '静态文章验收',
      slug: 'static-article',
      summary: '完整 HTML 与静态交付',
      tags: [{ name: '写作', slug: 'writing' }],
      pinned: true,
      coverAssetId: image.id,
      downloadAssetIds: [download.id],
    },
  });
  const preview = await call('POST', '/api/v1/publishing/previews', {
    postId: draft.id,
    baseRevision: draft.revision,
    sourceRevision: doc.revision,
  });
  assert.equal((await fetch(origin + base + '/static-article')).status, 404);
  assert.ok(preview.preview.projection.warnings.includes('html_external_resources_blocked'));
  const previewImage = preview.preview.resources.find(value => ['image', 'cover'].includes(value.role));
  assert.ok(previewImage?.key);
  await call(
    'GET',
    `/api/v1/publishing/previews/${preview.preview.id}/media/${previewImage.key}`,
    undefined,
    null,
    401,
  );
  await call('GET', `/api/v1/assets/${hidden.id}`, undefined, null, 401);
  checks.push('unpublished articles and private preview/assets remain inaccessible anonymously');

  await page.goto(origin + '/documents/' + doc.id);
  await expect(page.getByRole('textbox', { name: '页面标题', exact: true })).toContainText('私有原稿');
  if (!(await page.getByRole('button', { name: '发布到博客', exact: true }).count()))
    await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
  await page.getByRole('button', { name: '发布到博客', exact: true }).click();
  const wizard = page.getByRole('dialog');
  await wizard.getByRole('button', { name: '下一步', exact: true }).click();
  await wizard.getByRole('button', { name: '保存文章并预览', exact: true }).click();
  const iframe = wizard.locator('iframe[title="博客发布预览"]');
  await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
  const frame = page.frameLocator('iframe[title="博客发布预览"]');
  await expect(frame.getByText('StaticBlogNeedle 完整正文 <script>普通文字</script>', { exact: true })).toBeVisible();
  await expect(frame.locator('.mermaid-figure img')).toBeVisible();
  await inspectInlineWork(frame);
  await expect(
    wizard.getByText('部分 HTML 作品引用了外部资源。请将所需脚本、样式或图片嵌入作品后再发布。'),
  ).toBeVisible();
  await expect(wizard.getByRole('button', { name: '确认发布这个版本', exact: true })).toBeEnabled();
  const child = await (await iframe.elementHandle()).contentFrame();
  await child.evaluate(() => {
    const root = document.querySelector('#preview-root');
    const html = root.innerHTML;
    const nonce = location.hash.slice(1);
    for (const data of [
      { source: parent, origin: 'https://untrusted.invalid', nonce },
      { source: window, origin: JSON.parse(root.dataset.appOrigins)[0], nonce },
      { source: parent, origin: JSON.parse(root.dataset.appOrigins)[0], nonce: crypto.randomUUID() },
    ])
      dispatchEvent(
        new MessageEvent('message', {
          source: data.source,
          origin: data.origin,
          data: { type: 'blog-preview', nonce: data.nonce, html: '<b>FORGED-PREVIEW</b>' },
        }),
      );
    if (root.innerHTML !== html) throw new Error('Forged preview message changed the document');
  });
  await screenshot('preview-before-publication', page);
  await wizard.getByRole('button', { name: '确认发布这个版本', exact: true }).click();
  await expect(wizard.getByRole('link', { name: '查看博客页面', exact: true })).toBeVisible();
  checks.push(
    'real publication wizard uses opaque preview; origin/source/nonce attacks rejected; page is readable immediately after confirmation',
  );
  const htmlResponse = await fetch(origin + base + '/static-article');
  assert.equal(htmlResponse.headers.get('x-dontskb-blog-cache'), 'MISS');
  const html = await htmlResponse.text();
  assert.equal(htmlResponse.status, 200);
  assert.ok(
    html.includes('StaticBlogNeedle') && html.includes('const answer = 42;'),
    'Initial HTML must contain the article',
  );
  assert.ok(!html.includes(token) && !html.includes(hidden.id) && !html.includes('PRIVATE-ATTACHMENT-NEEDLE'));
  assert.equal((await fetch(origin + base + '/static-article/')).status, 200);
  assert.equal((await fetch(origin + base + '/-/posts/?page=1')).status, 200);
  assert.match(html, /rel="canonical"/);
  assert.match(html, /property="og:title"/);
  const directHtml = await fetch(backend + base + '/static-article');
  assert.equal(directHtml.status, 200);
  assert.equal(directHtml.headers.get('x-dontskb-blog-cache'), 'HIT');
  assert.ok((await directHtml.text()).includes('StaticBlogNeedle'));
  const assetPaths = [...html.matchAll(/(?:src|href)="([^"]*\/blog-assets\/assets\/[^"]+)"/g)].map(match => match[1]);
  assert.ok(assetPaths.some(path => path.endsWith('.css')) && assetPaths.some(path => path.endsWith('.js')));
  for (const path of assetPaths) {
    const response = await fetch(new URL(path, backend));
    assert.equal(response.status, 200);
    assert.ok(response.headers.get('cache-control')?.includes('immutable'));
    assert.ok(response.headers.get('content-type')?.includes(path.endsWith('.css') ? 'text/css' : 'javascript'));
  }
  const publicPost = await call('GET', `/api/v1/public/blog/${siteKey}/posts/static-article`, undefined, null);
  assert.ok(!html.includes(workAsset.id));
  assert.ok(publicPost.downloads.every(file => file.filename !== 'diagram.html'));
  await reader.goto(origin + base + '/static-article');
  await inspectInlineWork(reader);
  await inspectWorkViewer(reader, 'article-html-viewer-chromium');
  await inspectTouchZoom(origin + base + '/static-article');
  const webkitReader = await webkit.launch();
  try {
    const mobile = await webkitReader.newPage({
      colorScheme: null,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await mobile.goto(origin + base + '/static-article');
    await inspectInlineWork(mobile);
    await inspectWorkViewer(mobile, 'article-html-viewer-webkit');
    await mobile.locator(workSelector).screenshot({
      path: join(evidence, 'article-inline-work-webkit.png'),
    });
  } finally {
    await webkitReader.close();
  }
  checks.push(
    'HTML/SVG work renders and responds in the article and isolated preview without a public file grant; Chromium and mobile-width WebKit',
  );
  const publicImage = publicPost.summary.cover;
  assert.equal((await fetch(origin + publicImage)).status, 200);
  assert.equal((await fetch(origin + publicPost.downloads[0].url)).status, 200);
  assert.equal((await fetch(origin + '/blog-preview')).headers.get('x-dontskb-blog-cache'), null);
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await noJs.newPage();
  await noJsPage.goto(origin + base + '/static-article');
  await expect(
    noJsPage.getByText('StaticBlogNeedle 完整正文 <script>普通文字</script>', { exact: true }),
  ).toBeVisible();
  await screenshot('article-no-javascript', noJsPage, false);
  await noJs.close();
  checks.push(
    'SEO initial HTML, escaped text, canonical/social metadata and readable article with JavaScript disabled',
  );

  // Coalesce a burst of publications and exercise real query pagination, not a fixture response.
  for (let index = 1; index <= 20; index++) {
    const item = await call(
      'POST',
      '/api/v1/documents',
      { title: `分页原稿 ${index}`, content: native(`分页正文 ${index}`) },
      token,
      201,
    );
    const metadata = await call('POST', '/api/v1/publishing/posts/drafts', {
      sourceDocumentId: item.id,
      baseRevision: 0,
      metadata: {
        title: `分页文章 ${index}`,
        slug: `page-${index}`,
        summary: '分页验证',
        tags: [{ name: '写作', slug: 'writing' }],
        pinned: false,
        coverAssetId: null,
        downloadAssetIds: [],
      },
    });
    const candidate = await call('POST', '/api/v1/publishing/previews', {
      postId: metadata.id,
      baseRevision: metadata.revision,
      sourceRevision: item.revision,
    });
    await call('POST', '/api/v1/publishing/publications', {
      previewId: candidate.preview.id,
      operationId: randomUUID(),
    });
  }
  for (const path of ['/-/posts?page=2', '/-/archive?page=2', '/-/tags/writing?page=2']) {
    assert.equal((await reader.goto(origin + base + path)).status(), 200);
    await expect(reader.locator('.post-row')).toHaveCount(1);
    const repeated = await fetch(origin + base + path);
    assert.equal(repeated.headers.get('x-dontskb-blog-cache'), 'HIT');
    await expect(reader.locator('link[rel=canonical]')).toHaveAttribute('href', origin + base + path);
  }
  await screenshot('pagination-page-two');
  checks.push('publications need no build; real posts/archive/tag query pagination keeps original URLs');

  for (const width of [1440, 390]) {
    await reader.setViewportSize({ width, height: 1000 });
    await reader.goto(origin + base);
    await expect(reader.getByRole('heading', { name: '静态博客验收', exact: true })).toBeVisible();
    await screenshot(`home-${width}`);
    if (width === 390) {
      await reader.getByRole('button', { name: '展开导航', exact: true }).click();
      await expect(reader.locator('#primary-navigation')).toBeVisible();
      await reader.locator('#primary-navigation').getByRole('link', { name: 'Blog', exact: true }).click();
    }
    await reader.locator('.post-row').first().click();
    await expect(reader.locator('.mermaid-figure img')).toBeVisible();
    await inspectMermaidSource(reader, `light-${width}`);
    await expect(reader.locator('code.hljs')).toBeVisible();
    await reader.getByRole('button', { name: '复制代码', exact: true }).first().click();
    await expect(reader.getByText('代码已复制。', { exact: true })).toBeVisible();
    assert.equal(
      await reader.evaluate(() => navigator.clipboard.readText()),
      'const answer = 42;\nconsole.log(answer);',
    );
    assert.ok(
      await reader
        .locator('.prose img')
        .first()
        .evaluate(image => image.complete && image.naturalWidth > 0),
    );
    await reader.locator('.prose figure img').first().click();
    await expect(reader.locator('.media-dialog')).toBeVisible();
    await screenshot(`image-viewer-${width}`);
    await reader.keyboard.press('Escape');
    await reader.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(reader.getByText('长文第 55 段：公开快照与静态页面保持一致。', { exact: true })).toBeInViewport();
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 390) {
      await reader.getByRole('button', { name: '打开文章目录', exact: true }).click();
      const toc = reader.getByRole('dialog', { name: '文章目录', exact: true });
      await expect(toc).toBeVisible();
      await toc.getByRole('link', { name: '静态正文与目录', exact: true }).click();
      await expect(toc).not.toBeVisible();
    } else {
      await reader.locator('.toc').getByRole('link', { name: '静态正文与目录', exact: true }).click();
    }
    assert.ok(new URL(reader.url()).hash.length > 1);
    await screenshot(`article-light-${width}`);
    await reader.getByRole('button', { name: '切换主题', exact: true }).click();
    await expect(reader.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(reader.locator('.mermaid-figure img')).toBeVisible();
    await inspectMermaidSource(reader, `dark-${width}`);
    await screenshot(`article-dark-${width}`);
    await reader.getByRole('button', { name: '切换主题', exact: true }).click();
  }
  for (const path of ['/-/posts', '/-/tags', '/-/tags/writing', '/-/archive', '/-/about']) {
    assert.equal((await reader.goto(origin + base + path)).status(), 200, path);
  }
  await reader.goto(origin + base + '/-/search?q=StaticBlogNeedle');
  await expect(reader.locator('.post-row')).toHaveCount(1);
  await screenshot('search-page');
  await reader.getByRole('link', { name: '搜索文章', exact: true }).click();
  const dialog = reader.getByRole('dialog', { name: '搜索文章', exact: true });
  await dialog.getByLabel('寻找一段文字').fill('StaticBlogNeedle');
  await expect(dialog.locator('.search-result')).toHaveCount(1);
  await reader.route('**/api/v1/public/blog/*/search?*', route => route.abort());
  await dialog.getByLabel('寻找一段文字').fill('请求失败');
  await expect(dialog.locator('.search-dialog-error')).toBeVisible();
  await screenshot('search-request-failure');
  await reader.unrouteAll();
  await reader.keyboard.press('Escape');
  assert.equal((await reader.goto(origin + base + '/missing')).status(), 404);
  await screenshot('404');
  const rss = await (await fetch(origin + base + '/-/rss.xml')).text();
  assert.ok(rss.includes(base + '/static-article'));
  const sitemap = await (await fetch(origin + base + '/-/sitemap.xml')).text();
  assert.ok(sitemap.includes('sitemap.xml?page=1'));
  assert.equal((await fetch(origin + base + '/-/sitemap.xml?page=abc')).status, 404);
  assert.equal((await fetch(origin + base + '/-/sitemap.xml?page=01')).status, 404);
  assert.ok((await (await fetch(origin + base + '/-/sitemap.xml?page=1')).text()).includes(base + '/static-article'));
  assert.ok((await (await fetch(origin + '/robots.txt')).text()).includes('Disallow: /blog-preview'));
  checks.push(
    'desktop/mobile, light/dark, code highlighting/copy, TOC navigation, Mermaid, image viewer, long scroll, navigation/search/failure/404 and discovery files',
  );

  const liveDoc = await call(
    'POST',
    '/api/v1/documents',
    {
      title: '即时发布验证',
      content: native('ImmediatePublicationNeedle'),
    },
    token,
    201,
  );
  const liveDraft = await call('POST', '/api/v1/publishing/posts/drafts', {
    sourceDocumentId: liveDoc.id,
    baseRevision: 0,
    metadata: {
      title: '即时页面验收',
      slug: 'live-article',
      summary: '确认后立即可读',
      tags: [],
      pinned: false,
      coverAssetId: null,
      downloadAssetIds: [],
    },
  });
  const livePreview = await call('POST', '/api/v1/publishing/previews', {
    postId: liveDraft.id,
    baseRevision: liveDraft.revision,
    sourceRevision: liveDoc.revision,
  });
  await call('POST', '/api/v1/publishing/publications', {
    previewId: livePreview.preview.id,
    operationId: randomUUID(),
  });
  const direct = await fetch(backend + base + '/live-article');
  assert.equal(direct.status, 200);
  assert.ok((await direct.text()).includes('ImmediatePublicationNeedle'));
  const priorPost = (await call('GET', `/api/v1/publishing/sources/${liveDoc.id}`)).post;
  const revisedDraft = await call('POST', '/api/v1/publishing/posts/drafts', {
    sourceDocumentId: liveDoc.id,
    baseRevision: priorPost.revision,
    metadata: { ...priorPost.metadata, summary: '更新后的公开摘要' },
  });
  const revisedPreview = await call('POST', '/api/v1/publishing/previews', {
    postId: revisedDraft.id,
    baseRevision: revisedDraft.revision,
    sourceRevision: liveDoc.revision,
  });
  await call('POST', '/api/v1/publishing/publications', {
    previewId: revisedPreview.preview.id,
    operationId: randomUUID(),
  });
  const updatedResponse = await reader.goto(origin + base + '/live-article');
  assert.equal(updatedResponse.status(), 200);
  assert.equal(updatedResponse.headers()['x-dontskb-blog-cache'], 'MISS');
  await expect(reader.getByText('更新后的公开摘要', { exact: true })).toBeVisible();
  await screenshot('published-update-immediate');
  checks.push('new publication and update immediately return complete Java HTML without a build or deployment queue');

  const source = await call('GET', `/api/v1/documents/${doc.id}`);
  await call('PUT', `/api/v1/documents/${doc.id}`, {
    title: source.title,
    content: native('PRIVATE-EDIT-AFTER-PUBLICATION'),
    baseRevision: source.revision,
  });
  assert.ok((await (await fetch(origin + base + '/static-article')).text()).includes('StaticBlogNeedle'));
  const post = (await call('GET', `/api/v1/publishing/sources/${doc.id}`)).post;
  await call('POST', `/api/v1/publishing/posts/${post.id}/withdrawals`, {
    baseRevision: post.revision,
    operationId: randomUUID(),
  });
  const withdrawn = await reader.goto(origin + base + '/static-article');
  assert.equal(withdrawn.status(), 404);
  assert.notEqual(withdrawn.headers()['x-dontskb-blog-cache'], 'HIT');
  await screenshot('withdrawn');
  assert.equal((await fetch(origin + publicImage)).status, 404);
  assert.equal((await fetch(origin + publicPost.downloads[0].url)).status, 404);
  assert.equal((await reader.goto(origin + base)).status(), 200);
  assert.ok(!(await (await fetch(origin + base + '/-/posts')).text()).includes('静态文章验收'));
  assert.ok(!(await (await fetch(origin + base + '/-/rss.xml')).text()).includes(base + '/static-article'));
  checks.push(
    'private edits remain private; withdrawal immediately removes detail, media, downloads and listing metadata without rebuilding',
  );
  checks.push(
    'Redis full-page MISS/HIT, identical body, pagination separation, preview exclusion and publication/update/withdrawal version invalidation',
  );
  assert.deepEqual(errors, []);
  await writeFile(
    report,
    JSON.stringify(
      { passed: true, checks, publicRequests: [...new Set(publicRequests)], screenshots: evidence },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  console.log(`Passed ${checks.length} real Java template blog acceptance groups. Screenshots: ${evidence}`);
} catch (error) {
  if ((await page.locator('input[type=password]').count()) === 0) await screenshot('failure-app', page).catch(() => {});
  await screenshot('failure-reader').catch(() => {});
  await writeFile(
    report,
    JSON.stringify(
      { passed: false, checks, error: error instanceof Error ? error.message : 'failed', screenshots: evidence },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  throw error;
} finally {
  await readers.close();
  await app.close();
  await browser.close();
}
