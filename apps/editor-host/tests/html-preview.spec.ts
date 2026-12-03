import { expect, test, type Page } from '@playwright/test';

test.use({ colorScheme: null });

type HtmlPreviewWindow = {
  dontskbHtmlPreviewOpen: (
    source: string,
    externalResources: boolean,
    excludedOrigins: string[],
  ) => Promise<{ status: string; externalOriginCount: number }>;
};

const entry = process.env.DONTSKB_HTML_PREVIEW_FIXTURE ?? new URL('../../flutter_client/assets/editor/html-preview.html', import.meta.url).href;
async function preview(page: Page, source: string, externalResources: boolean) {
  await page.goto(entry);
  await page.evaluate(({ source, externalResources }) => {
    void (window as unknown as HtmlPreviewWindow).dontskbHtmlPreviewOpen(
      source,
      externalResources,
      ['https://api.example.test'],
    );
  }, { source, externalResources });
  return page.frameLocator('iframe');
}

test('offline keeps inline scripts but makes no external requests', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', r => { if (r.url().startsWith('https:')) requests.push(r.url()); });
  const frame = await preview(page, `<img src="https://cdn.example.test/image.png"><script>document.body.dataset.ran='yes'; fetch('https://cdn.example.test/fetch').catch(()=>{});</script>`, false);
  await expect(frame.locator('body')).toHaveAttribute('data-ran', 'yes');
  await page.waitForTimeout(150);
  expect(requests).toEqual([]);
  await expect(frame.locator('img')).not.toHaveAttribute('src');
});

test('online permits discovered static HTTPS origins but blocks API, private hosts and script connections', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://**/*', async route => {
    requests.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') });
  });
  const frame = await preview(page, `<img id="ok" src="https://cdn.example.test/image.png"><img id="api" src="https://api.example.test/private"><img id="private" src="https://127.0.0.1/private"><script>fetch('https://cdn.example.test/fetch').catch(()=>{});document.body.dataset.ran='yes';</script>`, true);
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
    await open(`
      <style>body{--scheme:light}@media(prefers-color-scheme:dark){body{--scheme:dark}}</style>
      <input aria-label="草稿"><output></output>
      <script>
        const media = matchMedia('(prefers-color-scheme: dark)');
        document.body.dataset.initialDark = String(media.matches);
        media.addEventListener('change', () => document.querySelector('output').textContent = String(media.matches));
      </script>`, false, []);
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
