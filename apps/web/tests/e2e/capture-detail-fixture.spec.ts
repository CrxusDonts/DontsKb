import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires in-memory Vite fixture');
for (const scenario of [
  { name: 'desktop-light', width: 1280, theme: 'light', reducedMotion: 'no-preference' },
  { name: 'sheet-dark', width: 1024, theme: 'dark', reducedMotion: 'no-preference' },
  { name: 'phone-reduced', width: 375, theme: 'light', reducedMotion: 'reduce' },
] as const) {
  test(`reading, editing and closing ${scenario.name}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: scenario.width, height: 850 });
    await page.emulateMedia({ reducedMotion: scenario.reducedMotion });
    await page.goto('/tests/e2e/fixtures/capture-detail.html');
    await page.evaluate(theme => (document.documentElement.dataset.theme = theme), scenario.theme);
    const open = page.getByRole('button', { name: '打开想法详情' });
    await open.click();
    const detail = page.getByRole('region', { name: '卡片详情' });
    await expect(detail.getByRole('heading', { name: '关于锚定效应' })).toBeVisible();
    await expect(detail.getByText('人在估计数值时会受到先前信息的影响。', { exact: true })).toHaveCount(1);
    await expect(detail.getByRole('textbox', { name: '我的备注' })).toHaveCount(0);
    const animation = await detail.evaluate(node => getComputedStyle(node.parentElement!).animationName);
    expect(animation).toBe(scenario.reducedMotion === 'reduce' ? 'none' : 'kb-overlay-in');
    await detail.getByRole('button', { name: '添加备注' }).click();
    const note = detail.getByRole('textbox', { name: '我的备注' });
    await expect(note).toBeFocused();
    await note.fill('还没有决定的想法');
    await page.keyboard.press('Escape');
    const confirmation = page.getByRole('dialog', { name: '卡片修改尚未保存' });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: '继续编辑' }).click();
    await expect(note).toHaveValue('还没有决定的想法');
    await detail.getByRole('button', { name: '取消修改' }).click();
    await expect(note).toHaveCount(0);
    await expect(page.getByRole('button', { name: '编辑标题和备注' })).toBeFocused();
    await detail.getByRole('button', { name: '添加备注' }).click();
    await note.fill('可以与心理学文章关联。');
    const save = detail.getByRole('button', { name: '保存修改' });
    await save.click();
    await expect(save).toHaveAttribute('aria-busy', 'true');
    await expect(note).toHaveCount(0);
    await expect(detail.locator('p').filter({ hasText: /^可以与心理学文章关联。$/ })).toBeVisible();
    await page.screenshot({
      path: process.env.DONTS_TEST_EVIDENCE
        ? join(process.env.DONTS_TEST_EVIDENCE, `${scenario.name}.png`)
        : info.outputPath('detail.png'),
    });
    await detail.getByRole('button', { name: '更多操作' }).click();
    await expect(page.getByRole('menuitem', { name: '关联已有页面' })).toBeVisible();
    await page.getByRole('menuitem', { name: '追加到…' }).click();
    await expect(page.getByRole('button', { name: '更多操作' })).toBeFocused();
    await page.getByRole('button', { name: scenario.width < 768 ? '返回收集箱' : '关闭详情', exact: true }).click();
    await expect(detail).toHaveCount(0);
    await expect(open).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('save failure keeps the compact editor and draft available for retry', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/tests/e2e/fixtures/capture-detail.html?save-error');
  await page.getByRole('button', { name: '打开想法详情' }).click();
  await page.getByRole('button', { name: '添加备注' }).click();
  const note = page.getByRole('textbox', { name: '我的备注' });
  await note.fill('保存失败也应保留');
  await page.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('alert')).toContainText('暂时无法保存');
  await expect(note).toHaveValue('保存失败也应保留');
  await expect(page.getByRole('button', { name: '保存修改' })).toBeEnabled();
});
