import { expect, test } from '@playwright/test';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('empty assistant keeps a compact composer at the bottom of the side panel', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?empty&long-model');
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeVisible();
  const panel = await page.locator('.agent-panel').boundingBox();
  const composer = await page.locator('.agent-composer').boundingBox();
  expect(composer!.height).toBeLessThan(150);
  expect(panel!.y + panel!.height - composer!.y - composer!.height).toBeLessThanOrEqual(20);
  await page.locator('.agent-panel').screenshot({ path: testInfo.outputPath('compact-assistant-empty.png') });
});

test('W02 keeps user, execution timeline and answer as distinct surfaces', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?stitch-preview');
  const panel = page.locator('.agent-panel');
  await expect(page.getByRole('button', { name: '复制回答' })).toBeVisible();
  expect(await panel.evaluate(node => getComputedStyle(node).width)).toBe('370px');
  expect(await page.locator('.agent-header').evaluate(node => getComputedStyle(node).height)).toBe('56px');
  const user = await page.locator('.agent-user-bubble').boundingBox();
  const execution = await page.locator('.agent-tool-group').boundingBox();
  const answer = await page.locator('.agent-answer-card').boundingBox();
  expect(user!.width).toBeLessThanOrEqual(304);
  expect(execution!.width).toBeGreaterThan(330);
  expect(execution!.y).toBeGreaterThan(user!.y + user!.height);
  expect(answer!.y).toBeGreaterThan(execution!.y + execution!.height);
  await expect(page.getByRole('list', { name: '执行记录摘要' }).locator('li')).toHaveCount(3);
  await expect(page.getByRole('group', { name: '助手工作方式' }).getByRole('button')).toHaveCount(3);
  await panel.screenshot({ path: testInfo.outputPath('w02-message-surfaces.png') });
  await page.getByRole('button', { name: '复制回答' }).click();
  await expect(page.getByRole('button', { name: '已复制', exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('确认型写入');
});

for (const width of [320, 375, 1280])
  test(`composer controls fit with a long model name and enlarged text at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width < 768 ? 480 : 800 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html?empty&long-model');
    const model = page.getByRole('combobox', { name: '选择助手模型' });
    await expect(model).toHaveValue('DeepSeek-V4.1-Flash');
    for (const scale of ['100%', '200%']) {
      await page.evaluate(scale => {
        document.documentElement.style.fontSize = scale;
      }, scale);
      const composer = await page.locator('.agent-composer-dock').boundingBox();
      expect((await model.boundingBox())!.width).toBeGreaterThanOrEqual(64);
      for (const control of [
        model,
        page.getByRole('button', { name: '问知识', exact: true }),
        page.getByRole('button', { name: '附加上下文' }),
        page.getByRole('button', { name: '发送', exact: true }),
      ]) {
        const box = await control.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(composer!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(composer!.x + composer!.width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(width < 768 ? 480 : 800);
      }
    }
    await page.screenshot({ path: testInfo.outputPath('compact-assistant-enlarged.png') });
    const mode = page.getByRole('button', { name: '问知识', exact: true });
    await mode.focus();
    await mode.press('ArrowRight');
    const editMode = page.getByRole('button', { name: '改内容', exact: true });
    await expect(editMode).toBeInViewport();
    await expect(editMode).toBeFocused();
    await expect(editMode).toHaveAttribute('aria-pressed', 'true');
    await editMode.press('ArrowLeft');
    await expect(mode).toBeFocused();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeVisible();
    await model.click();
    await model.fill('DeepSeek');
    const selectedModel = page.getByRole('option', { name: 'DeepSeek-V4.1-Flash', exact: true });
    await expect(selectedModel).toBeInViewport();
    await selectedModel.click();
    await expect(model).toHaveValue('DeepSeek-V4.1-Flash');
  });
for (const width of [320, 375, 768, 1024, 1440, 1920])
  test(`real AgentPanel streams, replaces and completes one row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: width % 2 ? 'dark' : 'light' });
    await page.goto('/tests/e2e/fixtures/agent-chat.html');
    await page.evaluate(
      theme => {
        document.documentElement.dataset.theme = theme;
      },
      width % 2 ? 'dark' : 'light',
    );
    await expect(page.getByRole('combobox', { name: '选择助手模型' })).toHaveValue('测试模型');
    const row = page.locator('[data-row-key="assistant-run"]');
    await page.evaluate(() => window.agentFixture.command('append', '真实首段'));
    await expect(row).toContainText('真实首段');
    const contrast = await row
      .locator('.agent-markdown')
      .first()
      .evaluate(node => {
        const luminance = (value: string) => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const context = canvas.getContext('2d')!;
          context.fillStyle = getComputedStyle(node.closest('.agent-thread')!).backgroundColor;
          context.fillRect(0, 0, 1, 1);
          context.fillStyle = value;
          context.fillRect(0, 0, 1, 1);
          const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(channel => {
            const value = channel / 255;
            return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
        };
        const text = luminance(getComputedStyle(node).color);
        const surface = luminance(getComputedStyle(node.closest('.agent-thread')!).backgroundColor);
        return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05);
      });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    await expect(page.getByRole('button', { name: '复制回答' })).toHaveCount(0);
    await page.evaluate(() => window.agentFixture.command('checking'));
    await expect(row.getByRole('status').filter({ hasText: '正在核对回答' })).toContainText('正在核对回答');
    await page.evaluate(() => {
      window.agentFixture.command('repairing');
      window.agentFixture.command('replace', '修正答案');
      window.agentFixture.command('append', '与依据');
    });
    await expect(row).toContainText('修正答案与依据');
    await expect(row).not.toContainText('真实首段');
    await page.evaluate(() => window.agentFixture.command('finish'));
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('修正答案与依据');
    await expect(row.getByRole('button', { name: '复制回答' })).toBeVisible();
    await expect(row).not.toContainText('正在补齐回答');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const input = page.getByRole('textbox', { name: '给助手的问题' });
    await expect(input).toBeVisible();
    const box = await input.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(901);
  });
test('keeps reader position, prepends history once, reconnects from snapshot and preserves partial stop', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?history');
  await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeVisible();
  await page.evaluate(() => {
    window.agentFixture.command('append', '可恢复的片段');
  });
  const viewport = page.locator('.agent-messages');
  await expect(page.locator('[data-row-key="past-23"]')).toBeAttached();
  await viewport.evaluate(node => (node.scrollTop = 600));
  const before = await viewport.evaluate(node => node.scrollTop);
  await page.evaluate(() => window.agentFixture.command('append', '继续增长'));
  await expect(page.locator('[data-row-key="assistant-run"]')).toContainText('继续增长');
  expect(await viewport.evaluate(node => node.scrollTop)).toBe(before);
  await page.getByRole('button', { name: '加载更早消息' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.locator('[data-row-key="earliest"]')).toBeAttached();
  expect(await page.evaluate(() => window.agentFixture.pages)).toBe(1);
  await page.evaluate(() => window.agentFixture.command('disconnect'));
  await expect(page.getByText('连接中断，正在恢复状态')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.agentFixture.after.length)).toBe(2);
  await expect(page.locator('[data-row-key="assistant-run"]')).toContainText('可恢复的片段继续增长');
  await page.evaluate(() => window.agentFixture.command('stop'));
  await expect(page.locator('[data-row-key="assistant-run"]')).toContainText('已停止 · 回答未完成');
});
test('composer protects composition, retains newer draft during send, and stops independently', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?empty');
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('待发送问题');
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  expect(await page.evaluate(() => window.agentFixture.posts)).toBe(0);
  await input.dispatchEvent('compositionend');
  await input.press('Shift+Enter');
  expect(await page.evaluate(() => window.agentFixture.posts)).toBe(0);
  await input.fill('发送一次');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await input.fill('发送期间的新草稿');
  await expect(page.getByRole('button', { name: '停止运行' })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.agentFixture.posts)).toBe(1);
  await expect(page.getByText('发送一次', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('发送期间的新草稿');
});

for (const width of [375, 1280])
  test(`assistant keeps the model popup usable in its modal at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 480 : 800 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html');
    if (width > 768) await page.getByRole('button', { name: '展开宽阅读模式' }).click();
    const input = page.getByRole('combobox', { name: '选择助手模型' });
    expect((await input.boundingBox())!.width).toBeGreaterThan(width === 375 ? 64 : 80);
    await input.click();
    const option = page.getByRole('option', { name: '测试模型', exact: true });
    await expect(option).toBeVisible();
    expect(await option.evaluate(node => !!node.closest('[inert]'))).toBe(false);
    await option.click({ timeout: 3000 });
    await expect(input).toHaveValue('测试模型');
    await expect(page.getByRole('textbox', { name: '给助手的问题' })).toBeInViewport();
  });

test('closing and reopening preserves the reading anchor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?history');
  const viewport = page.locator('.agent-messages');
  await expect(page.locator('[data-row-key="past-23"]')).toBeAttached();
  await viewport.evaluate(node => (node.scrollTop = 600));
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBe(600);
  await page.getByRole('button', { name: '关闭助手', exact: true }).click();
  await expect(viewport).toHaveCount(0);
  await page.getByRole('button', { name: '打开助手' }).click();
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBe(600);
});

test('a slow metadata snapshot does not starve streamed text or the stop control', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/agent-chat.html?slow-snapshot');
  const input = page.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('启动新一轮');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.locator('[data-row-key="assistant-run"]')).toContainText('传输期间的新正文');
  await expect(page.getByRole('button', { name: '停止运行' })).toBeEnabled();
  await page.getByRole('button', { name: '停止运行' }).click();
  await expect(page.locator('[data-row-key="assistant-run"]')).toContainText('已停止 · 回答未完成');
});

test.describe('touch composer', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('Enter inserts a line break and sending remains explicit in a short viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 480 });
    await page.goto('/tests/e2e/fixtures/agent-chat.html?empty');
    const input = page.getByRole('textbox', { name: '给助手的问题' });
    await input.fill('触屏上的问题');
    await input.press('Enter');
    await expect(input).toHaveValue('触屏上的问题\n');
    expect(await page.evaluate(() => window.agentFixture.posts)).toBe(0);
    const send = page.getByRole('button', { name: '发送', exact: true });
    expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await send.tap();
    await expect.poll(() => page.evaluate(() => window.agentFixture.posts)).toBe(1);
  });
});
