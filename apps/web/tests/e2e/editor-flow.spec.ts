import { expect, test, type Locator } from '@playwright/test';
import { expectAuthenticatedWorkspace, signInThroughUi } from './support/auth';
import { enterEditMode } from './support/edit-mode';

const responsiveViewports = [
  { width: 1280, height: 800 },
  { width: 768, height: 768 },
  { width: 375, height: 812 },
] as const;

async function expectCompleteRectanglesNotToOverlap(first: Locator, second: Locator) {
  const [firstBox, secondBox] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  expect(firstBox).not.toBeNull();
  expect(secondBox).not.toBeNull();

  const rectanglesAreSeparate =
    firstBox!.x + firstBox!.width <= secondBox!.x ||
    secondBox!.x + secondBox!.width <= firstBox!.x ||
    firstBox!.y + firstBox!.height <= secondBox!.y ||
    secondBox!.y + secondBox!.height <= firstBox!.y;
  expect
    .soft(
      rectanglesAreSeparate,
      `expected non-overlapping rectangles, received ${JSON.stringify({ firstBox, secondBox })}`,
    )
    .toBe(true);
}

test('writes and restores a document through the real stack', async ({ page }, testInfo) => {
  expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });

  await signInThroughUi(page, testInfo);

  await page.getByRole('button', { name: '新建页面' }).click();
  await page.getByRole('textbox', { name: '页面标题' }).fill('DontsKb 第一篇笔记');

  const editor = page.getByRole('textbox', { name: '正文编辑器' });
  await editor.click();
  await editor.pressSequentially('/code');
  await expect(page.getByRole('option', { name: /代码块/ })).toBeVisible();
  await editor.press('Enter');

  const saveResponse = page.waitForResponse(async response => {
    if (
      response.request().method() !== 'PATCH' ||
      !response.url().includes('/api/v1/documents/') ||
      response.status() !== 200
    )
      return false;
    const saved = (await response.json()) as { content?: unknown };
    return JSON.stringify(saved.content).includes('const ready = true;');
  });
  await editor.pressSequentially('const ready = true;');
  await saveResponse;
  const code = editor.locator('pre > code');
  await expect(code).toHaveText('const ready = true;');

  const saveStatus = page.getByLabel('保存状态');
  await expect(saveStatus).toHaveText(/已保存/);
  const pagesReveal = page.getByRole('button', { name: '展开页面列表' });
  const contextReveal = page.getByRole('button', { name: '展开页面详情' });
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
  // Reload lands in browse mode; the title textbox below only exists while editing.
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByRole('textbox', { name: '正文编辑器' }).locator('pre > code')).toHaveText(
    'const ready = true;',
  );

  await page.goto('/');
  await expectAuthenticatedWorkspace(page);
  await page.reload();
  await page
    .getByRole('tree', { name: '工作区页面', exact: true })
    .getByRole('button', { name: 'DontsKb 第一篇笔记', exact: true })
    .click();
  // Opening an existing page from the tree lands in browse mode.
  await enterEditMode(page);
  await expect(page.getByRole('textbox', { name: '页面标题' })).toHaveValue('DontsKb 第一篇笔记');
  await expect(page.getByRole('textbox', { name: '正文编辑器' }).locator('pre > code')).toHaveText(
    'const ready = true;',
  );

  await page.getByRole('button', { name: '收起页面列表' }).click();
  await expect(page.getByRole('navigation', { name: '页面列表' })).toBeHidden();
  await expect(page.getByRole('button', { name: '展开页面列表' })).toBeVisible();
});
