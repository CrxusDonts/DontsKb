import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { signInThroughUi } from './support/auth';
import { createCredentialSafeApiClient } from './support/credential-safe-api-client';

const originalCode = 'val answer = 42';
const typescriptCode = 'const answer: number = 42;\nconsole.log(answer);';

async function openHistory(page: Page) {
  const historyTab = page.getByRole('tab', { name: 'Show history' });
  if (!await historyTab.isVisible()) {
    await page.getByRole('button', { name: 'Expand page context' }).click();
  }
  await historyTab.click();
}

async function expectContainedInViewport(locator: Locator, width: number) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
}

test('edits links, code, highlights and callouts while preserving a read-only checkpoint', async ({ browserName, page }, testInfo) => {
  const runId = Date.now().toString(36);
  const titleText = `Writing controls ${runId}`;
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);

  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.fill(titleText);
  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);

  const currentResponse = await api.get(`/api/v1/documents/${documentId}`);
  expect(currentResponse.ok()).toBe(true);
  const current = await currentResponse.json<{ revision: number }>();
  const seeded = await api.patch(`/api/v1/documents/${documentId}`, {
    data: {
      baseRevision: current.revision,
      contentSchemaVersion: 2,
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: randomUUID() },
            content: [{ type: 'text', text: '链接文字' }],
          },
          {
            type: 'codeBlock',
            attrs: { blockId: randomUUID(), language: 'java' },
            content: [{ type: 'text', text: typescriptCode }],
          },
          {
            type: 'codeBlock',
            attrs: { blockId: randomUUID(), language: 'kotlin' },
            content: [{ type: 'text', text: originalCode }],
          },
          {
            type: 'callout',
            attrs: { blockId: randomUUID(), kind: 'warning' },
            content: [{
              type: 'paragraph',
              attrs: { blockId: randomUUID() },
              content: [{ type: 'text', text: '历史提示' }],
            }],
          },
          {
            type: 'paragraph',
            attrs: { blockId: randomUUID() },
            content: [{ type: 'text', text: '重点文本' }],
          },
        ],
      },
    },
  });
  expect(seeded.ok()).toBe(true);
  await page.reload();

  const editor = page.getByRole('textbox', { name: 'Document editor' });
  const codeBlock = editor.getByRole('group', { name: '代码块' }).first();
  const code = codeBlock.locator('pre > code');
  const unknownCodeBlock = editor.getByRole('group', { name: '代码块' }).nth(1);
  await expect(code).toHaveText(typescriptCode);
  await expect(codeBlock.getByRole('combobox', { name: '代码语言' })).toHaveValue('java');
  await expect(unknownCodeBlock.locator('pre > code')).toHaveText(originalCode);
  await expect(
    unknownCodeBlock.getByRole('combobox', { name: '代码语言' }).locator('option:checked'),
  ).toHaveText('kotlin（未启用高亮）');

  const highlightParagraph = editor.locator('p').filter({ hasText: '重点文本' });
  await highlightParagraph.click();
  await page.keyboard.press('End');
  await page.keyboard.type('x');
  await expect(highlightParagraph).toHaveText('重点文本x');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(highlightParagraph).toHaveText('重点文本');

  await openHistory(page);
  const checkpointResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === `/api/v1/documents/${documentId}/versions`
      && response.request().method() === 'POST'
      && response.status() === 201
  ));
  await page.getByRole('button', { name: '创建检查点' }).click();
  await checkpointResponse;
  await expect(page.getByRole('list', { name: '版本记录' })).toContainText(titleText);
  await page.getByRole('button', { name: 'Collapse page context', exact: true }).click();

  const firstParagraph = editor.locator('p').filter({ hasText: '链接文字' });
  await firstParagraph.selectText();
  await page.getByRole('button', { name: '添加链接' }).click();
  await page.getByRole('textbox', { name: '链接地址' }).fill('example.test/cancelled');
  const beforeCancel = await firstParagraph.innerHTML();
  await page.getByRole('textbox', { name: '链接地址' }).press('Escape');
  await expect(page.getByRole('dialog', { name: '编辑链接' })).toHaveCount(0);
  expect(await firstParagraph.innerHTML()).toBe(beforeCancel);

  await firstParagraph.selectText();
  await page.getByRole('button', { name: '添加链接' }).click();
  await page.getByRole('textbox', { name: '链接地址' }).fill('example.test/notes');
  await page.getByRole('button', { name: '应用链接' }).click();
  await expect(firstParagraph.getByRole('link')).toHaveAttribute('href', 'https://example.test/notes');

  await codeBlock.getByRole('combobox', { name: '代码语言' }).selectOption('typescript');
  const keyword = code.locator('.hljs-keyword').first();
  await expect(keyword).toBeVisible();
  expect(await keyword.evaluate((element) => getComputedStyle(element).color))
    .not.toBe(await code.evaluate((element) => getComputedStyle(element).color));

  if (browserName === 'chromium') {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(page.url()).origin,
    });
  } else {
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            document.documentElement.dataset.copiedCode = value;
          },
        },
      });
    });
  }
  await codeBlock.getByRole('button', { name: '复制代码' }).click();
  await expect(codeBlock.getByRole('status')).toHaveText('已复制');
  if (browserName === 'chromium') {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(typescriptCode);
  } else {
    await expect(page.locator('html')).toHaveAttribute('data-copied-code', typescriptCode);
  }

  await editor.getByRole('group', { name: '提示块' })
    .getByRole('combobox', { name: '提示类型' }).selectOption('tip');
  await highlightParagraph.selectText();
  await page.getByRole('button', { name: 'Highlight' }).click();
  await expect(highlightParagraph.locator('mark')).toHaveText('重点文本');

  await expect(page.getByLabel('Save status')).toHaveText(/已保存/);
  await page.reload();
  await expect(editor.locator('p').filter({ hasText: '链接文字' }).getByRole('link'))
    .toHaveAttribute('href', 'https://example.test/notes');
  await expect(editor.getByRole('group', { name: '代码块' }).first().locator('pre > code'))
    .toHaveText(typescriptCode);
  await expect(editor.getByRole('group', { name: '代码块' }).first()
    .getByRole('combobox', { name: '代码语言' })).toHaveValue('typescript');
  await expect(editor.getByRole('group', { name: '提示块' })).toHaveAttribute('data-callout-kind', 'tip');
  await expect(editor.locator('mark')).toHaveText('重点文本');

  await page.setViewportSize({ width: 375, height: 812 });
  const narrowCodeBlock = editor.getByRole('group', { name: '代码块' }).first();
  await expect(narrowCodeBlock.getByRole('combobox', { name: '代码语言' })).toBeVisible();
  await expect(narrowCodeBlock.getByRole('button', { name: '复制代码' })).toBeVisible();
  await expectContainedInViewport(narrowCodeBlock, 375);

  await page.setViewportSize({ width: 1280, height: 800 });
  await openHistory(page);
  await page.getByRole('list', { name: '版本记录' })
    .getByRole('button')
    .filter({ hasText: titleText })
    .first()
    .click();
  const preview = page.getByLabel('版本预览');
  await expect(preview.getByRole('textbox', { name: '历史版本只读预览' }))
    .toHaveAttribute('contenteditable', 'false');
  await expect(preview.getByText('kotlin（未启用高亮）')).toBeVisible();
  await expect(preview.getByRole('group', { name: '代码块' }).nth(1).locator('pre > code'))
    .toHaveText(originalCode);
  await expect(preview.getByRole('group', { name: '提示块' }))
    .toHaveAttribute('data-callout-kind', 'warning');
  await expect(preview.getByRole('combobox', { name: '代码语言' })).toHaveCount(0);
  await expect(preview.getByRole('button', { name: '移除提示框' })).toHaveCount(0);
});

test('keeps code input, undo, indentation and keyboard exit continuous', async ({ page }, testInfo) => {
  const { accessToken } = await signInThroughUi(page, testInfo);
  const api = createCredentialSafeApiClient(new URL(page.url()).origin, accessToken);

  await page.getByRole('button', { name: 'Create new page', exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const documentId = new URL(page.url()).pathname.split('/').at(-1)!;
  const currentResponse = await api.get(`/api/v1/documents/${documentId}`);
  expect(currentResponse.ok()).toBe(true);
  const current = await currentResponse.json<{ revision: number }>();
  const seeded = await api.patch(`/api/v1/documents/${documentId}`, {
    data: {
      baseRevision: current.revision,
      contentSchemaVersion: 2,
      content: {
        type: 'doc',
        content: [{
          type: 'codeBlock',
          attrs: { blockId: randomUUID(), language: 'java' },
          content: [{ type: 'text', text: originalCode }],
        }],
      },
    },
  });
  expect(seeded.ok()).toBe(true);
  await page.reload();

  const editor = page.getByRole('textbox', { name: 'Document editor' });
  const code = editor.getByRole('group', { name: '代码块' }).locator('pre > code');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' // typed', { delay: 20 });
  await expect(code).toHaveText(`${originalCode} // typed`);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(code).toHaveText(originalCode);

  await code.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Tab');
  await expect(code).toHaveText(`    ${originalCode}`);
  await page.keyboard.press('Shift+Tab');
  await expect(code).toHaveText(originalCode);

  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await page.keyboard.type('代码块外');
  await expect(code).toHaveText(originalCode);
  await expect(editor.locator('p').filter({ hasText: '代码块外' })).toBeVisible();
});
