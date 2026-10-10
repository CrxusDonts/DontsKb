import { expect, test } from '@playwright/test';
import { contrastRatio, expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixtures.');

for (const theme of ['light', 'dark'] as const) {
  test(`${theme} glass keeps popup text readable and modal menus in viewport coordinates`, async ({ page }, info) => {
    await page.goto('/tests/e2e/fixtures/component-system.html');
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await page.getByRole('combobox', { name: '类型', exact: true }).click();
    const surface = page.locator('.brand-select-content');
    const colors = await surface.evaluate(node => {
      const css = getComputedStyle(node);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      const composite = (backing: string) => {
        ctx.fillStyle = backing;
        ctx.fillRect(0, 0, 1, 1);
        ctx.fillStyle = css.backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
      };
      return { text: css.color, black: composite('#000'), white: composite('#fff'), blur: css.backdropFilter };
    });
    expect(colors.blur).toContain('blur');
    expect(contrastRatio(colors.text, colors.black)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.text, colors.white)).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press('Escape');
    const opener = page.getByRole('button', { name: '打开整理弹窗' });
    await opener.focus();
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: '整理弹窗' });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
    const trigger = dialog.getByRole('combobox', { name: '弹窗类型' });
    await trigger.click();
    const menu = dialog.locator('.brand-select-content');
    await expect(menu.getByRole('option', { name: '摘录' })).toBeInViewport();
    const anchor = (await trigger.boundingBox())!;
    const bounds = (await menu.boundingBox())!;
    expect(Math.abs(bounds.x - anchor.x)).toBeLessThan(2);
    expect(bounds.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
    await page.screenshot({ path: info.outputPath(`modal-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '打开整理弹窗' })).toBeFocused();
  });

  for (const width of [320, 1440]) {
    test(`${theme} content stays opaque and stable at ${width}px`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/tests/e2e/fixtures/editor-controls.html?typography&view-mode');
      await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const editor = page.locator('.document-editor-content');
      await expect(editor).toBeVisible();
      await expect
        .poll(() => page.locator('.workspace-main').evaluate(node => getComputedStyle(node).backgroundColor))
        .toBe(theme === 'light' ? 'rgb(252, 252, 253)' : 'rgb(23, 27, 32)');
      const styles = await page.locator('.workspace-main').evaluate(node => {
        const css = getComputedStyle(node);
        return { background: css.backgroundColor, blur: css.backdropFilter };
      });
      expect(styles.background).toBe(theme === 'light' ? 'rgb(252, 252, 253)' : 'rgb(23, 27, 32)');
      expect(styles.blur).toBe('none');
      expect(await editor.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`workspace-${theme}-${width}.png`), animations: 'disabled' });
      await page.goto('/tests/e2e/fixtures/agent-chat.html?empty&long-model');
      await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeInViewport();
      expect(await page.locator('.agent-thread').evaluate(node => getComputedStyle(node).backgroundColor)).toBe(
        styles.background,
      );
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`assistant-${theme}-${width}.png`), animations: 'disabled' });
    });
  }
}

test('reduced transparency and forced colours retain a solid readable menu', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Media feature emulation uses Chromium CDP.');
  await page.goto('/tests/e2e/fixtures/component-system.html');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)).toBe(true);
  await page.getByRole('combobox', { name: '类型', exact: true }).click();
  const menu = page.locator('.brand-select-content');
  expect(await menu.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
  expect(await menu.evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.getByRole('combobox', { name: '类型', exact: true }).click();
  expect(await menu.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
  await expect(menu.getByRole('option', { name: '摘录' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: '类型', exact: true })).toBeFocused();
});
