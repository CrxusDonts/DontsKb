import { expect, test } from '@playwright/test';

test('mobile Agent is a main destination and preserves the mounted article and multiline draft', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 412, height: 850 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?workspace&empty&mobile');
  const article = page.locator('.document-editor-content');
  await expect(article).toBeVisible();
  const original = await article.elementHandle();
  const navigation = page.getByRole('navigation', { name: '手机导航' });
  await navigation.getByRole('button', { name: 'Agent', exact: true }).click();
  const agent = page.getByRole('region', { name: 'Agent', exact: true });
  await expect(agent).toBeVisible();
  await expect(navigation.getByRole('button', { name: 'Agent', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(article).toBeHidden();
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  await expect(navigation.getByRole('button', { name: '知识库', exact: true })).toBeEnabled();
  const input = agent.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('手机多行草稿');
  await input.press('Enter');
  await input.pressSequentially('second line');
  await expect(input).toHaveValue('手机多行草稿\nsecond line');
  expect(await page.evaluate(() => window.agentFixture.submissions.length)).toBe(0);
  for (const size of [
    { width: 850, height: 412 },
    { width: 840, height: 850 },
    { width: 412, height: 850 },
  ]) {
    await page.setViewportSize(size);
    await expect(input).toHaveValue('手机多行草稿\nsecond line');
    await expect(navigation).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const panel = await agent.boundingBox();
    const nav = await navigation.boundingBox();
    expect(panel!.y + panel!.height).toBeLessThanOrEqual(nav!.y + 1);
  }
  await page.screenshot({ path: testInfo.outputPath('mobile-agent.png') });
  await navigation.getByRole('button', { name: '知识库', exact: true }).click();
  await expect(article).toBeVisible();
  expect(await original!.evaluate(node => node.isConnected)).toBe(true);
  await navigation.getByRole('button', { name: 'Agent', exact: true }).click();
  await expect(input).toHaveValue('手机多行草稿\nsecond line');
  await page.setViewportSize({ width: 850, height: 412 });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', '200px');
    document.documentElement.dataset.keyboard = 'open';
  });
  await expect(navigation).toBeHidden();
  expect((await agent.boundingBox())!.height).toBeCloseTo(212, 1);
  await input.scrollIntoViewIfNeeded();
  expect((await input.boundingBox())!.y + (await input.boundingBox())!.height).toBeLessThanOrEqual(212);
  await page.screenshot({ path: testInfo.outputPath('mobile-agent-short-keyboard.png') });
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--mobile-keyboard-overlap', '0px');
    document.documentElement.dataset.keyboard = 'closed';
  });
  await page.setViewportSize({ width: 412, height: 850 });
  await agent.getByRole('button', { name: '历史对话' }).click();
  await expect(agent.getByRole('region', { name: '历史对话' })).toBeVisible();
  expect(
    await page.evaluate(() => !window.dispatchEvent(new Event('dontskb:mobile-back-action', { cancelable: true }))),
  ).toBe(true);
  await expect(agent.getByRole('region', { name: '历史对话' })).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('dontskb:mobile-back-action', { cancelable: true })));
  await expect(article).toBeVisible();
});

test('simulated separating folds avoid a vertical hinge and divide tabletop conversation from input', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 840, height: 1000 });
  await page.goto('/tests/e2e/fixtures/agent-chat.html?workspace&empty&mobile');
  await page.getByRole('navigation', { name: '手机导航' }).getByRole('button', { name: 'Agent', exact: true }).click();
  const agent = page.getByRole('region', { name: 'Agent', exact: true });
  const input = agent.getByRole('textbox', { name: '给助手的问题' });
  await input.fill('铰链布局草稿');
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:mobile-window', {
        detail: {
          width: 840,
          height: 1000,
          orientation: 'portrait',
          rotation: 0,
          fold: {
            x: 410,
            y: 0,
            width: 20,
            height: 1000,
            orientation: 'vertical',
            state: 'half-opened',
            separating: true,
            occluding: true,
          },
        },
      }),
    ),
  );
  await expect.poll(async () => (await agent.boundingBox())!.width).toBe(410);
  const nav = await page.getByRole('navigation', { name: '手机导航' }).boundingBox();
  expect(nav!.x + nav!.width).toBeLessThanOrEqual(410);
  await expect(input).toHaveValue('铰链布局草稿');
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('dontskb:mobile-window', {
        detail: {
          width: 840,
          height: 1000,
          orientation: 'portrait',
          rotation: 0,
          fold: {
            x: 0,
            y: 490,
            width: 840,
            height: 20,
            orientation: 'horizontal',
            state: 'half-opened',
            separating: true,
            occluding: true,
          },
        },
      }),
    ),
  );
  await expect(agent).toHaveAttribute('data-tabletop', 'true');
  const messages = await agent.locator('.agent-messages').boundingBox();
  const composer = await agent.locator('.agent-composer-dock').boundingBox();
  expect(messages!.y + messages!.height).toBeLessThanOrEqual(490);
  expect(composer!.y).toBeGreaterThanOrEqual(510);
  await page.screenshot({ path: testInfo.outputPath('simulated-tabletop.png') });
  await page.evaluate(() => (document.documentElement.dataset.keyboard = 'open'));
  await expect(agent).toHaveAttribute('data-tabletop', 'false');
  await expect(input).toHaveValue('铰链布局草稿');
});
