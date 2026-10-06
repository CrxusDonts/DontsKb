import { createHash, randomUUID } from 'node:crypto';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';
import { enterEditMode } from './support/edit-mode';

const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const textBytes = Buffer.from('私有附件 original bytes\n', 'utf8');
const isSigned = (url: string) => new URL(url).searchParams.has('X-Amz-Signature');

async function chooseFile(page: Page, command: string, name: string, mimeType: string, buffer: Buffer) {
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await editor.locator('p').last().click();
  await editor.pressSequentially(command);
  const chooser = page.waitForEvent('filechooser');
  await editor.press('Enter');
  await (await chooser).setFiles({ name, mimeType, buffer });
}
async function downloadBytes(page: Page, button: Locator, filename: string) {
  const pending = page.waitForEvent('download');
  await button.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(filename);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks)).toEqual(textBytes);
}
async function openHistory(page: Page) {
  if (!(await page.getByRole('tab', { name: '历史' }).isVisible()))
    await page.getByRole('button', { name: '展开页面详情' }).click();
  await page.getByRole('tab', { name: '历史' }).click();
}

test('direct private assets survive editing, reload, history restore and logout with isolated S3 transport', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const observations: Array<{ method: string; omitted: boolean; hasAuthorization: boolean }> = [];
    Object.assign(window, { assetTransportObservations: observations });
    const activeBlobs = new Set<string>();
    const createObjectURL = URL.createObjectURL.bind(URL);
    const revokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      const url = createObjectURL(blob);
      activeBlobs.add(url);
      return url;
    };
    URL.revokeObjectURL = url => {
      activeBlobs.delete(url);
      revokeObjectURL(url);
    };
    Object.assign(window, { activeAssetBlobCount: () => activeBlobs.size });
    const transport = window.fetch;
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.searchParams.has('X-Amz-Signature'))
        observations.push({
          method: init?.method ?? 'GET',
          omitted: init?.credentials === 'omit',
          hasAuthorization: new Headers(init?.headers).has('authorization'),
        });
      return transport(input, init);
    };
  });
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  const config = await (await api.get('/api/v1/assets/config')).json<{ directUpload: boolean }>();
  test.skip(!config.directUpload, 'Requires dedicated S3 browser environment.');
  const run = randomUUID().slice(0, 8);
  const imageName = `像素-${run}.png`;
  const attachmentName = `原文-${run}.txt`;
  const titleA = `R2 assets A ${run}`;
  const titleB = `R2 assets B ${run}`;
  const s3Facts: Array<{
    method: string;
    authAbsent: boolean;
    cookieAbsent: boolean;
    conditionalSigned: boolean;
    contentTypeSigned: boolean;
    exactPut: boolean | null;
  }> = [];
  const apiFacts: Array<{ path: string; method: string; bearer: boolean; cookieAbsent: boolean }> = [];
  const pendingFacts: Array<Promise<void>> = [];
  let requestInspectionFailed = false;
  page.on('request', request => {
    const url = new URL(request.url());
    if (!isSigned(request.url()) && !url.pathname.startsWith('/api/v1/assets')) return;
    pendingFacts.push(
      (async () => {
        const headers = await request.allHeaders();
        if (isSigned(request.url())) {
          const signedHeaders = url.searchParams.get('X-Amz-SignedHeaders')?.split(';') ?? [];
          const body = request.postDataBuffer();
          s3Facts.push({
            method: request.method(),
            authAbsent: !headers.authorization,
            cookieAbsent: !headers.cookie,
            conditionalSigned: signedHeaders.includes('if-none-match') && headers['if-none-match'] === '*',
            contentTypeSigned: signedHeaders.includes('content-type'),
            exactPut: body === null ? null : body.equals(pngBytes) || body.equals(textBytes),
          });
        } else if (url.pathname.startsWith('/api/v1/assets')) {
          apiFacts.push({
            path: url.pathname,
            method: request.method(),
            bearer: headers.authorization?.startsWith('Bearer ') === true,
            cookieAbsent: !headers.cookie,
          });
        }
      })().catch(() => {
        requestInspectionFailed = true;
      }),
    );
  });
  await page.getByRole('button', { name: '新建文章' }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const title = page.getByRole('textbox', { name: '页面标题' });
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await title.fill(titleA);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);

  let finish!: () => void;
  const gate = new Promise<void>(resolve => {
    finish = resolve;
  });
  let intercepted = false;
  await page.route('**/api/v1/assets/uploads/*/complete', async route => {
    if (intercepted) {
      await route.continue();
      return;
    }
    intercepted = true;
    await gate;
    await route.continue();
  });
  await chooseFile(page, '/image', imageName, 'image/png', pngBytes);
  await expect.poll(() => intercepted).toBe(true);
  await expect(page.getByRole('status', { name: '图片上传状态' })).toHaveText(/上传中/);
  await expect(editor.locator('figure.asset-image')).toHaveCount(0);
  await editor.locator('p').last().click();
  await editor.pressSequentially('确认上传期间继续编辑');
  finish();
  await expect(editor.locator('figure.asset-image img')).toBeVisible();
  await page.getByRole('textbox', { name: '图片说明' }).fill('私有历史图片');
  await chooseFile(page, '/attachment', attachmentName, 'text/plain', textBytes);
  await expect(editor.getByRole('group', { name: `附件 ${attachmentName}`, exact: true })).toBeVisible();
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const saved = await (await api.get(`/api/v1/documents/${documentId}`)).json<{
    content: { content: Array<{ type: string; attrs?: { assetId?: string } }> };
  }>();
  expect(JSON.stringify(saved).includes('X-Amz-')).toBe(false);
  const imageId = saved.content.content.find(node => node.type === 'assetImage')?.attrs?.assetId;
  expect(typeof imageId === 'string').toBe(true);
  expect(saved.content.content.filter(node => ['assetImage', 'attachment'].includes(node.type))).toHaveLength(2);

  await page.reload();
  await expect(editor.locator('figure.asset-image img')).toBeVisible();
  await expect(editor).toContainText('确认上传期间继续编辑');
  expect(
    await editor.locator('figure.asset-image img').evaluate(image => ({
      width: (image as HTMLImageElement).naturalWidth,
      height: (image as HTMLImageElement).naturalHeight,
      signed: new URL((image as HTMLImageElement).src).searchParams.has('X-Amz-Signature'),
    })),
  ).toEqual({ width: 1, height: 1, signed: true });
  await downloadBytes(
    page,
    editor.getByRole('button', { name: `下载 ${attachmentName}`, exact: true }),
    attachmentName,
  );

  await openHistory(page);
  await page.getByRole('button', { name: '创建检查点' }).click();
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText(titleA);
  await enterEditMode(page);
  await title.fill(titleB);
  await editor.fill('替换当前内容');
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  await page.getByRole('list', { name: '版本记录' }).getByRole('button').filter({ hasText: titleA }).first().click();
  const preview = page.getByLabel('版本预览');
  await expect(preview.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
  await expect(preview.getByRole('img', { name: '私有历史图片' })).toBeVisible();
  await downloadBytes(
    page,
    preview.getByRole('button', { name: `下载 ${attachmentName}`, exact: true }),
    attachmentName,
  );
  await page.getByRole('button', { name: '恢复此版本' }).click();
  await page.getByRole('button', { name: '确认恢复' }).click();
  await expect(title).toHaveValue(titleA);
  await expect(editor.getByRole('img', { name: '私有历史图片' })).toBeVisible();
  await page.getByRole('button', { name: '关闭页面详情面板', exact: true }).click();
  await downloadBytes(
    page,
    editor.getByRole('button', { name: `下载 ${attachmentName}`, exact: true }),
    attachmentName,
  );

  await Promise.all(pendingFacts);
  expect(requestInspectionFailed).toBe(false);
  expect(s3Facts.filter(fact => fact.method === 'PUT')).toHaveLength(2);
  expect(s3Facts.filter(fact => fact.method === 'GET').length).toBeGreaterThanOrEqual(5);
  expect(s3Facts.every(fact => fact.authAbsent && fact.cookieAbsent)).toBe(true);
  expect(
    s3Facts
      .filter(fact => fact.method === 'PUT')
      .filter(fact => !fact.conditionalSigned || !fact.contentTypeSigned || fact.exactPut === false),
  ).toEqual([]);
  expect(apiFacts.length).toBeGreaterThan(0);
  expect(apiFacts.filter(fact => !fact.bearer || !fact.cookieAbsent)).toEqual([]);
  expect(
    await page.evaluate(() =>
      (
        window as unknown as { assetTransportObservations: Array<{ omitted: boolean; hasAuthorization: boolean }> }
      ).assetTransportObservations.every(fact => fact.omitted && !fact.hasAuthorization),
    ),
  ).toBe(true);
  const protectedMetadata = await api.get(`/api/v1/assets/${imageId}`);
  expect(protectedMetadata.ok()).toBe(true);
  const imageMetadata = await protectedMetadata.json<{ sha256: string }>();
  expect(imageMetadata.sha256).toBe(createHash('sha256').update(pngBytes).digest('hex'));
  const attachmentId = saved.content.content.find(node => node.type === 'attachment')?.attrs?.assetId;
  const attachmentMetadata = await (await api.get(`/api/v1/assets/${attachmentId}`)).json<{ sha256: string }>();
  expect(attachmentMetadata.sha256).toBe(createHash('sha256').update(textBytes).digest('hex'));
  let releaseDownload!: () => void;
  let pendingDownload = false;
  let lateDownloads = 0;
  const downloadGate = new Promise<void>(resolve => {
    releaseDownload = resolve;
  });
  page.on('download', () => {
    lateDownloads++;
  });
  await page.route(
    url => url.searchParams.has('X-Amz-Signature'),
    async route => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      pendingDownload = true;
      await downloadGate;
      await route.continue().catch(() => {}); // Logout intentionally cancels it.
    },
  );
  await editor.getByRole('button', { name: `下载 ${attachmentName}`, exact: true }).click();
  await expect.poll(() => pendingDownload).toBe(true);
  await page.getByRole('button', { name: '设置与帮助' }).click();
  await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  releaseDownload();
  await expect(page.locator('figure.asset-image img')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { activeAssetBlobCount: () => number }).activeAssetBlobCount()),
    )
    .toBe(0);
  expect(lateDownloads).toBe(0);
});

test('reacquires after an injected genuinely expired S3 signature returns a real 403', async ({ page }, testInfo) => {
  const fixturePath = process.env.E2E_EXPIRED_ASSET_GRANT_PATH;
  test.skip(fixturePath === undefined, 'Requires an isolated private expired SigV4 fixture.');
  const { readFile } = await import('node:fs/promises');
  // The fixture is private and never attached to reports. Only IDs and boolean
  // diagnostics enter assertions; the actual signature remains test-local.
  const fixture = JSON.parse(await readFile(fixturePath!, 'utf8')) as {
    assetId: string;
    url: string;
    asset: { filename: string; mimeType: string; size: number };
  };
  // The browser cancels failed response bodies. Verify the fixture's exact S3
  // expiry code through credential-free native HTTP, then observe its 403 in-browser.
  let actuallyExpired = false;
  try {
    const expiredResponse = await fetch(fixture.url, { credentials: 'omit', redirect: 'error' });
    actuallyExpired = expiredResponse.status === 403 && (await expiredResponse.text()).includes('Request has expired');
  } catch {
    throw new Error('Could not verify private expired S3 fixture.');
  }
  expect(actuallyExpired).toBe(true);
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);
  await page.getByRole('button', { name: '新建文章' }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.fill(`Expired grant ${randomUUID().slice(0, 8)}`);
  await expect(page.getByLabel('保存状态')).toHaveText(/已保存/);
  const current = await (await api.get(`/api/v1/documents/${documentId}`)).json<{ revision: number }>();
  const updated = await api.patch(`/api/v1/documents/${documentId}`, {
    data: {
      baseRevision: current.revision,
      contentSchemaVersion: 2,
      content: {
        type: 'doc',
        content: [
          {
            type: 'assetImage',
            attrs: {
              blockId: randomUUID(),
              assetId: fixture.assetId,
              filename: fixture.asset.filename,
              mimeType: fixture.asset.mimeType,
              size: fixture.asset.size,
              alt: 'Expired grant recovered',
            },
          },
        ],
      },
    },
  });
  expect(updated.ok()).toBe(true);
  let grants = 0;
  await page.route('**/api/v1/assets/access', async route => {
    const body = route.request().postDataJSON() as { assetIds: string[] };
    if (!body.assetIds.includes(fixture.assetId)) {
      await route.continue();
      return;
    }
    grants++;
    if (grants !== 1) {
      await route.continue();
      return;
    }
    // Advertise a future client expiry solely to force an actual network read
    // of an SDK-signed URL whose real S3 expiration is already in the past.
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        assets: [{ id: fixture.assetId, url: fixture.url, expiresAt: new Date(Date.now() + 300_000).toISOString() }],
      }),
    });
  });
  const denied = page.waitForResponse(response => isSigned(response.url()) && response.status() === 403);
  const recovered = page.waitForResponse(
    response => isSigned(response.url()) && response.status() === 200 && response.request().method() === 'GET',
  );
  await page.reload();
  expect((await denied).status(), 'S3 itself must reject the expired signature in the browser.').toBe(403);
  const recoveredResponse = await recovered;
  const recoveredHeaders = await recoveredResponse.request().allHeaders();
  expect(!recoveredHeaders.authorization && !recoveredHeaders.cookie).toBe(true);
  let exact = false;
  try {
    exact = (await recoveredResponse.body()).equals(pngBytes);
  } catch {
    throw new Error('Could not inspect recovered S3 bytes.');
  }
  expect(exact).toBe(true);
  await expect(page.getByRole('img', { name: 'Expired grant recovered', exact: true })).toBeVisible();
  expect(grants).toBe(2);
});
