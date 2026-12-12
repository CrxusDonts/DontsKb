import { expect, test } from '@playwright/test';

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`unified search scope and capture keyboard navigation at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/tests/e2e/fixtures/ui-overlays.html');
    const trigger = page.getByRole('button', { name: '打开搜索检查' });
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: '命令面板' });
    await expect(dialog.getByRole('option')).toHaveCount(2);
    const first = dialog.getByRole('group', { name: '搜索结果' }).getByRole('option').first();
    await expect(first).toContainText('一轮对话为什么有两次 turn_end？');
    const hit = dialog.locator('[data-search-snippet] mark');
    await expect(hit).toHaveText('turn_end');
    await expect(hit).toBeInViewport({ ratio: 1 });
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' }).press('End');
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(dialog).toBeInViewport();
    if (viewport.width >= 640) {
      const preview = dialog.getByRole('complementary', { name: '结果预览' });
      await expect(preview).toContainText('一轮对话为什么有两次 turn_end？');
      await page.keyboard.press('ArrowDown');
      await expect(preview.locator('mark')).toHaveText('turn_end');
      await page.screenshot({ path: test.info().outputPath('search-preview.png') });
      await page.keyboard.press('ArrowUp');
      await expect(first).toHaveAttribute('aria-selected', 'true');
    }
    await page.screenshot({ path: test.info().outputPath(`search-${viewport.width}.png`) });
    await dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' }).press('Enter');
    await expect(page.getByRole('status', { name: '已打开页面' })).toHaveText('/captures/fixture-capture');
    await expect(dialog).toBeHidden();
    await trigger.press('Enter');
    await expect(first).toBeVisible();
    await dialog.getByRole('radio', { name: '卡片', exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText('正在搜索');
    await expect(dialog.getByRole('option')).toHaveCount(0);
    await expect(dialog.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('option')).toHaveAttribute('aria-disabled', 'false');
    const input = dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' });
    await input.focus();
    await input.press('ArrowDown');
    await expect(dialog.getByRole('option')).toHaveAttribute('aria-selected', 'true');
    await input.press('Enter');
    await expect(page.getByRole('status', { name: '已打开页面' })).toHaveText('/captures/fixture-capture');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: '打开搜索检查' })).toBeFocused();
  });
}

test('Enter operates the focused search control without opening the highlighted result', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/ui-overlays.html');
  await page.getByRole('button', { name: '打开搜索检查' }).click();
  const dialog = page.getByRole('dialog', { name: '命令面板' });
  await expect(dialog.getByRole('option')).toHaveCount(2);
  const filter = dialog.getByRole('button', { name: '筛选', exact: true });
  await filter.press('Enter');
  await expect(page.getByRole('combobox', { name: '筛选更新时间' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(filter).toBeFocused();
  const all = dialog.getByRole('radio', { name: '全部', exact: true });
  await all.press('ArrowRight');
  const documents = dialog.getByRole('radio', { name: '页面', exact: true });
  await expect(documents).toBeFocused();
  await documents.press('Enter');
  await expect(documents).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('option')).toHaveCount(1);
  const opened = page.getByLabel('已打开页面');
  await expect(opened).toHaveText('');
  await dialog.getByRole('button', { name: '就地预览' }).press('Enter');
  await expect(opened).toHaveText('preview/turn_end/event-loop');
  await page.getByRole('button', { name: '打开搜索检查' }).click();
  await dialog.getByRole('button', { name: '新建页面「turn_end」' }).press('Enter');
  await expect(opened).toHaveText('new/turn_end');
});

test('a pointer scope change keeps typing live and clearing a query preserves scope', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/ui-overlays.html');
  await page.getByRole('button', { name: '打开搜索检查' }).click();
  const dialog = page.getByRole('dialog', { name: '命令面板' });
  const input = dialog.getByRole('combobox', { name: '搜索页面、卡片或命令' });
  const captures = dialog.getByRole('radio', { name: '卡片', exact: true });
  await expect(input).toBeFocused();
  // Collapse the initial selection at its right edge. WebKit leaves it selected on End.
  await input.press('ArrowRight');
  await captures.click();
  await expect(input).toBeFocused();
  await page.keyboard.type('123');
  await expect(input).toHaveValue('turn_end123');
  const clear = dialog.getByRole('button', { name: '清空搜索词' });
  await clear.press('Enter');
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(captures).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByText('输入关键词搜索卡片')).toBeVisible();
  await page.keyboard.insertText('新想法');
  await expect(dialog.getByRole('option')).toHaveCount(1);
  await expect(dialog.getByRole('option')).toContainText('新想法');
  await clear.click();
  await expect(dialog.getByRole('option')).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(page.getByLabel('已打开页面')).toHaveText('');
});

test('touch users can clear a narrow search without hitting close', async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 320, height: 640 } });
  try {
    await page.goto('/tests/e2e/fixtures/ui-overlays.html');
    await page.getByRole('button', { name: '打开搜索检查' }).tap();
    const dialog = page.getByRole('dialog', { name: '命令面板' });
    const clear = dialog.getByRole('button', { name: '清空搜索词' });
    const close = dialog.getByRole('button', { name: '关闭', exact: true });
    await expect(clear).toHaveText('清空');
    await dialog.evaluate(async el => {
      await Promise.all(el.getAnimations().map(a => a.finished));
    });
    const a = (await clear.boundingBox())!;
    const b = (await close.boundingBox())!;
    expect(Math.min(a.width, b.width, a.height, b.height)).toBeGreaterThanOrEqual(44);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    await clear.tap({ position: { x: a.width - 2, y: a.height / 2 } });
    await expect(dialog.getByRole('combobox')).toHaveValue('');
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await close.tap();
    await expect(dialog).toHaveCount(0);
  } finally {
    await page.close();
  }
});
