import { expect, test, type Locator } from '@playwright/test';
import { signInThroughUi } from './support/auth';

const pngBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const attachmentBytes = Buffer.from('DontsKb attachment round-trip\n', 'utf8');

async function expectNotToOverlap(first: Locator, second: Locator) {
  const [firstBox, secondBox] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();
  expect(
    firstBox!.x + firstBox!.width <= secondBox!.x
      || secondBox!.x + secondBox!.width <= firstBox!.x
      || firstBox!.y + firstBox!.height <= secondBox!.y
      || secondBox!.y + secondBox!.height <= firstBox!.y,
  ).toBe(true);
}

test('uploads, saves, reloads and downloads editor assets through the real stack', async ({ page }, testInfo) => {
  await signInThroughUi(page, testInfo);
  await page.getByRole('button', { name: 'Create new page' }).click();

  const longTitle = '资产上传验证：这是一个在三百七十五像素宽度下仍能完整阅读的长页面标题';
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.fill(longTitle);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);

  await page.setViewportSize({ width: 375, height: 812 });
  const saveStatus = page.getByLabel('Save status');
  const pagesButton = page.getByRole('button', { name: 'Expand pages' });
  const contextButton = page.getByRole('button', { name: 'Expand page context' });
  await expect(pagesButton).toBeVisible();
  await expect(contextButton).toBeVisible();
  await expectNotToOverlap(saveStatus, pagesButton);
  await expectNotToOverlap(saveStatus, contextButton);
  const mobileLayout = await title.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    const style = getComputedStyle(textarea);
    return {
      value: textarea.value,
      lineHeight: Number.parseFloat(style.lineHeight),
      clientHeight: textarea.clientHeight,
      scrollHeight: textarea.scrollHeight,
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });
  expect(mobileLayout.value).toBe(longTitle);
  expect(mobileLayout.clientHeight).toBeGreaterThanOrEqual(mobileLayout.lineHeight * 2);
  expect(mobileLayout.scrollHeight).toBeLessThanOrEqual(mobileLayout.clientHeight + 1);
  expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.viewportWidth);
  expect(await saveStatus.locator('span').evaluate((element) => getComputedStyle(element).whiteSpace))
    .toBe('nowrap');

  await page.setViewportSize({ width: 1280, height: 800 });
  let releaseImageUpload!: () => void;
  let markImageUploadIntercepted!: () => void;
  const imageUploadGate = new Promise<void>((resolve) => { releaseImageUpload = resolve; });
  const imageUploadIntercepted = new Promise<void>((resolve) => { markImageUploadIntercepted = resolve; });
  let gateFirstUpload = true;
  await page.route('**/api/v1/assets', async (route) => {
    if (route.request().method() !== 'POST' || !gateFirstUpload) {
      await route.continue();
      return;
    }
    gateFirstUpload = false;
    markImageUploadIntercepted();
    await imageUploadGate;
    await route.continue();
  });

  const editor = page.getByRole('textbox', { name: 'Document editor' });
  await editor.click();
  await editor.pressSequentially('/image');
  await expect(page.getByRole('option', { name: /图片/ })).toBeVisible();
  const imageChooserPromise = page.waitForEvent('filechooser');
  await editor.press('Enter');
  const imageChooser = await imageChooserPromise;
  await imageChooser.setFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: pngBytes });
  await imageUploadIntercepted;
  await expect(page.getByRole('status', { name: '图片上传状态' })).toHaveText(/上传中/);
  await editor.locator('p').last().click();
  await editor.pressSequentially('上传时仍可继续编辑');
  const loadedImage = page.waitForResponse((response) => (
    /\/api\/v1\/assets\/[0-9a-f-]{36}\/content$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'GET'
      && response.status() === 200
  ));
  releaseImageUpload();
  const image = editor.locator('figure.asset-image img');
  await expect(image).toBeVisible();
  const imageResponse = await loadedImage;
  expect(imageResponse.request().headers()['authorization']).toMatch(/^Bearer \S+$/);
  expect(imageResponse.request().headers()['cookie']).toBeUndefined();
  expect(await imageResponse.body()).toEqual(pngBytes);
  await page.getByRole('textbox', { name: '图片说明' }).fill('一像素验证图');

  await editor.locator('p').last().click();
  await editor.pressSequentially('/attachment');
  await expect(page.getByRole('option', { name: /附件/ })).toBeVisible();
  const attachmentChooserPromise = page.waitForEvent('filechooser');
  await editor.press('Enter');
  const attachmentChooser = await attachmentChooserPromise;
  await attachmentChooser.setFiles({
    name: 'round-trip.txt',
    mimeType: 'text/plain',
    buffer: attachmentBytes,
  });
  await expect(editor.getByRole('group', { name: '附件 round-trip.txt' })).toBeVisible();
  await expect(saveStatus).toHaveText(/已保存/);

  const reloadedImage = page.waitForResponse((response) => (
    /\/api\/v1\/assets\/[0-9a-f-]{36}\/content$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'GET'
      && response.status() === 200
  ));
  await page.reload();
  const reloadedImageResponse = await reloadedImage;
  expect(reloadedImageResponse.request().headers()['authorization']).toMatch(/^Bearer \S+$/);
  expect(reloadedImageResponse.request().headers()['cookie']).toBeUndefined();
  await expect(title).toHaveValue(longTitle);
  await expect(editor).toContainText('上传时仍可继续编辑');
  await expect(page.getByRole('textbox', { name: '图片说明' })).toHaveValue('一像素验证图');
  const dimensions = await image.evaluate((element) => ({
    width: (element as HTMLImageElement).naturalWidth,
    height: (element as HTMLImageElement).naturalHeight,
  }));
  expect(dimensions).toEqual({ width: 1, height: 1 });

  const downloadPromise = page.waitForEvent('download');
  const attachmentResponsePromise = page.waitForResponse((response) => (
    /\/api\/v1\/assets\/[0-9a-f-]{36}\/content$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'GET'
      && response.status() === 200
      && response.headers()['content-type']?.startsWith('text/plain') === true
  ));
  await editor.getByRole('button', { name: '下载 round-trip.txt', exact: true }).click();
  const [download, attachmentResponse] = await Promise.all([downloadPromise, attachmentResponsePromise]);
  expect(attachmentResponse.request().headers()['authorization']).toMatch(/^Bearer \S+$/);
  expect(attachmentResponse.request().headers()['cookie']).toBeUndefined();
  expect(await attachmentResponse.body()).toEqual(attachmentBytes);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks)).toEqual(attachmentBytes);
});
