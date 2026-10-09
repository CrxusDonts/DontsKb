import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Uses isolated in-memory assistant fixtures');

test('desktop preview keeps conversation, composer and navigation visible by default', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await expect(input).toBeVisible();
  await expect(page.getByRole('button', { name: '历史对话', exact: true })).toBeVisible();
  const [thread, preview] = await Promise.all([
    page.locator('.agent-thread').boundingBox(),
    page.locator('.agent-review').boundingBox(),
  ]);
  expect(thread!.x + thread!.width).toBeLessThanOrEqual(preview!.x + 1);
  await input.fill('继续润色这段');
  await page.getByRole('button', { name: '继续调整', exact: true }).last().click();
  await expect(input).toHaveValue('继续润色这段');
  await expect(page.getByRole('region', { name: '修改预览', exact: true })).toBeVisible();
  await expect(input).toBeFocused();
});

test('history drawer preserves the thread and unsent draft when dismissed', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html');
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('保留这份草稿');
  await page.getByRole('button', { name: '历史对话', exact: true }).click();
  await expect(page.locator('.agent-thread')).toBeVisible();
  await page.getByRole('button', { name: '返回对话', exact: true }).click();
  await expect(input).toHaveValue('保留这份草稿');
});

for (const width of [375, 1280])
  test(`history covers composer controls and closes the model popup at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html');
    const input = page.getByRole('textbox', { name: '给助手的问题' });
    await input.fill('保留历史打开前的草稿');
    const model = page.locator('.agent-model-select [role="combobox"]');
    await model.click();
    await expect(page.getByRole('listbox', { name: '选择助手模型候选项' })).toBeVisible();
    await page.getByRole('button', { name: '历史对话', exact: true }).click();
    await expect(page.locator('.agent-history-open')).toBeVisible();
    await expect(page.locator('.agent-workspace')).toHaveAttribute('inert', '');
    await expect(page.getByRole('listbox', { name: '选择助手模型候选项' })).toBeHidden();
    await expect(page.getByRole('textbox', { name: '搜索标题和消息' })).toBeFocused();
    // Inert suppresses hit testing even when a child paints above the drawer.
    // Probe paint order independently, restoring the interaction guard immediately.
    const covered = await model.evaluate(element => {
      const workspace = element.closest<HTMLElement>('.agent-workspace')!;
      const rect = element.getBoundingClientRect();
      workspace.inert = false;
      try {
        return !!document
          .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
          ?.closest('.agent-history-drawer');
      } finally {
        workspace.inert = true;
      }
    });
    expect(covered).toBe(true);
    await page.getByRole('button', { name: '返回对话', exact: true }).click();
    await expect(input).toHaveValue('保留历史打开前的草稿');
    await model.click();
    await expect(page.getByRole('listbox', { name: '选择助手模型候选项' })).toBeVisible();
  });

for (const width of [375, 1280])
  test(`tool commentary stays ordered and completion preserves disclosure at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html');
    await page.evaluate(() => {
      window.agentFixture.command('append', '先检查保存机制。');
      window.agentFixture.command('tool-round');
    });
    const row = page.locator('[data-row-key="assistant-run"]');
    await expect(row.getByText('先检查保存机制。', { exact: true })).toHaveCount(1);
    const group = row.getByRole('button', { name: /查看过程/ });
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await group.click();
    await expect(row.getByRole('list', { name: '本轮执行阶段' })).toContainText('保存机制');
    await page.evaluate(() => {
      window.agentFixture.command('tool-done');
      window.agentFixture.command('append', '先检查保存机制。现在确认有三项依据。');
    });
    await expect(row.getByText('先检查保存机制。现在确认有三项依据。', { exact: true })).toBeVisible();
    await expect(row.getByRole('list', { name: '本轮执行阶段' })).toContainText('找到 3 项结果');
    await group.click();
    await page.evaluate(() => window.agentFixture.command('finish'));
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await expect(row.getByText('先检查保存机制。', { exact: true })).toHaveCount(1);
    expect(
      await row
        .locator('.agent-commentary')
        .evaluate(
          node =>
            !!(
              node.compareDocumentPosition(node.closest('article')!.querySelector('[data-slot="message-bubble"]')!) &
              Node.DOCUMENT_POSITION_PRECEDING
            ),
        ),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('tool-turn-completed.png') });
  });

test('opening tool details preserves the reading position while results grow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html');
  await page.evaluate(() => window.agentFixture.command('many-tools'));
  const trigger = page.locator('.agent-tool-group > [data-state] > button');
  await expect(trigger).toBeVisible();
  const before = (await trigger.boundingBox())!.y;
  await trigger.click();
  await expect(page.getByRole('list', { name: '本轮执行阶段' })).toBeVisible();
  await expect.poll(async () => Math.abs((await trigger.boundingBox())!.y - before)).toBeLessThan(2);
  await page.evaluate(() => window.agentFixture.command('append', '新增内容。'.repeat(100)));
  await expect.poll(async () => Math.abs((await trigger.boundingBox())!.y - before)).toBeLessThan(2);
});

test('sending the first message keeps the bottom composer in place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?empty');
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await expect(input).toBeVisible();
  const emptyBox = (await input.boundingBox())!;
  const composer = (await page.locator('.agent-composer').boundingBox())!;
  expect(900 - composer.y - composer.height).toBeLessThanOrEqual(20);
  await input.fill('开始整理');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('.agent-thread-empty')).toHaveCount(0);
  const activeBox = (await input.boundingBox())!;
  expect(Math.abs(activeBox.y - emptyBox.y)).toBeLessThan(4);
});

test('mobile viewing a proposal after refinement switches back to preview without losing the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  const review = page.getByRole('region', { name: '修改预览', exact: true });
  await review.getByRole('button', { name: '继续调整', exact: true }).click();
  await page.getByRole('textbox', { name: '给助手的问题' }).fill('保留这份调整要求');
  await page.getByRole('button', { name: '查看修改', exact: true }).click();
  await expect(review).toBeVisible();
  await page.getByRole('button', { name: '对话', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toHaveValue('保留这份调整要求');
});

test('mobile regeneration brings the prepared request into the focused composer', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/tests/e2e/fixtures/agent-citation.html?panel&conflict');
  await page.getByRole('button', { name: '查看修改记录', exact: true }).click();
  await page.getByRole('button', { name: '重新生成提案', exact: true }).click();
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('请重新读取文章并重新生成提案：精简标题');
});
