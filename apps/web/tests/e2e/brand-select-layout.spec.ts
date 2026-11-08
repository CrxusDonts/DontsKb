import { expect, test } from '@playwright/test';
test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('callout popup supports keyboard choice, escape and narrow viewport', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/editor-controls.html?blocks');
  const callout = page.getByRole('group', { name: '提示块', exact: true }).first();
  const trigger = callout.getByRole('button', { name: '提示类型' });
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: '备注', exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: '警告', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(callout).toHaveAttribute('data-callout-kind', 'warning');
  await expect(trigger).toBeFocused();
  await trigger.press('Space');
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(callout).toHaveAttribute('data-callout-kind', 'warning');
  await page.setViewportSize({ width: 375, height: 812 });
  await trigger.click();
  const box = await page.getByRole('menu', { name: '提示类型' }).boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
  expect(box!.y + box!.height).toBeLessThanOrEqual(812);
});

test('select works in the native dialog top layer and Escape dismisses only its popup', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/ui-overlays.html');
  await page.getByRole('button', { name: '打开筛选弹窗' }).click();
  const dialog = page.getByRole('dialog', { name: '筛选检查' });
  const trigger = dialog.getByRole('combobox', { name: '筛选范围' });
  await trigger.click();
  await page.getByRole('option', { name: '最近访问', exact: true }).click();
  await expect(trigger).toHaveText('最近访问');
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole('option', { name: '全部', exact: true }).click();
  await expect(trigger).toHaveText('全部');
});
