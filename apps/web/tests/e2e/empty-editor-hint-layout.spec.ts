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
  await page.getByRole('button', { name: '加粗', exact: true }).focus();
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
