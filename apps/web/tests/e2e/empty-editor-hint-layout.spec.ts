import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Isolated empty editor fixture.');

test('blank hints rotate only while idle, freeze during focus and composition, and leave typing intact', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const paragraph = editor.locator('p');
  const visibleHint = () => paragraph.evaluate(el => getComputedStyle(el, '::before').content);
  await expect.poll(visibleHint).toContain('输入 /');
  await page.clock.fastForward(8_000);
  await expect.poll(visibleHint).toContain('输入 [[');
  await paragraph.click();
  const focusedHint = await visibleHint();
  await page.clock.fastForward(16_000);
  expect(await visibleHint()).toBe(focusedHint);
  await editor.dispatchEvent('compositionstart');
  await page.getByRole('button', { name: '更多页面操作', exact: true }).focus();
  await page.clock.fastForward(16_000);
  expect(await visibleHint()).toBe(focusedHint);
  await editor.dispatchEvent('compositionend');
  await page.clock.fastForward(8_000);
  await expect.poll(visibleHint).toContain('输入 /');
  await paragraph.click();
  await page.keyboard.type('Start writing');
  await page.clock.fastForward(16_000);
  await expect(paragraph).toHaveText('Start writing');
  await expect(paragraph).not.toHaveClass(/is-empty/);
  await expect(editor).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(paragraph).toHaveText('');
});

test('reduced motion keeps both core hints static and browsing has no placeholder', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const paragraph = editor.locator('p');
  const visibleHint = () => paragraph.evaluate(el => getComputedStyle(el, '::before').content);
  await expect.poll(visibleHint).toContain('输入 /');
  await expect.poll(visibleHint).toContain('输入 [[');
  const initial = await visibleHint();
  await page.clock.fastForward(32_000);
  expect(await visibleHint()).toBe(initial);
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty&readonly');
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await expect(editor.locator('[data-placeholder]')).toHaveCount(0);
});

test('consecutive empty paragraphs show a hint only at the current text cursor', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?empty');
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('.editor-slot')).toHaveAttribute('aria-busy', 'false');
  await editor.locator('p').click();
  await expect(editor).toBeFocused();
  await page.keyboard.type('Body');
  await expect(editor.locator('p')).toHaveText('Body');
  await page.keyboard.press('Enter');
  await expect(editor.locator('p')).toHaveCount(2);
  await page.keyboard.press('Enter');
  await expect(editor.locator('p')).toHaveCount(3);
  await expect(editor.locator('p[data-placeholder]')).toHaveCount(1);
  await expect(editor.locator('p').last()).toHaveAttribute('data-placeholder', '输入 / 打开命令菜单…');
  await page.keyboard.press('ArrowLeft');
  await expect(editor.locator('p[data-placeholder]')).toHaveCount(1);
  await expect(editor.locator('p').nth(1)).toHaveAttribute('data-placeholder', '输入 / 打开命令菜单…');
  await page.keyboard.type('Next');
  await expect(editor.locator('p[data-placeholder]')).toHaveCount(0);
  await expect(editor.locator('p').nth(1)).toHaveText('Next');
  await expect(editor.locator('p').last()).toHaveText('');
});
