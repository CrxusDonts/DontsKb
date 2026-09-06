import { expect, test, type Locator } from '@playwright/test';
import { expectAuthenticatedWorkspace, signInThroughUi } from './support/auth';

const responsiveViewports = [
  { width: 1280, height: 800 },
  { width: 768, height: 768 },
  { width: 375, height: 812 },
] as const;

async function expectCompleteRectanglesNotToOverlap(first: Locator, second: Locator) {
  const [firstBox, secondBox] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();

  const rectanglesAreSeparate = firstBox!.x + firstBox!.width <= secondBox!.x
    || secondBox!.x + secondBox!.width <= firstBox!.x
    || firstBox!.y + firstBox!.height <= secondBox!.y
    || secondBox!.y + secondBox!.height <= firstBox!.y;
  expect.soft(rectanglesAreSeparate, `expected non-overlapping rectangles, received ${JSON.stringify({ firstBox, secondBox })}`)
    .toBe(true);
}

test('writes and restores a document through the real stack', async ({ page }, testInfo) => {
  expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });

  await signInThroughUi(page, testInfo);

  await page.getByRole('button', { name: 'Create new page' }).click();
  await page.getByRole('textbox', { name: '页面标题' }).fill('DontsKb 第一篇笔记');

  const editor = page.getByRole('textbox', { name: 'Document editor' });
  await editor.click();
  await editor.pressSequentially('/code');
  await expect(page.getByRole('option', { name: /Code block/ })).toBeVisible();
  await editor.press('Enter');

  const saveResponse = page.waitForResponse(async (response) => {
    if (response.request().method() !== 'PATCH'
      || !response.url().includes('/api/v1/documents/')
      || response.status() !== 200) return false;
    const saved = await response.json() as { content?: unknown };
    return JSON.stringify(saved.content).includes('const ready = true;');
  });
  await editor.pressSequentially('const ready = true;');
  await saveResponse;
  const code = editor.locator('pre > code');
  await expect(code).toHaveText('const ready = true;');

  const saveStatus = page.getByLabel('Save status');
  await expect(saveStatus).toHaveText(/已保存/);
  const pagesReveal = page.getByRole('button', { name: 'Expand pages' });
  const contextReveal = page.getByRole('button', { name: 'Expand page context' });
  for (const viewport of responsiveViewports) {
    await page.setViewportSize(viewport);
    await expect(contextReveal).toBeVisible();
    await expectCompleteRectanglesNotToOverlap(saveStatus, contextReveal);
    if (viewport.width <= 719) {
      await expect(pagesReveal).toBeVisible();
      await expectCompleteRectanglesNotToOverlap(saveStatus, pagesReveal);
    }
  }

  await page.setViewportSize(responsiveViewports[0]);

  await page.reload();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByRole('textbox', { name: 'Document editor' }).locator('pre > code'))
    .toHaveText('const ready = true;');

  await page.goto('/');
  await expectAuthenticatedWorkspace(page);
  await page.reload();
  await page.getByRole('list', { name: 'Workspace pages', exact: true })
    .getByRole('button', { name: 'DontsKb 第一篇笔记', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByRole('textbox', { name: 'Document editor' }).locator('pre > code'))
    .toHaveText('const ready = true;');

  await page.getByRole('button', { name: 'Collapse pages' }).click();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Expand pages' })).toBeVisible();
});
