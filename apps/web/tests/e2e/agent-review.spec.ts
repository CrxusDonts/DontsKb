import { expect, test } from '@playwright/test';
for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
 test(`reviews changes and preserves reading position at ${viewport.width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize(viewport);
  await page.goto('/tests/e2e/fixtures/agent-preview.html');
  await page.getByRole('button', { name: '展开预览', exact: true }).click();
  const apply = page.getByRole('button', { name: '确认修改《自动保存与版本管理》' });
  await expect(apply).toBeEnabled();
  await expect(page.getByLabel('状态变化')).toHaveText('false,true');
  await expect(page.getByRole('button', { name: '修改对比', exact: true })).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const box = await apply.boundingBox(); expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  await page.screenshot({path:testInfo.outputPath('review.png')});
  await page.getByRole('button',{name:'下一处修改'}).click();
  await expect(page.locator('[data-change]').nth(1)).toBeFocused();
  await page.getByRole('button',{name:'最终效果',exact:true}).click();
  await expect(page.getByRole('textbox',{name:'修改后预览'})).toBeVisible();
  await expect(apply).toBeEnabled();
  const scroll = page.locator('.agent-preview-scroll');
  await scroll.evaluate(node=>{node.scrollTop=200;});
  await expect.poll(()=>scroll.evaluate(node=>node.scrollTop)).toBe(200);
  await page.getByRole('button',{name:'关闭预览',exact:true}).click();
  await page.getByRole('button',{name:'展开预览',exact:true}).click();
  await expect(apply).toBeEnabled();
  await expect(page.getByRole('button',{name:'最终效果',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>scroll.evaluate(node=>node.scrollTop)).toBe(200);
  if (viewport.width < 768) {
   await page.getByRole('button',{name:'对话',exact:true}).click();
   await expect(page.getByText('对话保留在这里，可继续提出修改要求。')).toBeVisible();
   await page.getByRole('button',{name:'修改预览',exact:true}).click();
  }
  await apply.click();
  await expect(page.getByRole('status')).toHaveText('修改已应用，可以继续阅读文章。');
  await expect(page.getByRole('button',{name:'查看文章',exact:true})).toBeVisible();
 });
}
