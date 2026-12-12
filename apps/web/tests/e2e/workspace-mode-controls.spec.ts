import { expect, test } from '@playwright/test';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires the isolated Vite fixture.');
test.use({ trace: 'off' });

for (const width of [375, 768, 1024, 1440])
  for (const theme of ['light', 'dark'] as const)
    test(`${width}px ${theme} opens editable with reachable actions at 200 percent text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto('/tests/e2e/fixtures/editor-controls.html?code-reading');
      await page.locator('html').evaluate((node, value) => node.setAttribute('data-theme', value), theme);
      await enterEditMode(page);
      await expect(page.locator('.editor-slot')).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('radio', { name: /^(浏览|编辑)$/ })).toHaveCount(0);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      const trigger = page.getByRole('button', { name: '更多页面操作', exact: true });
      await trigger.click();
      const actions = page.getByRole('dialog', { name: '更多页面操作', exact: true });
      const action = (name: string) => actions.getByRole('button', { name, exact: true });
      await expect(action('历史版本')).toBeInViewport();
      await expect(action('编辑页面')).toHaveCount(0);
      if (width < 768) {
        await expect(action('撤销')).toBeInViewport();
        await expect(action('重做')).toBeInViewport();
        await expect(action('键盘快捷键')).toHaveCount(0);
      } else {
        await expect(action('键盘快捷键')).toBeInViewport();
      }
      await page.keyboard.press('Escape');
      await expect(actions).toHaveCount(0);
      await expect(trigger).toBeFocused();
      const title = page.getByRole('textbox', { name: '页面标题' });
      await title.fill('仍然可编辑');
      await title.press('Enter');
      await expect(page.getByRole('textbox', { name: '正文编辑器' })).toBeFocused();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
