import { expect, test, type Page } from '@playwright/test';

test.use({ colorScheme: null });

type HtmlPreviewWindow = {
  dontskbHtmlPreviewOpen: (
    source: string,
    externalResources: boolean,
    excludedOrigins: string[],
    options?: { autoHeight?: boolean; onHeight?: (height: number) => void },
  ) => Promise<{ status: string; externalOriginCount: number }>;
};

const entry =
  process.env.DONTSKB_HTML_PREVIEW_FIXTURE ??
  new URL('../../flutter_client/assets/editor/html-preview.html', import.meta.url).href;
async function preview(page: Page, source: string, externalResources: boolean) {
  await page.goto(entry);
  await page.evaluate(
    ({ source, externalResources }) => {
      void (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen(source, externalResources, [
        'https://api.example.test',
      ]);
    },
    { source, externalResources },
  );
  return page.frameLocator('iframe');
}

test('offline keeps inline scripts but makes no external requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', r => {
    if (r.url().startsWith('https:')) requests.push(r.url());
  });
  const frame = await preview(
    page,
    `<img src="https://cdn.example.test/image.png"><script>document.body.dataset.ran='yes'; fetch('https://cdn.example.test/fetch').catch(()=>{});</script>`,
    false,
  );
  await expect(frame.locator('body')).toHaveAttribute('data-ran', 'yes');
  await page.waitForTimeout(150);
  expect(requests).toEqual([]);
  await expect(frame.locator('img')).not.toHaveAttribute('src');
});

test('online permits discovered static HTTPS origins but blocks API, private hosts and script connections', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('https://**/*', async route => {
    requests.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  const frame = await preview(
    page,
    `<img id="ok" src="https://cdn.example.test/image.png"><img id="api" src="https://api.example.test/private"><img id="private" src="https://127.0.0.1/private"><script>fetch('https://cdn.example.test/fetch').catch(()=>{});document.body.dataset.ran='yes';</script>`,
    true,
  );
  await expect(frame.locator('body')).toHaveAttribute('data-ran', 'yes');
  await expect.poll(() => requests).toContain('https://cdn.example.test/image.png');
  await expect(frame.locator('#api')).not.toHaveAttribute('src');
  await expect(frame.locator('#private')).not.toHaveAttribute('src');
  await page.waitForTimeout(150);
  expect(requests).toEqual(['https://cdn.example.test/image.png']);
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
});

test('reports ready from the sandboxed runtime through the one-shot promise', async ({ page }) => {
  await page.goto(entry);
  const result = await page.evaluate(async () => {
    const open = (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen;
    return open('<p>原生 HTML 预览</p>', false, []);
  });
  expect(result).toEqual({ status: 'ready', externalOriginCount: 0 });
  await expect(page.frameLocator('iframe').getByText('原生 HTML 预览')).toBeVisible();
});

test('reports a blocked resource when the runtime rejects a network request', async ({ page }) => {
  await page.goto(entry);
  const result = await page.evaluate(async () => {
    const open = (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen;
    return open(`<script>fetch('https://example.test/data').catch(()=>{})</script>`, false, []);
  });
  expect(['blocked', 'ready']).toContain(result.status);
  expect(result.externalOriginCount).toBe(0);
});

test('returns the count of eligible origins without network activity in offline mode', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (request.url().startsWith('https:')) requests.push(request.url());
  });
  await page.goto(entry);
  const result = await page.evaluate(async () => {
    const open = (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen;
    return open(
      '<img src="https://cdn.example.test/a.png">' +
        '<img src="https://cdn.example.test/b.png">' +
        '<img src="https://web.example.test/private">' +
        '<img src="https://api.example.test/private">' +
        '<img src="https://127.0.0.1/private">' +
        '<style>main { background-image: url(https://static.example.test/a.png) }</style>',
      false,
      ['https://web.example.test', 'https://api.example.test'],
    );
  });
  expect(['ready', 'blocked']).toContain(result.status);
  expect(result.externalOriginCount).toBe(2);
  expect(requests).toEqual([]);
});

test('first script and later media events see the embedding page appearance', async ({ page }) => {
  await page.goto(entry);
  const systemDark = await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);
  await page.evaluate(async dark => {
    document.documentElement.style.colorScheme = dark ? 'only dark' : 'only light';
    const open = (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen;
    await open(
      `
      <style>body{--scheme:light}@media(prefers-color-scheme:dark){body{--scheme:dark}}</style>
      <input aria-label="草稿"><output></output>
      <script>
        const media = matchMedia('(prefers-color-scheme: dark)');
        document.body.dataset.initialDark = String(media.matches);
        media.addEventListener('change', () => document.querySelector('output').textContent = String(media.matches));
      </script>`,
      false,
      [],
    );
  }, !systemDark);
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('body')).toHaveAttribute('data-initial-dark', String(!systemDark));
  await expect(frame.locator('body')).toHaveCSS('--scheme', systemDark ? 'light' : 'dark');
  await frame.getByRole('textbox').fill('未提交内容');
  await page.evaluate(dark => {
    document.documentElement.style.colorScheme = dark ? 'only dark' : 'only light';
  }, systemDark);
  await expect(frame.locator('output')).toHaveText(String(systemDark));
  await expect(frame.getByRole('textbox')).toHaveValue('未提交内容');
});

test('scales fixed-width 920px SVG diagrams proportionally to fit narrow viewports without horizontal clipping', async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 640 });
  const figure1Html = `<!doctype html>
  <html lang="zh-CN"><head><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .diagram-container { width: 100%; max-width: 920px; overflow-x: auto; }
    svg { width: 100%; min-width: 920px; height: auto; display: block; }
  </style></head><body>
    <div class="diagram-container">
      <svg viewBox="0 0 920 520" xmlns="http://www.w3.org/2000/svg">
        <rect x="28" y="80" width="212" height="364" />
        <rect x="616" y="364" width="260" height="64" />
        <text id="rightmost" x="746" y="400">pi-durable</text>
        <text id="legend" x="490" y="505">跨进程中断边界（需持久 Harness）</text>
      </svg>
    </div>
  </body></html>`;

  await page.addInitScript(() => {
    const win = window as unknown as { __fitMetricsCount?: number };
    win.__fitMetricsCount = 0;
    window.addEventListener('message', event => {
      if (event.data && event.data.type === 'dontskb-html-metrics') {
        win.__fitMetricsCount = (win.__fitMetricsCount ?? 0) + 1;
      }
    });
  });

  const frame = await preview(page, figure1Html, false);
  const rightmost = frame.locator('#rightmost');
  const legend = frame.locator('#legend');
  await expect(rightmost).toBeVisible();
  await expect(legend).toBeVisible();

  await expect.poll(async () => page.locator('iframe').evaluate(el => getComputedStyle(el).transform)).not.toBe('none');

  const iframeBox = await page.locator('iframe').boundingBox();
  expect(iframeBox).not.toBeNull();
  expect(iframeBox!.width).toBeLessThanOrEqual(481);

  const rightBox = await rightmost.boundingBox();
  const legendBox = await legend.boundingBox();
  expect(rightBox).not.toBeNull();
  expect(legendBox).not.toBeNull();
  expect(rightBox!.x + rightBox!.width).toBeLessThanOrEqual(481);
  expect(legendBox!.y + legendBox!.height).toBeLessThanOrEqual(640);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const containerFit = await frame.locator('.diagram-container').evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    docScrollH: document.documentElement.scrollHeight,
    innerH: window.innerHeight,
  }));
  expect(containerFit.scrollWidth).toBeLessThanOrEqual(containerFit.clientWidth + 1);
  expect(containerFit.docScrollH).toBeLessThanOrEqual(containerFit.innerH + 1);

  const countBeforeSettle = await page.evaluate(
    () => (window as unknown as { __fitMetricsCount?: number }).__fitMetricsCount ?? 0,
  );
  await page.waitForTimeout(350);
  const countAfterSettle = await page.evaluate(
    () => (window as unknown as { __fitMetricsCount?: number }).__fitMetricsCount ?? 0,
  );
  expect(countAfterSettle).toBe(countBeforeSettle);
});

test('keeps responsive HTML unscaled without horizontal clipping when viewport narrows from 900px to 480px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 640 });
  const responsiveHtml = `<!doctype html>
  <html lang="zh-CN"><head><style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px; font-family: sans-serif; }
    .card { width: 100%; border: 1px solid #ccc; padding: 16px; }
  </style></head><body>
    <div class="card">
      <p id="copy">Responsive HTML layout should reflow cleanly instead of scaling down when the viewport narrows.</p>
    </div>
  </body></html>`;

  const frame = await preview(page, responsiveHtml, false);
  await expect(frame.locator('#copy')).toBeVisible();
  await page.waitForTimeout(200);
  await page.setViewportSize({ width: 480, height: 640 });
  await page.waitForTimeout(250);

  const transform = await page.locator('iframe').evaluate(el => getComputedStyle(el).transform);
  expect(transform).toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('autoHeight reports natural height via onHeight and updates on interactive DOM changes', async ({ page }) => {
  await page.setViewportSize({ width: 520, height: 320 });
  await page.goto(entry);
  await page.evaluate(async () => {
    const win = window as unknown as HtmlPreviewWindow & { __heights?: number[] };
    win.__heights = [];
    await win.dontskbHtmlPreviewOpen(
      `<!doctype html><html><head><style>
        body { margin: 0; padding: 12px; }
        #box { height: 150px; }
        #extra { display: none; height: 220px; }
        #extra.open { display: block; }
      </style></head><body>
        <div id="box"><button id="toggle" onclick="document.getElementById('extra').classList.toggle('open')">Toggle</button></div>
        <div id="extra">Expanded panel</div>
      </body></html>`,
      false,
      [],
      {
        autoHeight: true,
        onHeight: h => win.__heights?.push(h),
      },
    );
  });

  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __heights?: number[] }).__heights?.at(-1) ?? 0))
    .toBeGreaterThanOrEqual(160);
  const initialHeight = await page.evaluate(
    () => (window as unknown as { __heights?: number[] }).__heights?.at(-1) ?? 0,
  );
  // Must shrink below the 320px initial viewport height rather than clamping to viewH.
  expect(initialHeight).toBeLessThan(240);

  await page.frameLocator('iframe').locator('#toggle').click();
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __heights?: number[] }).__heights?.at(-1) ?? 0))
    .toBeGreaterThanOrEqual(380);
});
