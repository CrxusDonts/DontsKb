import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
const path = '/tests/e2e/fixtures/rich-media.html';
test('image drag commits once, keyboard width and caption remain editable', async ({ page }) => {
  await page.goto(path);
  const frame = page.locator('.image-presentation-frame');
  const handle = page.getByRole('button', { name: '拖动图片右边调整宽度' });
  await expect(page.getByRole('img', { name: '示例图片' })).toBeVisible();
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 160, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(frame).not.toHaveAttribute('style', 'width: 100%;');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(frame).toHaveAttribute('style', 'width: 100%;');
  // The fixture's focus().undo() returns focus on the next animation frame.
  await expect(page.locator('.tiptap')).toBeFocused();
  await handle.focus();
  await expect(handle).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(frame).toHaveAttribute('style', 'width: 95%;');
  await page.getByRole('button', { name: '图片设置' }).click();
  await page.getByLabel('图片替代文字').fill('更新后的图片说明');
  await expect(page.getByLabel('文档数据')).toContainText('更新后的图片说明');
});
test('columns resize with one undo, preset ratios and unwrap preserve child identities', async ({ page }) => {
  await page.goto(path);
  const divider = page.getByRole('separator', { name: '调整第 1 列宽度' });
  const box = (await divider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(divider).not.toHaveAttribute('aria-valuenow', '50');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(divider).toHaveAttribute('aria-valuenow', '50');
  await expect(page.locator('.tiptap')).toBeFocused();
  await divider.focus();
  await expect(divider).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '55');
  const select = page.getByRole('combobox', { name: '分栏比例', exact: true });
  await select.click();
  await page.getByRole('listbox').getByRole('option').last().click();
  await page.getByRole('button', { name: '取消分栏' }).click();
  await expect(page.locator('.columns-node')).toHaveCount(0);
  await expect(page.locator('[data-blockid="left-text"]')).toHaveText('左列内容');
  await expect(page.locator('[data-blockid="right-text"]')).toHaveText('右列内容');
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(page.locator('.columns-node')).toBeVisible();
});
test('375px columns stack in document order without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(path);
  const left = page.locator('[data-blockid="left-text"]');
  const right = page.locator('[data-blockid="right-text"]');
  await expect(left).toBeVisible();
  const a = (await left.boundingBox())!;
  const b = (await right.boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  expect(Math.abs(a.x - b.x)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
test('preview supports hover bridge, focus Escape and ordinary navigation', async ({ page }) => {
  await page.goto(path);
  const link = page.getByRole('link', { name: '预览目标页' });
  await link.hover();
  const card = page.getByRole('dialog', { name: '页面预览' });
  await expect(card).toBeVisible();
  await card.hover();
  await expect(card.getByText('这是安全的纯文本摘要。')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(link).toBeFocused();
  await link.click();
  await expect(page.getByLabel('打开记录')).toHaveText('00000000-0000-4000-8000-000000000001');
});
test('touch tap previews before explicit open', async ({ browser }) => {
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8080',
  });
  const page = await context.newPage();
  try {
    await page.goto(path);
    await page.getByRole('link', { name: '预览目标页' }).tap();
    const card = page.getByRole('dialog', { name: '页面预览' });
    await expect(card).toBeVisible();
    await expect(page.getByLabel('打开记录')).toBeEmpty();
    await card.getByRole('button', { name: '打开页面' }).tap();
    await expect(page.getByLabel('打开记录')).toHaveText('00000000-0000-4000-8000-000000000001');
  } finally {
    await context.close();
  }
});

test('desktop columns appear side by side and reflect selected ratios', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(path);
  const left = page.locator('[data-blockid="left-text"]');
  const right = page.locator('[data-blockid="right-text"]');
  await expect(left).toBeVisible();
  const a = (await left.boundingBox())!;
  const b = (await right.boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  await page.getByRole('combobox', { name: '分栏比例', exact: true }).click();
  await page.getByRole('option', { name: '33 : 67', exact: true }).click();
  const narrow = (await left.boundingBox())!;
  const wide = (await right.boundingBox())!;
  expect(wide.width).toBeGreaterThan(narrow.width * 1.8);
});

test('replacing an image preserves presentation and caption and is one undo step', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/rich-media.html');
  const figure = page.locator('figure[data-blockid="image-fixture"]');
  await figure.hover();
  await figure.getByRole('button', { name: '图片设置', exact: true }).click();
  await page.getByRole('button', { name: '50%', exact: true }).click();
  await page.getByRole('radio', { name: '居中', exact: true }).click();
  const before = await page.getByLabel('文档数据').textContent();
  await page
    .getByLabel('替换图片文件')
    .setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: Buffer.from('fixture bytes') });
  await expect(figure).toHaveAttribute('data-asset-id', '00000000-0000-4000-8000-000000000002');
  const after = JSON.parse((await page.getByLabel('文档数据').textContent())!);
  expect(after.content[0].attrs).toMatchObject({
    blockId: 'image-fixture',
    alt: '示例图片',
    widthPercent: 50,
    alignment: 'center',
    filename: 'replacement.png',
  });
  await page.getByRole('button', { name: '撤销测试操作' }).click();
  await expect(page.getByLabel('文档数据')).toHaveText(before!);
});

test('wide reading gives image alignment the full canvas width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  await expect(page.getByRole('img', { name: '示例图片' })).toBeVisible();
  await page.locator('main').evaluate(element => {
    element.classList.add('writing-canvas');
    element.dataset.readingWidth = 'wide';
    element.style.maxWidth = '1100px';
  });
  const figure = page.locator('figure.asset-image');
  await expect.poll(() => figure.evaluate(element => element.getBoundingClientRect().width)).toBe(1068);
});

test('failed attachment upload keeps its danger border and retry action', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  await page.route('**/api/v1/assets**', route => route.abort());
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({
      name: '07-03-upload.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('style regression'),
    });
  const upload = page.getByRole('status', { name: '附件上传状态', exact: true });
  await expect(upload.getByRole('button', { name: '重试上传', exact: true })).toBeVisible();
  const dangerColor = await page.evaluate(() => {
    const swatch = document.createElement('span');
    swatch.style.color = 'var(--kb-danger)';
    document.body.append(swatch);
    const color = getComputedStyle(swatch).color;
    swatch.remove();
    return color;
  });
  await expect(upload).toHaveCSS('border-top-color', dangerColor);
});
