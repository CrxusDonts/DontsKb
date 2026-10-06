import { expect, test } from '@playwright/test';
import { contrastRatio, expectNoHorizontalOverflow, setTextScale } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

for (const theme of ['light', 'dark']) {
  test(`Pure ${theme} form boundaries, text and focus remain distinguishable`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/component-system.html');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    for (const control of [
      page.getByRole('textbox', { name: '标题' }),
      page.getByRole('textbox', { name: '备注' }),
      page.getByRole('combobox', { name: '类型', exact: true }),
      page.getByRole('button', { name: '打开整理弹窗' }),
    ]) {
      const style = await control.evaluate(node => {
        const css = getComputedStyle(node);
        return { text: css.color, surface: css.backgroundColor, border: css.borderTopColor };
      });
      expect(contrastRatio(style.text, style.surface), 'normal control text').toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(style.border, style.surface), 'necessary control boundary').toBeGreaterThanOrEqual(3);
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await control.focus();
      const focus = await control.evaluate(node => {
        const css = getComputedStyle(node);
        return { outline: css.outlineColor, width: css.outlineWidth, surface: css.backgroundColor };
      });
      expect(parseFloat(focus.width)).toBeGreaterThanOrEqual(2);
      expect(contrastRatio(focus.outline, focus.surface), 'visible focus').toBeGreaterThanOrEqual(3);
    }
    const select = page.getByRole('combobox', { name: '类型', exact: true });
    await select.click();
    await page.getByRole('option', { name: '想法', exact: true }).click();
    await select.click();
    const selected = await page.getByRole('option', { name: '想法', exact: true }).evaluate(node => {
      const css = getComputedStyle(node);
      return { text: css.color, surface: css.backgroundColor };
    });
    expect(contrastRatio(selected.text, selected.surface)).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 900 });
    await setTextScale(page, 2);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByText('请填写标题')).toBeVisible();
  });
}

for (const preferredWidth of [null, 480]) {
  test(`Pure writing keeps default and stored navigation usable (${preferredWidth ?? 'default'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(value => {
      if (value === null) localStorage.removeItem('dontskb:page-tree-width');
      else localStorage.setItem('dontskb:page-tree-width', String(value));
    }, preferredWidth);
    await page.goto('/tests/e2e/fixtures/editor-controls.html?long-title');
    const navigation = page.getByRole('navigation', { name: '页面列表' });
    await expect.poll(async () => (await navigation.boundingBox())!.width).toBe(preferredWidth ?? 236);
    const editor = page.locator('.document-editor-content');
    await expect(editor).toBeVisible();
    expect((await editor.boundingBox())!.width).toBeGreaterThanOrEqual(320);
    expect(
      await editor.evaluate(
        node => parseFloat(getComputedStyle(node).lineHeight) / parseFloat(getComputedStyle(node).fontSize),
      ),
    ).toBeCloseTo(1.9);
    await setTextScale(page, 2);
    await expectNoHorizontalOverflow(page);
    await expect(page.getByRole('textbox', { name: '页面标题' })).toBeVisible();
  });
}

for (const theme of ['light', 'dark']) {
  test(`Pure ${theme} assistant supports 200 percent text without hiding the composer`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
    await page.evaluate(value => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const panel = page.locator('.agent-panel');
    await expect(panel).toBeVisible();
    await setTextScale(page, 2);
    expect(await panel.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(28);
    const composer = page.getByRole('textbox', { name: '给助手的问题' });
    await composer.fill('保持我的补充要求');
    await expect(composer).toBeInViewport();
    await expect(page.getByRole('button', { name: '发送', exact: true })).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    await expect(composer).toHaveValue('保持我的补充要求');
  });
}
