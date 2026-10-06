import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');

for (const empty of [false, true]) {
  test(`first browse to edit transition accepts clicks (${empty ? 'empty' : 'text'})`, async ({ page }) => {
    await page.goto(`/tests/e2e/fixtures/editor-controls.html?host&view-mode&readonly${empty ? '&empty' : ''}`);
    const editor = page.getByRole('textbox', { name: '正文编辑器' });
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    await editor.locator('p').first().click();
    await expect(editor).toBeFocused();
    await page.keyboard.insertText('focus check');
    await expect(editor).toContainText('focus check');
    await page.getByRole('button', { name: '浏览', exact: true }).click();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await editor.click({ position: { x: 80, y: 180 } });
    await expect(editor).toBeFocused();
    await expect(editor).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)');
    await page.keyboard.insertText('blank click');
    await expect(editor).toContainText('blank click');
  });
}

test('mode changes keep the page top and scrolled reading anchor clear of the header', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?host&view-mode&readonly&outline');
  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  const originalEditor = await editor.elementHandle();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('button', { name: '浏览', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 600));
  const anchor = await page.evaluate(() => {
    const bottom = document.querySelector('.workspace-topbar')!.getBoundingClientRect().bottom;
    const block = [...document.querySelectorAll<HTMLElement>('.document-editor-content [data-blockid]')].find(
      node => node.getBoundingClientRect().bottom > bottom,
    )!;
    return { id: block.dataset.blockid!, offset: block.getBoundingClientRect().top - bottom };
  });
  for (const mode of ['编辑', '浏览']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(({ id }) => {
          const bottom = document.querySelector('.workspace-topbar')!.getBoundingClientRect().bottom;
          return document.querySelector(`[data-blockid="${id}"]`)!.getBoundingClientRect().top - bottom;
        }, anchor),
      )
      .toBeCloseTo(anchor.offset, 0);
  }
  expect(await originalEditor!.evaluate(node => node === document.querySelector('[aria-label="正文编辑器"]'))).toBe(
    true,
  );
});
