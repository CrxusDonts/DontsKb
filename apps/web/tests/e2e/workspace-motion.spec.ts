import { openDetails } from './support/shell';
import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires in-memory Vite fixtures.');
for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`tree insert/delete and reveal preserve focus with ${reducedMotion}`, async ({ page }, info) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(() => {
      const original = Element.prototype.animate;
      const motion: { frames: unknown; options: unknown }[] = [];
      Object.assign(window, { treeMotion: motion });
      Element.prototype.animate = function (frames, options) {
        if (this.classList.contains('sortable-page-row-content')) motion.push({ frames, options });
        return original.call(this, frames, options);
      };
    });
    await page.goto('/tests/e2e/fixtures/workspace-motion.html');
    await expect(page.locator('[data-page-id]')).toHaveCount(90);
    await page.getByRole('button', { name: '新增', exact: true }).click();
    await expect(page.locator('[data-page-id]')).toHaveCount(91);
    await expect(page.getByRole('textbox')).toBeFocused();
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await expect(page.locator('[data-page-id]')).toHaveCount(90);
    await expect(page.getByRole('textbox')).toBeFocused();
    const motion = await page.evaluate(
      () =>
        (
          window as unknown as {
            treeMotion: { frames: { transform: string }[]; options: { duration: number; easing: string } }[];
          }
        ).treeMotion,
    );
    if (reducedMotion === 'reduce') expect(motion).toHaveLength(0);
    else {
      expect(motion.length).toBeGreaterThan(0);
      expect(motion.length).toBeLessThan(90);
      expect(motion.every(entry => entry.options.duration === 200 && entry.options.easing === 'ease-out')).toBe(true);
      expect(motion.some(entry => entry.frames[0]!.transform.includes('-'))).toBe(true);
    }
    await page.getByRole('button', { name: '定位', exact: true }).click();
    await expect(page.locator('[data-page-id="page-89"]')).toBeInViewport();
    await expect(page.getByRole('textbox')).toBeFocused();
    await page.screenshot({ path: info.outputPath('tree-reveal.png') });
  });
  for (const width of [1600, 1100, 390]) {
    test(`details close/reopen releases layout and focus at ${width}px with ${reducedMotion}`, async ({
      page,
    }, info) => {
      await page.emulateMedia({ reducedMotion });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
      const trigger = await openDetails(page);
      const panel = page.getByRole('complementary', { name: '页面详情', exact: true });
      const close =
        width < 1180
          ? page
              .getByRole('dialog', { name: '页面详情', exact: true })
              .getByRole('button', { name: '关闭页面详情面板', exact: true })
          : panel.getByRole('button', { name: '关闭页面详情面板' });
      await expect(close).toBeVisible();
      if (width < 1180)
        expect(await panel.evaluate(el => el.closest('[role="dialog"]')!.contains(document.activeElement))).toBe(true);
      await close.click();
      await expect(panel).not.toBeVisible();
      if (width < 1180) await expect(trigger).toBeFocused();
      expect(await page.locator('.workspace-main').evaluate(el => Boolean(el.closest('[inert]')))).toBe(false);
      expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
      await openDetails(page);
      await expect(close).toBeVisible();
      await expect(panel).not.toHaveAttribute('inert');
      await page.screenshot({ path: info.outputPath('details-open.png') });
      if (width < 1180) {
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      }
    });
  }
}

test('changing reduced motion cancels the current tree and details animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/tests/e2e/fixtures/workspace-motion.html');
  await expect(page.locator('[data-page-id]')).toHaveCount(90);
  await page.getByRole('button', { name: '新增', exact: true }).evaluate(el => (el as HTMLButtonElement).click());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect
    .poll(() =>
      page.locator('.sortable-page-row-content').evaluateAll(rows => rows.flatMap(row => row.getAnimations()).length),
    )
    .toBe(0);
  await expect(page.getByRole('textbox')).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1100, height: 900 });

  await page.goto('/tests/e2e/fixtures/page-creation.html?outline');
  const open = page.getByRole('button', { name: '展开页面详情', exact: true });
  await open.click();
  const close = page
    .getByRole('dialog', { name: '页面详情', exact: true })
    .getByRole('button', { name: '关闭页面详情面板', exact: true });
  await expect(page.getByRole('dialog', { name: '页面详情', exact: true })).toContainText('页面详情');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => page.locator('.context-panel').evaluate(el => el.getAnimations().length)).toBe(0);
  await expect(page.getByRole('dialog', { name: '页面详情', exact: true })).toContainText('页面详情');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await close.evaluate(el => (el as HTMLButtonElement).click());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByRole('complementary', { name: '页面详情', exact: true })).not.toBeVisible();
  await expect(open).toBeFocused();
  expect(await page.locator('.workspace-main').evaluate(el => (el as HTMLElement).inert)).toBe(false);
});
