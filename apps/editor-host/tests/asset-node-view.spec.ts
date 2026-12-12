import { expect, test, type Page } from '@playwright/test';
const entry =
  process.env.DONTSKB_EDITOR_FIXTURE ?? new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;
const assetId = 'a32589b3-1d3b-49e5-bd91-81df6c310da4';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQmLjtPwAEwwJvTUevYAAAAABJRU5ErkJggg==';
async function open(page: Page, readOnly = false, mime = 'image/png', failures: Array<'missing' | 'invalid'> = []) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'webkit', {
      configurable: true,
      value: {
        messageHandlers: {
          editor: {
            postMessage: (raw: string) => {
              document.dispatchEvent(new CustomEvent('asset-test', { detail: raw }));
            },
          },
        },
      },
    });
  });
  await page.goto(entry);
  await page.evaluate(
    ({ assetId, png, readOnly, mime, failures }) => {
      document.addEventListener('asset-test', event => {
        const message = JSON.parse((event as CustomEvent<string>).detail);
        const root = document.documentElement;
        const messages = JSON.parse(root.dataset.messages || '[]');
        messages.push(message);
        root.dataset.messages = JSON.stringify(messages);
        if (message.type === 'assetRead') {
          const failure = failures.shift();
          const bytes = failure === 'missing' ? undefined : failure === 'invalid' ? 'bm90IGEgcG5n' : png;
          window.dontskbReceive({ type: 'asset', session: 'test', requestId: message.requestId, bytes });
        }
      });
      window.dontskbReceive({
        type: 'open',
        session: 'test',
        readOnly,
        content: {
          type: 'doc',
          content: [
            {
              type: 'assetImage',
              attrs: {
                blockId: 'image1',
                assetId,
                filename: '图.png',
                mimeType: mime,
                size: 2000,
                alt: null,
                widthPercent: 100,
                alignment: 'left',
                blockHeight: null,
              },
            },
            {
              type: 'attachment',
              attrs: {
                blockId: 'file1',
                assetId,
                filename: '文档.pdf',
                mimeType: 'application/pdf',
                size: 9000,
                alt: null,
              },
            },
            { type: 'paragraph', attrs: { blockId: 'p1' } },
          ],
        },
      });
    },
    { assetId, png, readOnly, mime, failures },
  );
}
async function snapshot(page: Page) {
  return page.evaluate(() => {
    window.dontskbReceive({ type: 'snapshot', session: 'test', requestId: 77 });
    return JSON.parse(document.documentElement.dataset.messages!)
      .filter((m: { type: string }) => m.type === 'snapshot')
      .at(-1).content.content[0].attrs;
  });
}
test('protected image controls persist presentation and alt with undo, and zoom stays local', async ({ page }) => {
  await open(page);
  await expect(page.locator('.native-asset-image img')).toBeVisible();
  await page.getByLabel('图片宽度百分比').fill('55');
  await page.getByLabel('图片宽度百分比').press('Tab');
  await expect(page.locator('.native-asset-controls select')).toHaveCount(0);
  await page.getByRole('combobox', { name: '图片对齐' }).click();
  await page.getByRole('listbox', { name: '图片对齐' }).getByRole('option', { name: '居中', exact: true }).click();
  await page.getByLabel('图片块高度').fill('320');
  await page.getByLabel('图片块高度').press('Tab');
  await page.getByLabel('图片替代文字').fill('示意图');
  await page.getByLabel('图片替代文字').press('Tab');
  expect(await snapshot(page)).toMatchObject({
    blockId: 'image1',
    assetId,
    widthPercent: 55,
    alignment: 'center',
    blockHeight: 320,
    alt: '示意图',
  });
  await page.getByRole('button', { name: '放大查看图片' }).click();
  await expect(page.getByRole('dialog', { name: '图片预览' }).locator('img')).toBeVisible();
  await page.getByRole('button', { name: '关闭图片预览' }).click();
  await page.locator('.ProseMirror p').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect((await snapshot(page)).alt).toBeNull();
});
test('protected image can retry missing bytes and a failed decode without changing the document', async ({ page }) => {
  await open(page, true, 'image/png', ['missing', 'invalid']);
  const preview = page.locator('.native-asset-image-viewport');
  const failed = preview.getByRole('alert');
  const retry = preview.getByRole('button', { name: '重试加载图片', exact: true });
  const before = await snapshot(page);
  await expect(failed).toContainText('图片暂时无法加载');
  await retry.click();
  await expect(failed).toContainText('图片无法解码');
  await retry.click();
  const image = preview.getByRole('img', { name: '图.png', exact: true });
  await expect(image).toHaveJSProperty('naturalWidth', 1);
  await expect(failed).toHaveCount(0);
  const reads = await page.evaluate(() =>
    JSON.parse(document.documentElement.dataset.messages!).filter(
      (message: { type: string }) => message.type === 'assetRead',
    ),
  );
  expect(reads.map((message: { assetId: string }) => message.assetId)).toEqual([assetId, assetId, assetId]);
  expect(new Set(reads.map((message: { requestId: number }) => message.requestId)).size).toBe(3);
  expect(await snapshot(page)).toEqual(before);
});
test('attachment downloads through the native bridge and readonly retains zoom and download', async ({ page }) => {
  await open(page, true);
  await expect(page.getByLabel('图片尺寸与对齐')).toBeHidden();
  await page.getByRole('button', { name: '放大查看图片' }).click();
  await expect(page.getByRole('dialog', { name: '图片预览' })).toBeVisible();
  await page.getByRole('button', { name: '关闭图片预览' }).click();
  await page.getByRole('button', { name: '下载 文档.pdf' }).click();
  const messages = await page.evaluate(() => JSON.parse(document.documentElement.dataset.messages!));
  expect(messages.find((m: { type: string }) => m.type === 'assetDownload')).toMatchObject({
    assetId,
    filename: '文档.pdf',
  });
});

test('AVIF images use the protected asset bridge', async ({ page }) => {
  await open(page, false, 'image/avif');
  await expect
    .poll(async () =>
      page.evaluate(() =>
        JSON.parse(document.documentElement.dataset.messages || '[]').some(
          (m: { type: string }) => m.type === 'assetRead',
        ),
      ),
    )
    .toBe(true);
});

test('dragging image edges and corner previews locally and commits one undo step', async ({ page }) => {
  await open(page);
  const figure = page.locator('.native-asset-image');
  const width = (await figure.boundingBox())!.width;
  const right = page.getByRole('button', { name: '拖动图片右边调整宽度' });
  const point = (await right.boundingBox())!;
  const x = point.x + point.width / 2;
  const y = point.y + point.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - width / 4, y, { steps: 4 });
  await expect(figure.locator('output')).toContainText('块');
  expect((await snapshot(page)).widthPercent).toBe(100);
  await page.mouse.up();
  expect((await snapshot(page)).widthPercent).toBe(75);

  const corner = page.getByRole('button', { name: '拖动调整图片块尺寸' });
  const cornerPoint = (await corner.boundingBox())!;
  const cx = cornerPoint.x + cornerPoint.width / 2;
  const cy = cornerPoint.y + cornerPoint.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - width / 4, cy + 160, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await snapshot(page)).toMatchObject({ widthPercent: 75, blockHeight: null });

  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - width / 4, cy + 160, { steps: 4 });
  await page.mouse.up();
  const resized = await snapshot(page);
  expect(resized.widthPercent).toBe(50);
  expect(resized.blockHeight).toBeGreaterThanOrEqual(200);
  await page.locator('.ProseMirror p').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await snapshot(page)).toMatchObject({ widthPercent: 75, blockHeight: null });

  const height = page.getByRole('button', { name: '拖动调整图片高度' });
  await height.focus();
  await page.keyboard.press('ArrowDown');
  expect((await snapshot(page)).blockHeight).toBe(160);
});

test('replacing an image preserves block identity and presentation across acknowledged retries', async ({ page }) => {
  await open(page);
  await page.getByLabel('图片宽度百分比').fill('65');
  await page.getByLabel('图片宽度百分比').press('Tab');
  await expect(page.locator('.native-asset-controls select')).toHaveCount(0);
  await page.getByRole('combobox', { name: '图片对齐' }).click();
  await page.getByRole('listbox', { name: '图片对齐' }).getByRole('option', { name: '居中', exact: true }).click();
  await page.getByLabel('图片块高度').fill('300');
  await page.getByLabel('图片块高度').press('Tab');
  await page.getByLabel('图片替代文字').fill('已有替代文字');
  await page.getByLabel('图片替代文字').press('Tab');

  await page.getByRole('button', { name: '替换图片' }).click();
  const request = await page.evaluate(() =>
    JSON.parse(document.documentElement.dataset.messages!).find(
      (message: { type: string }) => message.type === 'assetTransferStart',
    ),
  );
  expect(request).toMatchObject({ source: 'picker', kind: 'image' });
  expect((await snapshot(page)).assetId).toBe(assetId);
  await page.evaluate(
    requestId =>
      window.dontskbReceive({
        type: 'assetTransferFailed',
        session: 'test',
        requestId,
      }),
    request.requestId,
  );
  await page.getByRole('button', { name: '重试上传' }).click();
  expect(
    await page.evaluate(
      id =>
        JSON.parse(document.documentElement.dataset.messages!).some(
          (message: { type: string; requestId: number }) =>
            message.type === 'assetTransferRetry' && message.requestId === id,
        ),
      request.requestId,
    ),
  ).toBe(true);
  expect((await snapshot(page)).assetId).toBe(assetId);
  const replacement = '3dcc2896-fc50-40af-9d78-c2598530bc23';
  const insert = {
    type: 'insertTransferredAsset',
    session: 'test',
    requestId: request.requestId,
    assetId: replacement,
    mimeType: 'image/png',
    filename: '替换.png',
    size: 200,
    image: true,
  };
  for (let attempt = 0; attempt < 2; attempt++) await page.evaluate(message => window.dontskbReceive(message), insert);
  await expect(page.locator('.native-asset-image')).toHaveCount(1);
  expect(await snapshot(page)).toMatchObject({
    blockId: 'image1',
    assetId: replacement,
    filename: '替换.png',
    widthPercent: 65,
    alignment: 'center',
    blockHeight: 300,
    alt: '已有替代文字',
  });
  await page.locator('.ProseMirror p').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await snapshot(page)).toMatchObject({ assetId, widthPercent: 65, blockHeight: 300, alt: '已有替代文字' });
});

test('read-only images omit editing actions', async ({ page }) => {
  await open(page, true);
  await expect(page.getByRole('button', { name: '替换图片' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '拖动调整图片块尺寸' })).toHaveCount(0);
});

test('replacement follows the original image block when it moves before upload returns', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '替换图片' }).click();
  const requestId = await page.evaluate(
    () =>
      JSON.parse(document.documentElement.dataset.messages!).find(
        (message: { type: string }) => message.type === 'assetTransferStart',
      ).requestId,
  );
  const body = page.locator('.ProseMirror');
  await body.locator('.native-asset-image-viewport').click();
  await page.getByRole('button', { name: '块操作' }).click();
  await page.getByRole('button', { name: '下移块' }).click();
  await expect
    .poll(() =>
      body.locator('[data-blockid]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-blockid'))),
    )
    .toEqual(['file1', 'image1', 'p1']);

  const replacement = '3dcc2896-fc50-40af-9d78-c2598530bc23';
  await page.evaluate(
    ({ requestId, replacement }) =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'test',
        requestId,
        assetId: replacement,
        mimeType: 'image/png',
        filename: '移动后的替换.png',
        size: 200,
        image: true,
      }),
    { requestId, replacement },
  );
  await expect(body.locator('.native-asset-image')).toHaveAttribute('data-asset-id', replacement);
  await expect
    .poll(() =>
      body.locator('[data-blockid]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-blockid'))),
    )
    .toEqual(['file1', 'image1', 'p1']);
});

test('deleting an image cancels replacement and rejects late upload replies', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '替换图片' }).click();
  const requestId = await page.evaluate(
    () =>
      JSON.parse(document.documentElement.dataset.messages!).find(
        (message: { type: string }) => message.type === 'assetTransferStart',
      ).requestId,
  );
  const body = page.locator('.ProseMirror');
  await body.locator('.native-asset-image-viewport').click();
  await page.getByRole('button', { name: '块操作' }).click();
  await page.getByRole('button', { name: '删除块' }).click();
  await expect(body.locator('.native-asset-image')).toHaveCount(0);
  expect(
    await page.evaluate(
      id =>
        JSON.parse(document.documentElement.dataset.messages!).some(
          (message: { type: string; requestId: number }) =>
            message.type === 'assetTransferCancel' && message.requestId === id,
        ),
      requestId,
    ),
  ).toBe(true);

  await page.evaluate(
    requestId =>
      window.dontskbReceive({
        type: 'insertTransferredAsset',
        session: 'test',
        requestId,
        assetId: '3dcc2896-fc50-40af-9d78-c2598530bc23',
        mimeType: 'image/png',
        filename: '失效替换.png',
        size: 200,
        image: true,
      }),
    requestId,
  );
  await expect(body.locator('.native-asset-image')).toHaveCount(0);
  await expect(body.locator('.native-attachment')).toHaveCount(1);
});

test('right alignment anchors resizing to the right and freezing cancels a gesture', async ({ page }) => {
  await open(page);
  await page.getByRole('combobox', { name: '图片对齐' }).click();
  await page.getByRole('listbox', { name: '图片对齐' }).getByRole('option', { name: '右对齐', exact: true }).click();
  await expect(page.getByRole('button', { name: '拖动图片右边调整宽度' })).toHaveCount(0);
  const figure = page.locator('.native-asset-image');
  const frame = figure.locator('.native-asset-image-frame');
  const width = (await figure.boundingBox())!.width;
  const left = page.getByRole('button', { name: '拖动图片左边调整宽度' });
  const point = (await left.boundingBox())!;
  const x = point.x + point.width / 2;
  const y = point.y + point.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width / 4, y, { steps: 3 });
  expect(await frame.evaluate(el => (el as HTMLElement).style.width)).toBe('75%');
  await page.evaluate(() => window.dontskbReceive({ type: 'snapshot', session: 'test', requestId: 72, freeze: true }));
  await expect(left).toHaveCount(0);
  await expect(figure.locator('output')).toBeHidden();
  await page.mouse.up();
  expect(await snapshot(page)).toMatchObject({ widthPercent: 100, alignment: 'right' });
  await page.evaluate(() => window.dontskbReceive({ type: 'resume', session: 'test' }));
  await expect(left).toBeVisible();
});
