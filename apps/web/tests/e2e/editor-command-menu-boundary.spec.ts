import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const width of [375, 1280]) {
  test(`slash menu flips above a bottom cursor and follows viewport changes at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 600 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').click();
    await page.keyboard.type('Body');
    for (let index = 0; index < 20; index++) await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const cursor = editor.locator('p').last();
    await cursor.evaluate(el => el.closest('main')!.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 100));
    const menu = page.getByRole('listbox', { name: '插入块', exact: true });
    await expect(menu).toBeVisible();
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!;
        const caret = (await cursor.boundingBox())!;
        return box.y >= 8 && box.y + box.height <= caret.y && box.x >= 0 && box.x + box.width <= width;
      })
      .toBe(true);
    const scrollBefore = await page.locator('main').evaluate(el => el.scrollTop);
    for (let index = 0; index < 18; index++) await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 });
    expect(await page.locator('main').evaluate(el => el.scrollTop)).toBe(scrollBefore);
    await page.setViewportSize({ width, height: 350 });
    await cursor.evaluate(el => el.closest('main')!.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 100));
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!;
        return box.y >= 8 && box.y + box.height <= 342 && box.x >= 0 && box.x + box.width <= width;
      })
      .toBe(true);
    await expect(menu.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 });
    await menu.screenshot({ path: testInfo.outputPath('slash-menu-above-cursor.png') });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(editor).toBeFocused();
    await expect(cursor).toHaveText('/');
    await page.keyboard.type('text');
    await expect(cursor).toHaveText('/text');
  });

  test(`page link menu also flips above a bottom cursor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').click();
    await page.keyboard.type('Body');
    for (let index = 0; index < 20; index++) await page.keyboard.press('Enter');
    await page.keyboard.type('[[');
    const cursor = editor.locator('p').last();
    await cursor.evaluate(el => el.closest('main')!.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 100));
    const menu = page.getByRole('listbox', { name: '链接到页面', exact: true });
    await expect(menu).toBeVisible();
    await expect
      .poll(async () => {
        const box = (await menu.boundingBox())!;
        const caret = (await cursor.boundingBox())!;
        return box.y >= 8 && box.y + box.height <= caret.y && box.x >= 0 && box.x + box.width <= width;
      })
      .toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(editor).toBeFocused();
    await expect(cursor).toHaveText('[[');
  });
}

test('slash menu opens below when there is space and Enter inserts the selected block', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const paragraph = editor.locator('p');
  await paragraph.click();
  await page.keyboard.type('/');
  const menu = page.getByRole('listbox', { name: '插入块', exact: true });
  await expect(menu).toHaveAttribute('data-placement', 'bottom-start');
  const caret = (await paragraph.boundingBox())!;
  expect((await menu.boundingBox())!.y).toBeGreaterThanOrEqual(caret.y + caret.height);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await page.keyboard.type('Heading');
  await expect(editor.locator('h1')).toHaveText('Heading');
  await expect(editor).toBeFocused();
});
