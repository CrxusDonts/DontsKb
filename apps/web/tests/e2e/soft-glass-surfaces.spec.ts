import { expect, test } from '@playwright/test';
import { contrastRatio, expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixtures.');
for (const theme of ['light', 'dark'] as const) {
  test(`${theme} glass keeps popup text readable and modal menus in viewport coordinates`, async ({ page }, info) => {
    await page.goto(`/dev/design-system?theme=${theme}`);
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await page.getByRole('button', { name: '打开菜单', exact: true }).click();
    const menu = page.getByRole('menu');
    const colors = await menu.evaluate(node => {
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
    await page.getByRole('button', { name: '打开历史版本', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
    await page.screenshot({ path: info.outputPath(`modal-${theme}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '打开历史版本', exact: true })).toBeFocused();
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
      await expect(page.locator('body')).toHaveCSS(
        'background-color',
        theme === 'light' ? 'rgb(246, 246, 244)' : 'rgb(20, 26, 34)',
      );
      expect(await page.locator('.workspace-main').evaluate(node => getComputedStyle(node).backdropFilter)).toBe(
        'none',
      );
      expect(await editor.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
      await expectNoHorizontalOverflow(page);
      await page.screenshot({ path: info.outputPath(`workspace-${theme}-${width}.png`), animations: 'disabled' });
    });
  }
}
test('dark text stays legible on the reading sheet, navigation and selected rows', async ({ page }) => {
  await page.goto('/dev/design-system?theme=dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const colors = await page.evaluate(() => {
    const sample = document.createElement('span');
    document.body.append(sample);
    const resolve = (name: string) => {
      sample.style.color = `var(--kb-${name})`;
      return getComputedStyle(sample).color;
    };
    const result = {
      body: resolve('ink'),
      secondary: resolve('ink-2'),
      hint: resolve('ink-3'),
      paper: resolve('reading-surface-solid'),
      panel: resolve('glass-solid'),
      selected: resolve('well'),
    };
    sample.remove();
    return result;
  });
  for (const surface of [colors.paper, colors.panel, colors.selected]) {
    expect(contrastRatio(colors.body, surface)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(colors.secondary, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.hint, surface)).toBeGreaterThanOrEqual(4.5);
  }
});

test('reduced transparency and forced colours retain a solid readable menu', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Media feature emulation uses Chromium CDP.');
  await page.goto('/dev/design-system?theme=light');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)).toBe(true);
  await page.getByRole('button', { name: '打开菜单', exact: true }).click();
  const menu = page.getByRole('menu');
  expect(await menu.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.getByRole('button', { name: '打开菜单', exact: true }).click();
  expect(await menu.evaluate(node => getComputedStyle(node).backdropFilter)).toBe('none');
  await expect(menu.getByRole('menuitem').first()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '打开菜单', exact: true })).toBeFocused();
});

for (const width of [375, 1280]) {
  test(`nested select closes before its modal and restores focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tests/e2e/fixtures/component-system.html');
    const opener = page.getByRole('button', { name: '打开整理弹窗' });
    await opener.focus();
    await opener.press('Enter');
    const dialog = page.getByRole('dialog', { name: '整理弹窗' });
    const trigger = dialog.getByRole('combobox', { name: '弹窗类型' });
    await trigger.click();
    const menu = page.getByRole('listbox');
    await expect(menu.getByRole('option', { name: '摘录' })).toBeInViewport();
    const bounds = (await menu.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(menu).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(opener).toBeFocused();
  });
}
