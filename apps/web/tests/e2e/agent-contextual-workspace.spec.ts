import { expect, test } from '@playwright/test';
import type { Editor } from '@tiptap/react';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated synthetic assistant fixtures');

for (const width of [375, 768, 1280, 1440]) {
  test(`current draft, removal and multiple reference materials remain explicit at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual&empty');
    const input = page.getByRole('textbox', { name: '给助手的问题' });
    await expect(page.getByText('未保存草稿 · 当前文章', { exact: true })).toBeVisible();
    await expect(page.locator('.agent-source-binding')).toContainText('当前文章已引用');
    await page.getByRole('button', { name: '移除当前文章' }).click();
    await expect(page.locator('.agent-source-binding')).toContainText('未附加材料');
    await expect(page.getByText('未保存草稿 · 当前文章', { exact: true })).toHaveCount(0);
    await input.fill('保留这段综合要求');
    await page.getByRole('button', { name: '附加上下文' }).click();
    await page.getByRole('button', { name: '选择参考页面', exact: true }).click();
    const picker = page.getByRole('combobox', { name: '选择参考页面', exact: true });
    await picker.click();
    await page.getByRole('option', { name: '参考A', exact: true }).click();
    await page.getByRole('button', { name: '加入材料' }).click();
    await expect(page.getByText('文章 · 参考A', { exact: true })).toBeVisible();
    await picker.click();
    await page.getByRole('option', { name: /参考A.*参考B/ }).click();
    await page.getByRole('button', { name: '加入材料' }).click();
    await expect(page.getByText('文章 · 参考B', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '关闭材料选择' }).click();
    await expect(page.getByRole('group', { name: '助手工作方式' })).toHaveCount(0);
    await expect(input).toHaveValue('保留这段综合要求');
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('contextual-workspace.png') });
    await page.getByRole('button', { name: '发送', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
    const request = await page.evaluate(() => window.agentFixture.submissions[0]);
    expect(request?.mode).toBe('auto');
    expect(request?.editTargetDocumentId).toBeUndefined();
    expect(request?.contexts.map(item => item.documentId)).toEqual(['reference-a', 'reference-b']);
    expect(request?.contexts.map(item => item.baseRevision)).toEqual([2, 4]);
  });
}

test('default current source freezes the latest unsaved content when actually sending', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual&empty');
  await page.getByRole('button', { name: '更新当前稿' }).click();
  await page.getByRole('textbox', { name: '给助手的问题' }).fill('解释当前稿');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
  const request = await page.evaluate(() => window.agentFixture.submissions[0]);
  expect(request?.mode).toBe('auto');
  expect(request?.editTargetDocumentId).toBe('current');
  expect(request?.contexts[0]?.kind).toBe('draft');
  expect(JSON.stringify(request?.contexts[0]?.content)).toContain('发送时最新的当前稿事实');
});

test('clarification options keep existing input and reply using the original task and mode', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual');
  await page.evaluate(() => window.agentFixture.command('question'));
  await expect(page.getByRole('heading', { name: '需要面向哪类读者？' })).toBeVisible();
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('语言要简洁');
  await page.getByRole('button', { name: '初学者', exact: true }).click();
  await expect(input).toHaveValue('语言要简洁\n初学者');
  await expect(input).toBeFocused();
  await expect(page.getByText('回答助手的问题，将继续原任务。')).toBeVisible();
  await expect(page.getByRole('group', { name: '助手工作方式' })).toHaveCount(0);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
  const request = await page.evaluate(() => window.agentFixture.submissions[0]);
  expect(request?.replyToTaskId).toBe('task');
  expect(request?.mode).toBe('research');
  expect(request?.contexts).toEqual([]);
});

test('a pending suggestion remains in a narrow side panel until full review is explicitly opened', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html');
  await page.evaluate(() => {
    window.agentFixture.command('finish');
    window.agentFixture.command('proposal');
  });
  await expect(page.getByRole('button', { name: '查看修改', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '修改预览', exact: true })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: '助手' })).toBeVisible();
  await page.getByRole('textbox', { name: '给助手的问题' }).fill('为什么这样调整？');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
  await expect(page.locator('.agent-proposal[data-status="pending"]')).toHaveCount(1);
  expect(await page.evaluate(() => window.agentFixture.submissions[0]?.mode)).toBe('auto');
});

test('real editor selection command freezes exact ranges and waits for its acknowledged revision', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual&editor&empty');
  const editor = page.locator('.ProseMirror').first();
  await expect(editor).toBeVisible();
  await editor.evaluate(element => {
    const current = (element as HTMLElement & { editor: Editor }).editor;
    current.commands.focus();
    current.commands.setTextSelection({ from: 5, to: 8 });
  });
  await page.getByRole('button', { name: '精简', exact: true }).click();
  await expect(page.getByRole('group', { name: '助手工作方式' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveValue('请精简选中文字，保留核心内容。');
  await expect(page.getByText('仅修改选中文字；生成建议后由你确认。')).toBeVisible();
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.submissions.length)).toBe(1);
  const request = await page.evaluate(() => window.agentFixture.submissions[0]);
  expect(request?.mode).toBe('edit');
  expect(request?.editTargetDocumentId).toBe('current');
  expect(request?.contexts[0]?.baseRevision).toBe(4);
  expect(request?.contexts[0]).toMatchObject({
    kind: 'selection',
    selectionRanges: [{ blockId: 'current-block', from: 4, to: 7, selectedText: '当前稿' }],
  });
});

test('an earlier send cannot release a new selection checkpoint for the same article', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?contextual&empty&selection-race');
  const publish = async (operationId: string, selectedText: string, preparing: boolean, settled = false) => {
    await page.evaluate(
      ({ operationId, selectedText, preparing, settled }) => {
        window.dispatchEvent(
          new CustomEvent('dontskb:agent-command', {
            detail: {
              operationId,
              mode: 'edit',
              text: `精简${selectedText}`,
              preparing,
              settled,
              context: {
                kind: 'selection',
                documentId: 'current',
                title: '当前文章',
                baseRevision: settled ? 4 : 3,
                content: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      attrs: { blockId: 'current-block' },
                      content: [{ type: 'text', text: '第一段第二段' }],
                    },
                  ],
                },
                text: selectedText,
                selectionRanges: [
                  {
                    blockId: 'current-block',
                    from: selectedText === '第一段' ? 0 : 3,
                    to: selectedText === '第一段' ? 3 : 6,
                    selectedText,
                  },
                ],
              },
            },
          }),
        );
      },
      { operationId, selectedText, preparing, settled },
    );
  };
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  const send = page.getByRole('button', { name: '发送', exact: true });
  await expect(page.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型');
  await publish('first', '第一段', true);
  await expect(page.getByText('正在同步当前稿并核对修改范围…')).toBeVisible();
  await publish('first', '第一段', false, true);
  await expect(input).toHaveValue('精简第一段');
  await send.click();
  await expect.poll(() => page.evaluate(() => window.agentFixture.posts)).toBe(1);
  await publish('second', '第二段', true);
  // A user row appears only after the old POST has completed its delayed response.
  await expect(page.locator('.agent-user-bubble').filter({ hasText: '精简第一段' })).toBeVisible();
  await expect(page.locator('.agent-send-feedback')).toHaveCount(0);
  await page.evaluate(() => window.agentFixture.command('finish'));
  await expect(page.getByText('正在同步当前稿并核对修改范围…')).toBeVisible();
  await expect(send).toBeDisabled();
  expect(await input.inputValue()).toContain('精简第二段');
  await publish('second', '第二段', false, true);
  await expect(page.getByText('正在同步当前稿并核对修改范围…')).toHaveCount(0);
  await expect(page.getByText('仅修改选中文字；生成建议后由你确认。')).toBeVisible();
  await expect(send).toBeEnabled();
});
