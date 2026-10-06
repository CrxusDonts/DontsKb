import { expect, test } from '@playwright/test';
import { prepareNativeClipboard } from './support/clipboard';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated editor fixtures.');
const errors = new WeakMap<object, string[]>();
test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', error => list.push(error.message));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
for (const width of [1600, 375]) {
  test(`header formatting preserves selection and menus fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    const toolbar = page.getByRole('group', { name: '编辑工具栏' });
    await editor.locator('p').first().click();
    await editor
      .locator('p')
      .first()
      .evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
      });
    // Wait until ProseMirror has observed the browser's selectionchange.
    await expect(page.getByLabel('文字格式', { exact: true })).toBeVisible();
    await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
    await toolbar.locator('summary').filter({ hasText: '更多' }).click();
    await toolbar.getByRole('button', { name: '下划线', exact: true }).click();
    await expect(editor.locator('u')).toHaveText('First paragraph');
    await toolbar.locator('summary').filter({ hasText: '更多' }).click();
    const panel = toolbar.locator('details[open] .format-menu-panel');
    await expect
      .poll(() =>
        panel.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight;
        }),
      )
      .toBe(true);
    await toolbar.getByRole('button', { name: '文字色：蓝色' }).click();
    await expect(editor.locator('[data-text-color="#245ea8"]')).toHaveText('First paragraph');
    await toolbar.getByRole('button', { name: '添加或编辑链接' }).click();
    await page.getByRole('textbox', { name: '链接地址' }).fill('https://example.com');
    await page.getByRole('button', { name: '应用链接', exact: true }).click();
    await expect(editor.locator('a[href="https://example.com"]')).toHaveText('First paragraph');
    await toolbar.locator('summary').filter({ hasText: '更多' }).click();
    await toolbar.getByRole('button', { name: '清除文字格式' }).click();
    await expect(editor.locator('u, a, [data-text-color]')).toHaveCount(0);
    await toolbar.locator('summary').filter({ hasText: '更多' }).click();
    await toolbar.getByRole('button', { name: '收起编辑工具栏' }).click();
    await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
    await expect(toolbar.getByRole('button', { name: '加粗', exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
test('colored rich clipboard survives native copy into a second editor', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
  await editor.locator('p').first().click();
  await editor
    .locator('p')
    .first()
    .evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
  await toolbar.locator('summary').filter({ hasText: '更多' }).click();
  await toolbar.getByRole('button', { name: '高亮：绿色' }).click();
  await prepareNativeClipboard(page);
  await page.keyboard.press('ControlOrMeta+c');
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  await editor.locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('mark[data-color="#dcecdf"]')).toHaveText('First paragraph');
});
test('header stays above long content and insert actions remain available', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?mermaid');
  await page.evaluate(() => window.scrollTo(0, 600));
  const header = page.locator('.workspace-topbar');
  await expect.poll(() => header.evaluate(el => Math.round(el.getBoundingClientRect().top))).toBe(0);
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
  await toolbar.locator('summary').filter({ hasText: '插入' }).click();
  await expect(toolbar.getByRole('button', { name: '插入 Mermaid' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toolbar.locator('details[open]')).toHaveCount(0);
});

test('outline navigation accounts for the sticky editing header', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
  await page.getByRole('tab', { name: '目录', exact: true }).click();
  await page.getByRole('navigation', { name: '本文目录' }).getByRole('button', { name: '章节 8' }).click();
  const heading = page.getByRole('textbox', { name: '正文编辑器', exact: true }).locator('h2').nth(7);
  await expect
    .poll(async () => {
      const target = await heading.boundingBox();
      const header = await page.locator('.workspace-topbar').boundingBox();
      return (
        target !== null && header !== null && target.y >= header.y + header.height && target.y + target.height <= 900
      );
    })
    .toBe(true);
});

test('insert menu creates columns and Draw.io blocks without losing existing text', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
  await editor.locator('p').first().click();
  await toolbar.locator('summary').filter({ hasText: '插入' }).click();
  await toolbar.getByRole('button', { name: '双列排版', exact: true }).click();
  await expect(editor.locator('.editor-column')).toHaveCount(2);
  await expect(editor.locator('.editor-column').first()).toContainText('First paragraph');
  await editor.locator('.editor-column').nth(1).locator('p').click();
  await page.keyboard.type('Second column');
  await expect(editor.locator('.editor-column').nth(1)).toContainText('Second column');
  await editor.getByRole('button', { name: '取消分栏' }).click();
  await expect(editor.locator('.columns-node')).toHaveCount(0);
  await expect(editor).toContainText('Second column');
  await editor.locator('p').last().click();
  await toolbar.locator('summary').filter({ hasText: '插入' }).click();
  await toolbar.getByRole('button', { name: 'Draw.io 图表', exact: true }).click();
  await expect(editor.getByRole('button', { name: '创建图表' })).toBeVisible();
});

for (const width of [1600, 375]) {
  test(`compact toolbar stays one row and reserves its browse height at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?host&view-mode&readonly');
    const host = page.locator('.editor-toolbar-host');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect.poll(() => host.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBe(44);
    const before = await editor.boundingBox();
    if (width < 720) {
      await page.getByLabel('更多页面操作', { exact: true }).click();
      await page.getByRole('button', { name: '编辑页面', exact: true }).click();
    } else {
      await page.getByRole('button', { name: '编辑', exact: true }).click();
    }
    const toolbar = page.getByRole('group', { name: '编辑工具栏' });
    await expect(toolbar).toBeVisible();
    const reveal = toolbar.getByRole('button', { name: '展开编辑工具栏' });
    await expect(reveal).toBeVisible();
    await expect(toolbar.getByRole('button', { name: '加粗', exact: true })).toHaveCount(0);
    await expect.poll(async () => (await editor.boundingBox())?.y).toBe(before?.y);
    await page.screenshot({ path: testInfo.outputPath(`toolbar-${width}-collapsed.png`) });
    await reveal.focus();
    await page.keyboard.press('Enter');
    await expect(toolbar.getByRole('button', { name: '加粗', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`toolbar-${width}-expanded.png`) });
    await expect.poll(() => host.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBe(44);
    await expect.poll(() => toolbar.evaluate(el => getComputedStyle(el).flexWrap)).toBe('nowrap');
    await expect.poll(async () => (await editor.boundingBox())?.y).toBe(before?.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('advanced formatting remains keyboard reachable and can be undone', async ({ page, browserName }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const toolbar = page.getByRole('group', { name: '编辑工具栏' });
  await toolbar.getByRole('button', { name: '展开编辑工具栏' }).click();
  await editor.locator('p').first().click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const more = toolbar.locator('summary').filter({ hasText: '更多' });
  await more.focus();
  await page.keyboard.press('Enter');
  const align = toolbar.getByRole('button', { name: '居中对齐', exact: true });
  // macOS WebKit's default Tab skips buttons; Option-Tab includes all controls.
  const nextControl = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (let index = 0; index < 30 && !(await align.evaluate(el => el === document.activeElement)); index++) {
    await page.keyboard.press(nextControl);
  }
  await expect(align).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor.locator('p').first()).toHaveCSS('text-align', 'center');
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('p').first()).not.toHaveCSS('text-align', 'center');
  await expect(editor.locator('p').first()).toHaveText('First paragraph');
});
