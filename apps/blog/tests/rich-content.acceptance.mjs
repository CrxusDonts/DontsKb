import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { diagramSources, publicMedia, publicMediaPng, richArticle } from './public-fixture.mjs';

const diagram = (page, name) => page.locator(`[data-fixture-diagram="${name}"]`);
const renderedImage = (page, name) => diagram(page, name).locator('img[src^="blob:"]');

async function inlineColors(page, dark) {
  await expect(page.locator('[data-fixture-inline="plain-blue"]')).toHaveCSS(
    'color',
    dark ? 'rgb(158, 190, 238)' : 'rgb(36, 94, 168)',
  );
  for (const selector of ['[data-fixture-inline="mark-outer"] span', '[data-fixture-inline="span-outer"] mark']) {
    await expect(page.locator(selector)).toHaveCSS('color', 'rgb(36, 94, 168)');
  }
  for (const selector of ['mark[data-fixture-inline="mark-outer"]', '[data-fixture-inline="span-outer"] mark']) {
    await expect(page.locator(selector)).toHaveCSS('background-color', 'rgb(250, 232, 207)');
  }
}

async function loadedImage(image) {
  await expect(image).toBeVisible();
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
}

async function readableSource(page, name) {
  const source = diagram(page, name).locator('details');
  await expect(source).toHaveCount(1);
  if (!(await source.evaluate(element => element.open))) await source.locator('summary').click();
  await expect(source.locator('code')).toBeVisible();
  await expect(source.locator('code')).toHaveText(diagramSources[name]);
}

export async function richPublicAcceptance(browser, page, base, output) {
  const external = [];
  await page.route('https://unsafe.invalid/**', async route => {
    external.push(route.request().url());
    await route.abort();
  });
  await page.addInitScript(() => {
    window.__unsafeMermaidExecuted = false;
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${base}/blog/rich-content`);
  for (const name of ['flowchart', 'sequence', 'legacy']) {
    await loadedImage(renderedImage(page, name));
    await readableSource(page, name);
  }
  await expect(diagram(page, 'invalid').getByRole('alert')).toBeVisible();
  await readableSource(page, 'invalid');
  await expect(diagram(page, 'overlong').getByRole('alert')).toBeVisible();
  await readableSource(page, 'overlong');
  assert.ok((await diagram(page, 'overlong').locator('details code').textContent()).length > 50_000);
  await expect(page.getByText('无效图之后的正文仍然完整。')).toBeVisible();
  await expect(page.getByText('所有图表之后的完整结尾。')).toBeVisible();
  await expect(page.locator('[data-fixture-code] code .hljs-keyword').first()).toBeVisible();
  await expect(diagram(page, 'security').locator('details code')).toHaveText(diagramSources.security);
  assert.equal(await page.evaluate(() => window.__unsafeMermaidExecuted), false);
  assert.deepEqual(external, [], 'Mermaid directives, HTML labels and links must not issue external requests');
  await inlineColors(page, false);
  await page.screenshot({ path: new URL('rich-article-light.png', output).pathname, fullPage: true });

  const lightImage = await renderedImage(page, 'flowchart').getAttribute('src');
  await page.getByRole('button', { name: '切换主题' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(renderedImage(page, 'flowchart')).not.toHaveAttribute('src', lightImage);
  for (const name of ['flowchart', 'sequence', 'legacy']) await loadedImage(renderedImage(page, name));
  await readableSource(page, 'flowchart');
  await inlineColors(page, true);
  await page.screenshot({ path: new URL('rich-article-dark.png', output).pathname, fullPage: true });
  await page.getByRole('button', { name: '切换主题' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  for (const name of ['flowchart', 'sequence', 'legacy']) await loadedImage(renderedImage(page, name));

  for (const kind of ['image', 'drawio']) {
    const figure = page.locator(`figure[data-fixture-media="${kind}"]`);
    await loadedImage(figure.locator('img'));
    const opener = figure.locator('button, img[tabindex]').first();
    await expect(opener).toHaveCount(1);
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    const largeImage = dialog.locator('img');
    await loadedImage(largeImage);
    const initialWidth = (await largeImage.boundingBox()).width;
    await dialog.getByRole('button', { name: '放大', exact: true }).click();
    await expect.poll(async () => (await largeImage.boundingBox()).width).toBeGreaterThan(initialWidth);
    const enlargedWidth = (await largeImage.boundingBox()).width;
    await dialog.getByRole('button', { name: '缩小', exact: true }).click();
    await expect.poll(async () => (await largeImage.boundingBox()).width).toBeLessThan(enlargedWidth);
    await dialog.getByRole('button', { name: '适应窗口', exact: true }).click();
    await expect.poll(async () => (await largeImage.boundingBox()).width).toBeLessThanOrEqual(initialWidth + 1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: new URL(`rich-${kind}-zoom.png`, output).pathname });
    await dialog.getByRole('button', { name: /关闭/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(figure.locator('figcaption')).toBeVisible();
  }

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Rich content must not overflow the mobile viewport',
    );
    await page.screenshot({ path: new URL(`rich-article-${width}.png`, output).pathname, fullPage: true });
  }
  await page.evaluate(() => {
    window.richBFCacheRestored = false;
    addEventListener('pageshow', event => {
      window.richBFCacheRestored = event.persisted;
    });
  });
  await page.goto(`${base}/about`);
  await loadedImage(renderedImage(page, 'about'));
  await expect(diagram(page, 'about').locator('details code')).toContainText('认真思考');
  await page.screenshot({ path: new URL('rich-about.png', output).pathname, fullPage: true });
  await page.goBack();
  await loadedImage(renderedImage(page, 'flowchart'));
  const restoredByBrowser = await page.evaluate(() => window.richBFCacheRestored === true);
  const beforePersisted = await renderedImage(page, 'flowchart').getAttribute('src');
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await page.getByRole('button', { name: '切换主题' }).click();
  await expect(renderedImage(page, 'flowchart')).not.toHaveAttribute('src', beforePersisted);
  await loadedImage(renderedImage(page, 'flowchart'));
  console.log(
    `Rich reader back navigation passed; browser BFCache restored: ${restoredByBrowser}; synthetic persisted pagehide retained theme re-rendering.`,
  );

  const systemContext = await browser.newContext({ colorScheme: 'dark', viewport: { width: 390, height: 1000 } });
  try {
    const systemPage = await systemContext.newPage();
    await systemPage.goto(`${base}/about`);
    await expect(systemPage.locator('html')).toHaveAttribute('data-theme', 'system');
    await loadedImage(renderedImage(systemPage, 'about'));
    await inlineColors(systemPage, true);
    const darkSvg = await renderedImage(systemPage, 'about').evaluate(image =>
      fetch(image.src).then(response => response.text()),
    );
    assert.ok(darkSvg.includes('#e5ebf0'), 'System dark diagrams must use the readable dark-theme text color');
    await systemPage.screenshot({ path: new URL('rich-about-system-dark.png', output).pathname, fullPage: true });
    const oldSource = await renderedImage(systemPage, 'about').getAttribute('src');
    await systemPage.emulateMedia({ colorScheme: 'light' });
    await expect(renderedImage(systemPage, 'about')).not.toHaveAttribute('src', oldSource);
    await loadedImage(renderedImage(systemPage, 'about'));
    await inlineColors(systemPage, false);
    const lightSvg = await renderedImage(systemPage, 'about').evaluate(image =>
      fetch(image.src).then(response => response.text()),
    );
    assert.ok(lightSvg.includes('#18232b'), 'System light diagrams must restore the light-theme text color');
    assert.ok(await systemPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await systemContext.close();
  }
  const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 1000 } });
  try {
    const plain = await noScript.newPage();
    await plain.goto(`${base}/blog/rich-content`);
    for (const name of ['flowchart', 'sequence', 'legacy', 'invalid', 'overlong', 'security']) {
      const code = diagram(plain, name).locator('code');
      await expect(code).toBeVisible();
      await expect(code).toHaveText(diagramSources[name]);
    }
    await expect(plain.getByText('所有图表之后的完整结尾。')).toBeVisible();
    await loadedImage(plain.locator('[data-fixture-media="drawio"] img'));
    assert.ok(await plain.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await plain.screenshot({ path: new URL('rich-article-no-js.png', output).pathname, fullPage: true });
  } finally {
    await noScript.close();
  }
  assert.deepEqual(external, []);
  await page.evaluate(() => {
    localStorage.setItem('blog-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });
  console.log(
    'Rich article browser acceptance passed: concurrent flowchart/sequence/legacy diagrams, isolated parse failure, source fallback, highlighting, theme rerender, image/Draw.io dialog keyboard and focus, mobile overflow, no-JS reading and hostile Mermaid inputs.',
  );
}

export async function richPreviewAcceptance(page, webBase, base, output) {
  const nonce = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const host = `${webBase}/__rich-preview-host`;
  await page.route(host, route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="zh-CN"><body><main id="preview-host"></main></body></html>',
    }),
  );
  // Deliver the real built preview through a same-origin test route so the parent can
  // inspect image readiness at the exact rendered message, without replacing runtime.
  await page.route(`${webBase}/__rich-preview-frame*`, async route => {
    await route.fulfill({ response: await page.request.get(`${base}/preview`) });
  });
  await page.route(`${webBase}/_astro/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({ response: await page.request.get(`${base}${path}`) });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(host);
  await page.evaluate(
    ({ origin, nonce, article, paths, bytes }) => {
      const frame = document.createElement('iframe');
      frame.title = '富内容发布预览';
      frame.style.cssText = 'width:100%;height:950px;border:0';
      const media = paths.map(path => ({ path, bytes: new Uint8Array(bytes).buffer, mimeType: 'image/png' }));
      window.richPreviewEvents = [];
      addEventListener('message', event => {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.nonce !== nonce) return;
        window.richPreviewEvents.push(event.data.type);
        if (event.data.type === 'blog-preview-ready')
          frame.contentWindow.postMessage({ type: 'blog-preview', nonce, article, site: null, media }, origin);
        if (event.data.type === 'blog-preview-rendered') {
          const prose = frame.contentDocument.querySelector('.prose');
          window.richPreviewAtRendered = {
            diagrams: ['flowchart', 'sequence', 'legacy'].map(name => {
              const image = prose.querySelector(`[data-fixture-diagram="${name}"] img[src^="blob:"]`);
              return Boolean(image?.complete && image.naturalWidth > 0);
            }),
            media: [...prose.querySelectorAll('[data-fixture-media] img')].map(image =>
              Boolean(image.complete && image.naturalWidth > 0),
            ),
          };
        }
      });
      frame.src = `${origin}/__rich-preview-frame#${nonce}`;
      document.querySelector('#preview-host').append(frame);
    },
    { origin: webBase, nonce, article: richArticle, paths: Object.values(publicMedia), bytes: [...publicMediaPng] },
  );
  // Inspect at message delivery time, before a later wait could hide an early notification.
  await page.waitForFunction(() => window.richPreviewEvents?.includes('blog-preview-rendered'));
  const ready = await page.evaluate(() => window.richPreviewAtRendered);
  assert.deepEqual(ready.diagrams, [true, true, true], 'rendered must wait for every concurrent diagram to decode');
  assert.deepEqual(ready.media, [true, true], 'rendered must wait for both local PNG images to load');
  const frame = page.frameLocator('iframe');
  for (const name of ['flowchart', 'sequence', 'legacy']) {
    await loadedImage(frame.locator(`[data-fixture-diagram="${name}"] img[src^="blob:"]`));
  }
  await expect(frame.locator('[data-fixture-diagram="invalid"]').getByRole('alert')).toBeVisible();
  await expect(frame.getByText('所有图表之后的完整结尾。')).toBeVisible();
  await page.screenshot({ path: new URL('rich-article-preview.png', output).pathname, fullPage: true });
  await frame.locator('html').evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  for (const name of ['flowchart', 'sequence', 'legacy']) {
    const image = frame.locator(`[data-fixture-diagram="${name}"] img[src^="blob:"]`);
    assert.equal(
      await image.evaluate(image => fetch(image.src).then(response => response.ok)),
      true,
      'Cached preview diagram Blob must remain available',
    );
  }
  for (const image of await frame.locator('[data-fixture-media] img').all()) {
    assert.equal(
      await image.evaluate(image => fetch(image.src).then(response => response.ok)),
      true,
      'Cached preview media Blob must remain available',
    );
  }
  console.log(
    'Rich preview browser acceptance passed: iframe handshake, local media and Mermaid completed before rendered notification.',
  );
}

export async function richPreviewRaceAcceptance(page, webBase) {
  const nonce = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  await page.addInitScript(() => {
    if (location.pathname !== '/__rich-preview-frame-race') return;
    const decode = HTMLImageElement.prototype.decode;
    let blocked = false;
    HTMLImageElement.prototype.decode = async function () {
      if (!blocked && this.src.startsWith('blob:') && this.alt === '') {
        blocked = true;
        window.richFirstDecodeBlocked = true;
        return new Promise(resolve => {
          window.richReleaseFirstDecode = resolve;
        }).then(() => decode.call(this));
      }
      return decode.call(this);
    };
  });
  await page.goto(`${webBase}/__rich-preview-host`);
  await page.evaluate(
    ({ origin, nonce, article }) => {
      const frame = document.createElement('iframe');
      frame.title = '连续更新的富内容预览';
      window.richRaceMessages = [];
      addEventListener('message', event => {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.nonce !== nonce) return;
        if (event.data.type === 'blog-preview-ready') {
          frame.contentWindow.postMessage({ type: 'blog-preview', nonce, article, site: null, media: [] }, origin);
        }
        if (event.data.type === 'blog-preview-rendered') {
          const image = frame.contentDocument.querySelector('[data-fixture-diagram="latest"] img[src^="blob:"]');
          window.richRaceMessages.push({
            title: frame.contentDocument.querySelector('#preview-root h1')?.textContent,
            latestImageReady: Boolean(image?.complete && image.naturalWidth > 0),
          });
        }
      });
      frame.src = `${origin}/__rich-preview-frame-race#${nonce}`;
      document.querySelector('#preview-host').append(frame);
    },
    {
      origin: webBase,
      nonce,
      article: {
        ...richArticle,
        html: '<section data-fixture-diagram="slow"><pre><code class="language-mermaid">flowchart LR\n  Old[旧版本] --> Slow[慢图]</code></pre></section><p>旧正文</p>',
      },
    },
  );
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow.richFirstDecodeBlocked === true);
  assert.deepEqual(
    await page.evaluate(() => window.richRaceMessages),
    [],
    'A pending first diagram must not send rendered early',
  );
  await page.evaluate(
    ({ origin, nonce, article }) => {
      document
        .querySelector('iframe')
        .contentWindow.postMessage({ type: 'blog-preview', nonce, article, site: null, media: [] }, origin);
    },
    {
      origin: webBase,
      nonce,
      article: {
        ...richArticle,
        title: '新的预览版本',
        html: '<section data-fixture-diagram="latest"><pre><code class="language-mermaid">flowchart LR\n  Latest[新版本预览] --> Visible[最终图]</code></pre></section><p>第二次预览的最新正文。</p>',
      },
    },
  );
  await expect.poll(() => page.evaluate(() => window.richRaceMessages.length)).toBe(1);
  assert.deepEqual(await page.evaluate(() => window.richRaceMessages), [
    { title: '新的预览版本', latestImageReady: true },
  ]);
  const frame = page.frameLocator('iframe');
  const image = frame.locator('[data-fixture-diagram="latest"] img[src^="blob:"]');
  const latestSource = await image.getAttribute('src');
  await page.evaluate(() => document.querySelector('iframe').contentWindow.richReleaseFirstDecode());
  await page.waitForTimeout(150);
  assert.equal(
    await page.evaluate(() => window.richRaceMessages.length),
    1,
    'A replaced first preview must not send a stale rendered notification',
  );
  await expect(frame.getByRole('heading', { name: '新的预览版本' })).toBeVisible();
  await expect(frame.getByText('第二次预览的最新正文。')).toBeVisible();
  await expect(frame.getByText('旧正文', { exact: true })).toHaveCount(0);
  await expect(image).toHaveAttribute('src', latestSource);
  await loadedImage(image);
  console.log(
    'Rich preview replacement acceptance passed: a delayed first diagram cannot notify or overwrite the completed second payload.',
  );
}

export async function richPreviewThemeRaceAcceptance(page, webBase) {
  const nonce = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  await page.addInitScript(() => {
    if (location.pathname !== '/__rich-preview-frame-theme') return;
    const decode = HTMLImageElement.prototype.decode;
    window.richThemeDecodeGates = [];
    HTMLImageElement.prototype.decode = async function () {
      if (this.src.startsWith('blob:') && this.alt === '' && window.richThemeDecodeGates.length < 2) {
        return new Promise(resolve => {
          window.richThemeDecodeGates.push(resolve);
        }).then(() => decode.call(this));
      }
      return decode.call(this);
    };
  });
  await page.goto(`${webBase}/__rich-preview-host`);
  await page.evaluate(
    ({ origin, nonce, article }) => {
      const frame = document.createElement('iframe');
      frame.title = '渲染期间切换主题的预览';
      window.richThemeMessages = [];
      addEventListener('message', event => {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.nonce !== nonce) return;
        if (event.data.type === 'blog-preview-ready')
          frame.contentWindow.postMessage({ type: 'blog-preview', nonce, article, site: null, media: [] }, origin);
        if (event.data.type === 'blog-preview-rendered') {
          const image = frame.contentDocument.querySelector('[data-fixture-diagram="theme-race"] img[src^="blob:"]');
          window.richThemeMessages.push({
            theme: frame.contentDocument.documentElement.dataset.theme,
            imageReady: Boolean(image?.complete && image.naturalWidth > 0),
          });
        }
      });
      frame.src = `${origin}/__rich-preview-frame-theme#${nonce}`;
      document.querySelector('#preview-host').append(frame);
    },
    {
      origin: webBase,
      nonce,
      article: {
        ...richArticle,
        html: '<section data-fixture-diagram="theme-race"><pre><code class="language-mermaid">flowchart LR\n  Before[绘图期间] --> After[切换主题]</code></pre></section><p>主题切换后的完整正文。</p>',
      },
    },
  );
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow.richThemeDecodeGates?.length === 1);
  await page.evaluate(() => {
    document.querySelector('iframe').contentDocument.documentElement.dataset.theme = 'dark';
  });
  await page.waitForFunction(() => document.querySelector('iframe')?.contentWindow.richThemeDecodeGates?.length === 2);
  await page.evaluate(() => document.querySelector('iframe').contentWindow.richThemeDecodeGates[0]());
  await page.waitForTimeout(150);
  assert.deepEqual(
    await page.evaluate(() => window.richThemeMessages),
    [],
    'The old theme settling must not notify while the latest theme image is still pending',
  );
  await page.evaluate(() => document.querySelector('iframe').contentWindow.richThemeDecodeGates[1]());
  await expect.poll(() => page.evaluate(() => window.richThemeMessages.length)).toBe(1);
  assert.deepEqual(await page.evaluate(() => window.richThemeMessages), [{ theme: 'dark', imageReady: true }]);
  const frame = page.frameLocator('iframe');
  const image = frame.locator('[data-fixture-diagram="theme-race"] img[src^="blob:"]');
  await loadedImage(image);
  const svg = await image.evaluate(image => fetch(image.src).then(response => response.text()));
  assert.ok(svg.includes('#e5ebf0'));
  await expect(frame.getByText('主题切换后的完整正文。')).toBeVisible();
  console.log(
    'Rich preview theme race passed: rendered waits for the latest theme image after the previous generation settles.',
  );
}
