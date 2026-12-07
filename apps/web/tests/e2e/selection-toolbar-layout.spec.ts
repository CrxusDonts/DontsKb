import { expect, type Locator, type Page, test } from '@playwright/test';
import { prepareNativeClipboard } from './support/clipboard';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated editor fixtures.');
const errors = new WeakMap<object, string[]>();
test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', error => list.push(error.message));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
async function selectParagraph(page: Page, element: Locator) {
  await element.click();
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeFocused();
  await element.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect(page.getByRole('toolbar', { name: '文字格式' })).toBeVisible();
}
async function slash(page: Page, label: string) {
  await page.keyboard.type('/');
  await page.getByRole('option', { name: label, exact: false }).click();
}
for (const width of [1280, 375]) {
  test(`selection formatting preserves selection and menus fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await expect(page.getByRole('group', { name: '编辑工具栏' })).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: '编辑工具栏' })).toHaveCount(0);
    await selectParagraph(page, editor.locator('p').first());
    const toolbar = page.getByRole('toolbar', { name: '文字格式' });
    await expect
      .poll(() =>
        toolbar.evaluate(el => {
          const r = el.getBoundingClientRect();
          const main = document.querySelector<HTMLElement>('.workspace-main')?.getBoundingClientRect();
          const minLeft = main ? main.left : 0;
          const maxRight = main ? main.right : innerWidth;
          return r.x >= minLeft && r.right <= maxRight && r.x >= 0 && r.right <= innerWidth;
        }),
      )
      .toBe(true);
    await expect(editor.locator('mark')).toHaveCount(0);
    await toolbar.getByRole('button', { name: '下划线', exact: true }).click();
    await expect(editor.locator('u')).toHaveText('First paragraph');
    await toolbar.getByRole('button', { name: '文字色与高亮' }).click();
    await page.getByRole('button', { name: '文字色：蓝色' }).click();
    await expect(editor.locator('[data-text-color="#245ea8"]')).toHaveText('First paragraph');
    await toolbar.getByRole('button', { name: '文字色与高亮' }).click();
    await toolbar.getByRole('button', { name: '更多格式' }).click();
    const panel = page.getByRole('menu', { name: '更多格式' });
    await expect(panel).toBeVisible();
    await expect(toolbar).toBeVisible();
    await expect
      .poll(async () => {
        const toolbarRect = await toolbar.boundingBox();
        const menuRect = await panel.boundingBox();
        if (!toolbarRect || !menuRect) return false;
        return (
          menuRect.x >= 0 &&
          menuRect.x + menuRect.width <= width &&
          menuRect.y >= 0 &&
          menuRect.y + menuRect.height <= 900 &&
          (width < 640 || menuRect.x >= toolbarRect.x - 120) &&
          menuRect.y >= toolbarRect.y - menuRect.height - 24 &&
          menuRect.y <= toolbarRect.y + toolbarRect.height + 24
        );
      })
      .toBe(true);
    await page.getByRole('menuitem', { name: '居中对齐' }).click();
    await expect(editor.locator('p').first()).toHaveCSS('text-align', 'center');
    await toolbar.getByRole('button', { name: '添加链接' }).click();
    await page.getByRole('textbox', { name: '链接地址' }).fill('https://example.com');
    await page.getByRole('button', { name: '应用链接', exact: true }).click();
    await expect(editor.locator('a[href="https://example.com"]')).toHaveText('First paragraph');
    await toolbar.getByRole('button', { name: '更多格式' }).click();
    await page.getByRole('menuitem', { name: '清除文字格式' }).click();
    await expect(editor.locator('u, a, [data-text-color]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(toolbar).toHaveCount(0);
    await expect(editor).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
test('colored rich clipboard survives native copy into a second editor', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await selectParagraph(page, editor.locator('p').first());
  await page.getByRole('button', { name: '文字色与高亮' }).click();
  await page.getByRole('button', { name: '高亮：绿色' }).click();
  await prepareNativeClipboard(page);
  await page.keyboard.press('ControlOrMeta+c');
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  await editor.locator('p').click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(editor.locator('mark[data-color="#dcecdf"]')).toHaveText('First paragraph');
});
test('slash insertion creates columns and Draw.io blocks without losing existing text', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.locator('p').first().click();
  await page.keyboard.press('Home');
  await slash(page, '双列排版');
  await expect(editor.locator('.editor-column')).toHaveCount(2);
  await expect(editor.locator('.editor-column').first()).toContainText('First paragraph');
  await editor.locator('.editor-column').nth(1).locator('p').click();
  await page.keyboard.type('Second column');
  await editor.getByRole('button', { name: '取消分栏' }).click();
  await expect(editor.locator('.columns-node')).toHaveCount(0);
  await expect(editor).toContainText('Second column');
  await editor.locator('p').last().click();
  await slash(page, 'Draw.io 图表');
  await expect(
    editor
      .getByText('尚未创建图表', { exact: true })
      .locator('..')
      .getByRole('button', { name: '创建图表', exact: true }),
  ).toBeVisible();
});
test('advanced formatting remains keyboard reachable and can be undone and redone', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await selectParagraph(page, editor.locator('p').first());
  await page.getByRole('button', { name: '更多格式' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: '居中对齐' }).focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('p').first()).toHaveCSS('text-align', 'center');
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('p').first()).not.toHaveCSS('text-align', 'center');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(editor.locator('p').first()).toHaveCSS('text-align', 'center');
  await expect(editor.locator('p').first()).toHaveText('First paragraph');
});
test('slash Mermaid Enter inserts a Mermaid block and IME shortcuts do not open overlays', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await editor.click();
  await editor.dispatchEvent('keydown', { key: 'f', metaKey: true, keyCode: 229 });
  await expect(page.getByRole('region', { name: '查找与替换' })).toHaveCount(0);
  await page.keyboard.type('/mer');
  await expect(page.getByRole('option', { name: /Mermaid 图表/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(editor.getByRole('combobox', { name: '代码语言' })).toHaveText('Mermaid');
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

test('readonly text can be quoted without exposing formatting commands', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?readonly');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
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
  await prepareNativeClipboard(page);
  await page.getByRole('button', { name: '引用选区', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: '引用选区' }).getByRole('status')).toContainText('已复制引用');
  await expect(page.getByRole('button', { name: '更多格式' })).toHaveCount(0);
  await expect(editor.locator('p').first()).toHaveText('First paragraph');
});
