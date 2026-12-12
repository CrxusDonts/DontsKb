import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Isolated editor fixture.');
const errors = new WeakMap<object, string[]>();
test.beforeEach(({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('pageerror', error => list.push(error.message));
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));
for (const width of [1600, 375]) {
  test(`alignment and folding preserve content at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    const toolbar = page.getByRole('toolbar', { name: '文字格式' });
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
    await toolbar.getByRole('button', { name: '更多格式' }).click();
    await page.getByRole('menuitem', { name: '居中对齐' }).click();
    await expect(editor.locator('p').first()).toHaveCSS('text-align', 'center');
    await expect(editor).toBeFocused();
    await editor
      .locator('p')
      .first()
      .click({ position: { x: 1, y: 5 } });
    await expect
      .poll(() =>
        editor.evaluate(
          el => (el as HTMLElement & { editor: import('@tiptap/react').Editor }).editor.state.selection.empty,
        ),
      )
      .toBe(true);
    await page.keyboard.type('/');
    await page.getByRole('option', { name: /^折叠块/ }).click();
    await expect(editor).toBeFocused();
    await page.keyboard.type('More');
    const details = editor.locator('[data-type="details"]').first();
    await expect(details.locator('summary')).toHaveText('More');
    await details.getByRole('button', { name: '展开折叠块', exact: true }).click();
    await expect(details.locator('p')).toHaveText('First paragraph');
    await expect(details.locator('p')).toHaveAttribute('data-blockid', 'first');
    await details.locator('summary').hover();
    await page.getByRole('button', { name: '块操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '取消折叠，保留内容' }).click();
    await expect(editor.locator('[data-type="details"]')).toHaveCount(0);
    await expect(editor.locator('[data-blockid="first"]')).toHaveText('First paragraph');
    await expect(editor.locator('[data-blockid="first"]')).toHaveCSS('text-align', 'center');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
test.describe('touch find actions', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 620 } });
  test('find labels empty replacements as deletions and undoes them together', async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/editor-controls.html?writing');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').first().tap();
    await page.keyboard.press('ControlOrMeta+f');
    const panel = page.getByRole('region', { name: '查找与替换' });
    await panel.getByRole('textbox', { name: '查找', exact: true }).fill('alpha');
    await expect(panel.getByRole('button', { name: '删除当前' })).toBeVisible();
    await expect(panel.getByRole('button', { name: '在此编辑' })).toBeInViewport({ ratio: 1 });
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.getByRole('button', { name: '全部删除' }).tap();
    await expect(panel).toContainText('已删除 3 处，可撤销');
    await expect(editor.locator('[data-blockid="hidden-text"]')).toHaveText(' inside');
    await panel.getByRole('button', { name: '关闭查找替换' }).tap();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor.locator('[data-blockid="search-start"]')).toHaveText('alpha alpha');
    await expect(editor.locator('[data-blockid="hidden-text"]')).toHaveText('alpha inside');
  });
});

for (const width of [1600, 375]) {
  test(`continue writing after a folded match without overwriting it at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?writing');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').first().click();
    await page.keyboard.press('ControlOrMeta+f');
    const query = page.getByRole('textbox', { name: '查找', exact: true });
    const edit = page.getByRole('button', { name: '在此编辑' });
    await query.fill('missing');
    await expect(edit).toBeDisabled();
    await query.fill('alpha');
    await query.press('Shift+Enter');
    await expect(page.getByLabel('查找结果')).toHaveText('3 / 3');
    await query.dispatchEvent('compositionstart');
    await query.press('ControlOrMeta+Enter');
    await expect(query).toBeFocused();
    await query.dispatchEvent('compositionend');
    await expect(page.getByLabel('查找结果')).toHaveText('3 / 3');
    await expect(edit).toBeInViewport();
    if (width < 640) await edit.click();
    else await query.press('ControlOrMeta+Enter');
    await expect(query).toBeHidden();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('补充');
    await expect(editor.locator('[data-blockid="hidden-text"]')).toHaveText('alpha补充 inside');
    await expect(editor.locator('[data-blockid="search-start"]')).toHaveText('alpha alpha');
  });

  test(`find opens hidden matches and replacement undo preserves the earlier edit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?writing');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').first().click();
    await page.keyboard.press('ControlOrMeta+f');
    const panel = page.getByRole('region', { name: '查找与替换' });
    await panel.getByRole('textbox', { name: '查找', exact: true }).fill('alpha');
    await expect(panel.getByLabel('查找结果')).toHaveText('1 / 3');
    await panel.getByRole('checkbox', { name: '区分大小写' }).check();
    await panel.getByRole('textbox', { name: '查找', exact: true }).fill('ALPHA');
    await expect(panel.getByLabel('查找结果')).toHaveText('无匹配结果');
    await panel.getByRole('checkbox', { name: '区分大小写' }).uncheck();
    await expect(panel.getByLabel('查找结果')).toHaveText('1 / 3');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.getByRole('button', { name: '下一处' }).click();
    await panel.getByRole('button', { name: '下一处' }).click();
    await expect(editor.locator('[data-type="details"]')).toHaveClass(/is-open/);
    await expect(editor.locator('[data-blockid="hidden-text"]')).toBeVisible();
    await panel.getByRole('textbox', { name: '替换为', exact: true }).fill('beta');
    await panel.getByRole('button', { name: '替换当前' }).click();
    await expect(editor.locator('[data-blockid="hidden-text"]')).toHaveText('beta inside');
    await panel.getByRole('button', { name: '全部替换' }).click();
    await expect(editor.locator('[data-blockid="search-start"]')).toHaveText('beta beta');
    await panel.getByRole('button', { name: '关闭查找替换' }).click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editor.locator('[data-blockid="search-start"]')).toHaveText('alpha alpha');
    await expect(editor.locator('[data-blockid="hidden-text"]')).toHaveText('beta inside');
  });
}
for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`long document search keeps focus and marks explicit navigation with ${reducedMotion} motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 720 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/tests/e2e/fixtures/editor-controls.html?outline');
    const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
    await editor.locator('p').first().click();
    await editor.press('ControlOrMeta+f');
    const panel = page.getByRole('region', { name: '查找与替换' });
    const query = panel.getByRole('textbox', { name: '查找', exact: true });
    const hit = editor.locator('.find-and-replace-result-current');
    await query.fill('章节正文');
    expect(await hit.evaluate(el => el.getAnimations().some(a => a.id === 'kb-find-arrival'))).toBe(false);
    await query.press('Shift+Enter');
    expect(await hit.evaluate(el => el.getAnimations().some(a => a.id === 'kb-find-arrival'))).toBe(
      reducedMotion === 'no-preference',
    );
    await expect(query).toBeFocused();
    await panel.getByRole('textbox', { name: '替换为' }).press('ControlOrMeta+f');
    await expect(query).toBeFocused();
    await query.press('Enter');
    await expect(panel.getByLabel('查找结果')).toHaveText('1 / 20');
    await expect(query).toBeInViewport();
    await expect(hit).toBeInViewport();
    const controls = (await panel.boundingBox())!;
    expect((await hit.boundingBox())!.y).toBeGreaterThan(controls.y + controls.height);
    await panel.getByRole('button', { name: '上一处' }).press('Enter');
    await expect(panel.getByLabel('查找结果')).toHaveText('20 / 20');
    await panel.getByRole('button', { name: '关闭查找替换' }).press('Enter');
    await expect(editor).toBeFocused();
  });
}

test('header table tools merge and split selected cells without losing text', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?table');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const toolbar = page.getByRole('group', { name: '表格操作' });
  const cells = editor.locator('th');
  await cells.first().click();
  await cells.nth(1).click({ modifiers: ['Shift'] });
  await expect(editor.locator('.selectedCell')).toHaveCount(2);
  await toolbar.getByLabel('更多表格操作').click();
  await toolbar.getByRole('button', { name: '合并单元格' }).click();
  await expect(editor.locator('th')).toHaveCount(1);
  await expect(editor.locator('th')).toContainText('Name');
  await expect(editor.locator('th')).toContainText('Value');
  await toolbar.getByLabel('更多表格操作').click();
  await toolbar.getByRole('button', { name: '拆分单元格' }).click();
  await expect(editor.locator('th')).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(editor.locator('th')).toHaveCount(1);
});

test('outline opens a folded heading without editing its content', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/e2e/fixtures/editor-controls.html?writing');
  const heading = page.locator('[data-blockid="hidden-heading"]');
  await expect(heading).toBeHidden();
  await page.getByRole('button', { name: '展开页面详情', exact: true }).click();
  await page.getByRole('tab', { name: '目录', exact: true }).click();
  await page
    .getByRole('navigation', { name: '本文目录' })
    .getByRole('button', { name: '折叠章节', exact: true })
    .click();
  await expect(heading).toBeVisible();
  await expect(heading).toHaveClass(/block-target-flash/);
});

test('read-only folded content can expand without exposing editing controls', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?writing&readonly');
  await expect(page.getByRole('group', { name: '编辑工具栏', exact: true })).toHaveCount(0);
  const body = page.locator('[data-blockid="hidden-text"]');
  await expect(body).toBeHidden();
  await page.getByRole('button', { name: '展开折叠块', exact: true }).click();
  await expect(body).toBeVisible();
  await expect(body).toHaveText('alpha inside');
  await page.getByRole('button', { name: '收起折叠块', exact: true }).click();
  await expect(body).toBeHidden();
});
