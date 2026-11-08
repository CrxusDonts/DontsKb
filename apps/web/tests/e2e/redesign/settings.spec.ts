import { expect, test } from '@playwright/test';

const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the existing Java test backend.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('general settings fit desktop and mobile without writing account preferences', async ({ page }) => {
  let preferenceWrites = 0;
  await page.route('**/api/v1/settings/preferences', async route => {
    if (route.request().method() !== 'GET') {
      preferenceWrites++;
      await route.abort();
    } else await route.continue();
  });
  await page.goto('/login');
  await page.getByLabel('密码', { exact: true }).waitFor();
  // Set secrets outside action diagnostics. Never save authenticated state or traces.
  await page.evaluate(password => {
    const input = document.querySelector<HTMLInputElement>('#login-password')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, password);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTSKB_TEST_PASSWORD!);
  await page.getByLabel('用户名', { exact: true }).fill('owner');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await page.locator('#login-password').fill('');
      throw new Error('Login failed; credential fields cleared before diagnostics');
    });
  await page.goto('/settings?section=general');
  const settings = page.getByRole('region', { name: '设置', exact: true });
  await expect(settings.getByRole('heading', { name: '通用', exact: true })).toBeVisible();
  await expect(settings.getByRole('status', { name: '账号偏好保存状态' })).toHaveText('已保存');
  const selected = await settings.getByRole('radio', { checked: true }).allTextContents();

  await page.setViewportSize({ width: 1280, height: 800 });
  const categories = settings.getByRole('navigation', { name: '设置分类' });
  await expect(categories).toHaveCSS('width', '190px');
  await expect(categories.getByRole('button', { name: '通用', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(settings.getByRole('link', { name: '返回', exact: true })).toHaveAttribute('href', '/');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/settings\?section=general$/);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(categories.getByRole('button', { name: '通用', exact: true })).toHaveCSS(
    'background-color',
    'rgb(237, 243, 239)',
  );
  await page.screenshot({ path: `${shots}/settings-general-1280-light.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(categories.getByRole('button', { name: '通用', exact: true })).toHaveCSS(
    'background-color',
    'rgb(44, 58, 51)',
  );
  await expect(
    settings.getByRole('radiogroup', { name: '主题', exact: true }).getByRole('radio', { checked: true }),
  ).toHaveCSS('background-color', 'rgb(35, 42, 38)');
  await page.screenshot({ path: `${shots}/settings-general-1280-dark.png` });

  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await page.setViewportSize({ width: 375, height: 800 });
  const select = settings.getByRole('combobox', { name: '设置分类' });
  await expect(select).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${shots}/settings-general-375-light.png` });
  await select.focus();
  await select.dispatchEvent('compositionstart');
  await select.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await select.dispatchEvent('compositionend');
  await select.click();
  const list = page.getByRole('listbox');
  await list.dispatchEvent('compositionstart');
  await list.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229 });
  await expect(list).toBeVisible();
  await list.dispatchEvent('compositionend');
  await page.getByRole('option', { name: '数据管理', exact: true }).click();
  await expect(settings.getByRole('heading', { name: '数据管理', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/section=data/);
  await page.setViewportSize({ width: 375, height: 360 });
  const content = settings
    .getByRole('heading', { name: '数据管理', exact: true })
    .locator('xpath=ancestor::section[1]');
  await content.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await content.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await select.click();
  await page.getByRole('option', { name: '通用', exact: true }).click();
  await expect(settings.getByRole('heading', { name: '通用', exact: true })).toBeVisible();
  expect(
    await settings
      .getByRole('heading', { name: '通用', exact: true })
      .evaluate(element => element.closest('section')!.scrollTop),
  ).toBe(0);
  expect(await settings.getByRole('radio', { checked: true }).allTextContents()).toEqual(selected);
  expect(preferenceWrites).toBe(0);
});

test('Agent, connections and devices use independent settings groups without account writes', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(password => {
    const input = document.querySelector<HTMLInputElement>('#login-password')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, password);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTSKB_TEST_PASSWORD!);
  await page.getByLabel('用户名', { exact: true }).fill('owner');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await page.locator('#login-password').fill('');
      throw new Error('Login failed; credential fields cleared before diagnostics');
    });
  let writes = 0;
  await page.route('**/api/v1/**', async route => {
    if (!['GET', 'HEAD'].includes(route.request().method())) {
      writes++;
      await route.abort();
    } else await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings?section=agent');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const settings = page.getByRole('region', { name: '设置', exact: true });
  await expect(settings.getByRole('heading', { name: 'Agent', exact: true })).toBeVisible();
  const memory = settings.getByRole('group', { name: '长期记忆', exact: true });
  await expect(memory.getByRole('switch', { name: '长期记忆' })).toBeEnabled();
  await expect(settings.getByRole('tab')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/settings-agent-1280-light.png` });
  const newMemory = memory.getByRole('textbox', { name: '新增记忆' });
  await newMemory.fill('redesign-settings 输入法检查');
  await newMemory.dispatchEvent('compositionstart');
  await newMemory.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true });
  await newMemory.dispatchEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true });
  await newMemory.dispatchEvent('compositionend');
  await expect(newMemory).toHaveValue('redesign-settings 输入法检查');
  await newMemory.fill('');

  const correction = memory.getByRole('button', { name: '纠正', exact: true });
  if (await correction.count()) {
    await correction.first().click();
    const input = memory.getByRole('textbox', { name: '纠正内容' });
    await input.dispatchEvent('compositionstart');
    await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true });
    await input.dispatchEvent('compositionend');
    await expect(input).toBeVisible();
    await memory.getByRole('button', { name: '取消纠正', exact: true }).click();
  }
  await settings.getByRole('button', { name: '连接与授权', exact: true }).click();
  const connections = settings.getByRole('group', { name: '服务连接', exact: true });
  const capture = settings.getByRole('group', { name: '收集授权', exact: true });
  await expect(connections).toBeVisible();
  await expect(capture).toBeVisible();
  await expect(settings.getByText('正在读取会话…')).toHaveCount(0);
  await expect(connections.getByRole('button', { name: '重新读取连接' })).toBeEnabled();
  const create = connections.getByRole('button', { name: '新建连接', exact: true });
  if (await create.count()) {
    await create.click();
    const input = connections.getByRole('textbox', { name: '连接名称' });
    await input.fill('redesign-settings-ime');
    await input.dispatchEvent('compositionstart');
    await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true });
    await input.dispatchEvent('compositionend');
    await input.fill('');
    await create.click();
  }
  await page.screenshot({ path: `${shots}/settings-connections-1280-light.png` });
  const conversationPicker = capture.getByRole('combobox', { name: '授权会话' });
  if (await conversationPicker.isEnabled()) {
    await conversationPicker.click();
    const options = page.getByRole('listbox');
    await options.dispatchEvent('compositionstart');
    await options.dispatchEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true });
    await expect(options).toBeVisible();
    await options.dispatchEvent('compositionend');
    await page.getByRole('option').first().click();
    await expect(conversationPicker).toBeFocused();
    await expect(capture.getByRole('button', { name: '授权此设备一小时', exact: true })).toBeVisible();
  }

  await settings.getByRole('button', { name: '设备与会话', exact: true }).click();
  await expect(settings.getByRole('heading', { name: '设备与会话', exact: true })).toBeVisible();
  await expect(settings.getByText('正在读取已授权设备…')).toHaveCount(0);
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/settings-devices-1280-light.png` });

  // Read-only fixtures exercise late layout growth without configuring real connections.
  let releaseConnections!: () => void;
  const connectionsReady = new Promise<void>(resolve => {
    releaseConnections = resolve;
  });
  await page.route('**/api/v1/agent/connections', async route => {
    await connectionsReady;
    await route.fulfill({
      json: {
        code: 'success',
        desc: '成功',
        data: Array.from({ length: 8 }, (_, i) => ({
          id: `redesign-settings-${i}`,
          name: `只读布局测试连接 ${i}`,
          endpoint: 'https://example.invalid/mcp',
          credentialConfigured: false,
          revokedAt: null,
          testedAt: null,
          errorCode: null,
          tools: [],
        })),
      },
    });
  });
  await page.route('**/api/v1/agent/connections/*/grants', route =>
    route.fulfill({ json: { code: 'success', desc: '成功', data: [] } }),
  );
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/settings?section=agent&tab=permissions');
  await expect(settings.getByRole('heading', { name: '连接与授权', exact: true })).toBeVisible();
  releaseConnections();
  await expect(connections.getByText('只读布局测试连接 7', { exact: true })).toBeAttached();
  await expect(capture).toBeInViewport({ ratio: 1 });
  const content = settings
    .getByRole('heading', { name: '连接与授权', exact: true })
    .locator('xpath=ancestor::section[1]');
  expect(await content.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(writes).toBe(0);
});

test('data, trash and shortcut categories retain dialog focus and route utility entries', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('密码', { exact: true }).waitFor();
  await page.evaluate(password => {
    const input = document.querySelector<HTMLInputElement>('#login-password')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, password);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.DONTSKB_TEST_PASSWORD!);
  await page.getByLabel('用户名', { exact: true }).fill('owner');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page
    .waitForURL(url => url.pathname !== '/login')
    .catch(async () => {
      await page.locator('#login-password').fill('');
      throw new Error('Login failed; credential fields cleared before diagnostics');
    });
  let writes = 0;
  await page.route('**/api/v1/**', async route => {
    if (!['GET', 'HEAD'].includes(route.request().method())) {
      writes++;
      await route.abort();
    } else await route.continue();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings?section=data&returnTo=%2F');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  const settings = page.getByRole('region', { name: '设置', exact: true });
  await expect(settings.getByRole('heading', { name: '数据管理', exact: true })).toBeVisible();
  await page.screenshot({ path: `${shots}/settings-data-1280-light.png` });
  const importButton = settings.getByRole('button', { name: '导入…', exact: true });
  await importButton.click();
  const importing = page.getByRole('dialog', { name: '导入 Markdown 与 HTML' });
  await expect(importing.getByRole('button', { name: '选择文件' })).toBeFocused();
  await page.keyboard.press('Control+/');
  await expect(page).toHaveURL(/section=data/);
  await expect(importing).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(importing.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await importing.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229 });
  await expect(importing).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(importing).toHaveCount(0);
  await expect(importButton).toBeFocused();
  await settings.getByRole('button', { name: '导出…', exact: true }).click();
  const exporting = page.getByRole('dialog', { name: '导出 Markdown 与附件' });
  await expect(exporting).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(exporting).toHaveCount(0);

  await page.getByRole('button', { name: '账户与设置' }).click();
  await page.getByRole('menuitem', { name: '回收站', exact: true }).click();
  await expect(page).toHaveURL(/section=trash&returnTo=%2F$/);
  await expect(settings.getByRole('heading', { name: '回收站', exact: true })).toBeVisible();
  await expect(settings.getByText('正在加载页面回收站…')).toHaveCount(0);
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '回收站' })).toHaveCount(0);
  await page.screenshot({ path: `${shots}/settings-trash-1280-light.png` });
  await settings.getByRole('radio', { name: '收集', exact: true }).click();
  await expect(settings.getByText('正在加载收集回收站…')).toHaveCount(0);
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/settings-trash-captures-1280-light.png` });
  await page.locator('body').dispatchEvent('keydown', { key: '/', ctrlKey: true, isComposing: true });
  await expect(page).toHaveURL(/section=trash/);
  await page.keyboard.press('Control+/');
  await expect(page).toHaveURL(/section=shortcuts&returnTo=%2F$/);
  await expect(settings.getByRole('group', { name: '写作' })).toBeVisible();
  await page.screenshot({ path: `${shots}/settings-shortcuts-1280-light.png` });
  const command = settings.getByText('命令面板', { exact: true });
  await command.scrollIntoViewIfNeeded();
  await expect(command).toBeVisible();
  await page.screenshot({ path: `${shots}/settings-shortcuts-navigation-1280-light.png`, animations: 'disabled' });
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog');
  await expect(palette).toBeVisible();
  await palette.getByRole('combobox').fill('回收站');
  await page.getByRole('option', { name: /回收站/ }).click();
  await expect(page).toHaveURL(/section=trash&returnTo=%2F$/);

  // The document shell deliberately retains its dialog until the final wiring task.
  await page.goto('/');
  const account = page.getByRole('button', { name: '账户与设置' });
  await account.click();
  await page.getByRole('menuitem', { name: /键盘快捷键/ }).click();
  const help = page.getByRole('dialog', { name: '快捷键', exact: true });
  await expect(help).toBeVisible();
  await page.screenshot({ path: `${shots}/settings-shortcuts-dialog-1280-light.png`, animations: 'disabled' });
  await help.dispatchEvent('compositionstart');
  await help.dispatchEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true });
  await expect(help).toBeVisible();
  await help.dispatchEvent('compositionend');
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(account).toBeFocused();
  expect(writes).toBe(0);
});
