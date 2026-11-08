import { expect, test } from '@playwright/test';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });
test('an unknown confirmation freezes every exit and retries the same preview in the browser fixture', async ({
  page,
}) => {
  await page.goto('/tests/e2e/fixtures/capture-batch.html');
  await page.getByRole('button', { name: '整理测试材料' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '生成预览' }).click();
  await dialog.getByRole('button', { name: '确认生成页面' }).click();
  await expect(dialog.getByRole('button', { name: '重试同一预览' })).toBeEnabled();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog.getByText('正在处理，请稍候')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(dialog).toBeVisible();
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  const bar = page.getByRole('group', { name: '批量整理操作' });
  for (const button of await bar.getByRole('button').all()) await expect(button).toBeDisabled();
  await dialog.getByRole('button', { name: '重试同一预览' }).click();
  await expect(dialog.getByRole('link', { name: '打开页面' })).toBeVisible();
  const requests = JSON.parse((await page.getByLabel('确认请求记录').textContent()) || '[]');
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0].digest).toBe('fixture-digest');
});

test('native discard confirmation cancels once and accepts without reopening', async ({ page }) => {
  page.setDefaultTimeout(5000);
  await page.goto('/tests/e2e/fixtures/capture-batch.html');
  await page.getByRole('button', { name: '整理测试材料' }).click();
  const dialog = page.getByRole('dialog', { name: '整理材料', exact: true });
  await dialog.getByRole('textbox', { name: '整理页面标题' }).fill('未提交的标题');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '整理设置尚未保存', exact: true });
  await confirmation.getByRole('button', { name: '继续整理' }).click();
  await expect(confirmation).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await confirmation.getByRole('button', { name: '放弃并离开' }).click();
  await expect(confirmation).toBeHidden();
  await expect(dialog).toBeHidden();
});

test('the mobile batch bar contains the fifty-card limit without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/tests/e2e/fixtures/capture-batch.html?limit');
  const bar = page.getByRole('group', { name: '批量整理操作' });
  await expect(bar.getByText('已选 50 张（上限）', { exact: true })).toBeVisible();
  await bar.evaluate(el => {
    for (const animation of el.getAnimations()) {
      animation.pause();
      animation.currentTime = 70;
    }
  });
  const animated = await bar.boundingBox();
  expect(Math.abs(animated!.x + animated!.width / 2 - 187.5)).toBeLessThanOrEqual(1);
  await bar.evaluate(el =>
    Promise.all(
      el.getAnimations().map(animation => {
        animation.play();
        return animation.finished.catch(() => undefined);
      }),
    ),
  );
  const bounds = await bar.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(359);
  expect(bounds!.x).toBeGreaterThanOrEqual(8);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(367);
});
