import { expect, type Page, test } from '@playwright/test';

const fixture = '/tests/e2e/fixtures/html-runtime.html';
async function preview(page: Page, source: string) {
  const dialog = page.getByRole('region', { name: 'HTML 运行夹具' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('标题', { exact: true }).fill('运行隔离夹具');
  await dialog.getByLabel('HTML 代码', { exact: true }).fill(source);
  await dialog.getByRole('button', { name: '刷新预览' }).click();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  // Fake credentials belong only to this isolated fixture; no real account or server.
  await page.addInitScript(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({
        sessionId: 'html-isolation-fixture',
        refreshToken: 'fixture-refresh',
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      }),
    ),
  );
  await page.route('**/api/v1/auth/refresh', route =>
    route.fulfill({
      json: {
        tokenType: 'Bearer',
        accessToken: 'fixture-access',
        refreshToken: 'fixture-refresh',
        expiresIn: 900,
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      },
    }),
  );
  await page.route('**/api/v1/assets/config', route =>
    route.fulfill({ json: { directUpload: false, htmlExcludedOrigins: ['https://storage.fixture.test'] } }),
  );
  await page.goto(fixture);
});

test('declared CDN and inline interaction work inside opaque sandbox frames without app or storage access', async ({
  page,
}) => {
  const forbidden: string[] = [];
  const cdnRequests: string[] = [];
  const credentialFree: boolean[] = [];
  await page.route('https://cdn.fixture.test/**', async route => {
    cdnRequests.push(route.request().url());
    const headers = await route.request().allHeaders();
    credentialFree.push(!headers.authorization && !headers.cookie);
    return route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'window.fixtureCdn={loaded:true,head:document.body===null};',
    });
  });
  await page.route('**/should-not-request*', route => {
    forbidden.push(route.request().url());
    return route.abort();
  });
  const appOrigin = new URL(page.url()).origin;
  const source = `<!doctype html><html><head><script src="https://cdn.fixture.test/chart.js"></script></head><body><button onclick="this.textContent='已交互'">交互</button><script>
    document.body.dataset.cdn=window.fixtureCdn.loaded?'loaded':'missing';document.body.dataset.head=String(window.fixtureCdn.head);
    try {parent.parent.document.body.dataset.compromised='yes'} catch {document.body.dataset.parentAccess='blocked'}
    try {localStorage.setItem('html-fixture','bad')} catch {document.body.dataset.storageAccess='blocked'}
    fetch('${appOrigin}/should-not-request-connect').catch(()=>{});
    const dynamic = document.createElement('script');dynamic.src='https://dynamic.fixture.test/should-not-request-script';document.body.append(dynamic);
  </script><img src="https://storage.fixture.test/should-not-request-storage"><iframe src="${appOrigin}/should-not-request-frame"></iframe><meta http-equiv="refresh" content="0;url=${appOrigin}/should-not-request-refresh"><base href="${appOrigin}/"></body></html>`;
  const dialog = await preview(page, source);
  const outer = dialog.locator('.html-preview > iframe');
  await expect(outer).toHaveAttribute('sandbox', 'allow-scripts');
  const inner = outer.contentFrame().locator('iframe');
  await expect(inner).toHaveAttribute('sandbox', 'allow-scripts');
  const canvas = inner.contentFrame();
  await expect(canvas.locator('body')).toHaveAttribute('data-cdn', 'loaded');
  await expect(canvas.locator('body')).toHaveAttribute('data-head', 'true');
  await expect(canvas.locator('body')).toHaveAttribute('data-parent-access', 'blocked');
  await expect(canvas.locator('body')).toHaveAttribute('data-storage-access', 'blocked');
  await canvas.getByRole('button', { name: '交互', exact: true }).click();
  await expect(canvas.getByRole('button', { name: '已交互', exact: true })).toBeVisible();
  expect(cdnRequests).toEqual(['https://cdn.fixture.test/chart.js']);
  expect(credentialFree).toEqual([true]);
  expect(forbidden).toEqual([]);
  await expect(page.locator('body')).not.toHaveAttribute('data-compromised', 'yes');
  await expect(canvas.locator('base,iframe,meta[http-equiv="refresh"]')).toHaveCount(0);
});

test('runtime cannot navigate itself to HTTPS, app, data or blob documents and can be restarted', async ({ page }) => {
  const forbidden: string[] = [];
  await page.route('**/should-not-request*', route => {
    forbidden.push(route.request().url());
    return route.abort();
  });
  const appOrigin = new URL(page.url()).origin;
  const dialog = await preview(page, '<button id="navigate">导航</button>');
  const destinations = [
    `location.href='https://navigation.fixture.test/should-not-request-https'`,
    `location.href='${appOrigin}/should-not-request-app'`,
    "location.href='data:text/html,%3Ch1%3Eescaped%3C/h1%3E'",
    "location.href=URL.createObjectURL(new Blob(['escaped'],{type:'text/html'}))",
  ];
  for (const code of destinations) {
    await dialog.getByLabel('HTML 代码', { exact: true }).fill(`<button onclick="${code}">导航</button>`);
    await dialog.getByRole('button', { name: '刷新预览' }).click();
    const canvas = dialog.locator('.html-preview > iframe').contentFrame().locator('iframe').contentFrame();
    await canvas.getByRole('button', { name: '导航', exact: true }).click();
    await expect(dialog.locator('.html-preview').getByRole('status')).toContainText(/受到限制|运行出错/);
    expect(
      page.frames().every(frame => !/^(?:https:\/\/navigation\.fixture\.test|data:|blob:)/.test(frame.url())),
    ).toBe(true);
    await expect(dialog).toBeVisible();
    expect(page.url()).toBe(`${appOrigin}${fixture}`);
  }
  expect(forbidden).toEqual([]);
  await dialog
    .getByLabel('HTML 代码', { exact: true })
    .fill('<button onclick="this.textContent=\'已恢复\'">重新运行</button>');
  await dialog.getByRole('button', { name: '刷新预览' }).click();
  const canvas = dialog.locator('.html-preview > iframe').contentFrame().locator('iframe').contentFrame();
  await canvas.getByRole('button', { name: '重新运行', exact: true }).click();
  await expect(canvas.getByRole('button', { name: '已恢复', exact: true })).toBeVisible();
});

test('data SVG image payloads cannot execute scripts or load nested resources', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://nested.fixture.test/**', route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.evaluate(() => {
    const state = window as Window & { svgScriptExecuted?: boolean };
    state.svgScriptExecuted = false;
    window.addEventListener('message', event => {
      if (event.data?.type === 'html-svg-script-executed') state.svgScriptExecuted = true;
    });
  });
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg"><script>top.postMessage({type:"html-svg-script-executed"},"*")</script><image href="https://nested.fixture.test/private.svg"/></svg>';
  const dialog = await preview(
    page,
    `<img alt="SVG 图像夹具" src="data:image/svg+xml,${encodeURIComponent(svg)}"><p>安全图像</p>`,
  );
  const canvas = dialog.locator('.html-preview > iframe').contentFrame().locator('iframe').contentFrame();
  await expect(canvas.getByText('安全图像')).toBeVisible();
  await expect(canvas.getByRole('img', { name: 'SVG 图像夹具' })).toBeVisible();
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => (window as Window & { svgScriptExecuted?: boolean }).svgScriptExecuted)).toBe(false);
});

test('preview stays inactive until infrastructure exclusions are available', async ({ page }) => {
  await page.route('**/api/v1/assets/config', route =>
    route.fulfill({ status: 503, json: { message: 'unavailable' } }),
  );
  await page.reload();
  const dialog = await preview(page, '<button>不应运行</button>');
  await expect(dialog.locator('.html-preview')).toContainText('无法加载预览配置');
  await expect(dialog.locator('iframe')).toHaveCount(0);
  await expect(dialog.getByLabel('HTML 代码', { exact: true })).toHaveValue('<button>不应运行</button>');
});
