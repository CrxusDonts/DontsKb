import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';
import { selectSettingsCategory } from './support/settings-navigation';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('every desktop settings category shares the same navigation and content position', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/fixtures/settings-ux.html');
  await expect(page.getByRole('heading', { name: '外观与阅读' })).toBeVisible();
  await expect(page.locator('.page-tree')).toHaveCount(0);
  const categories = (await page.locator('.settings-sidebar').boundingBox())!;
  const content = (await page.locator('.settings-main').boundingBox())!;
  expect(categories.width).toBe(200);
  expect(content.x).toBe(categories.x + 240);
  expect(content.width).toBeLessThanOrEqual(900);
  for (const name of ['AI 与助手', '数据管理', '连接与授权', '通用']) {
    await selectSettingsCategory(page, name);
    expect((await page.locator('.settings-sidebar').boundingBox())!.x).toBe(categories.x);
    expect((await page.locator('.settings-main').boundingBox())!.x).toBe(content.x);
    const buttons = page.getByRole('navigation', { name: '设置分类', exact: true }).getByRole('button');
    const first = (await buttons.nth(0).boundingBox())!;
    const second = (await buttons.nth(1).boundingBox())!;
    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThan(first.y + first.height);
  }
  await expect(page.getByRole('main')).toHaveCount(1);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: info.outputPath('general-settings-1280.png'), animations: 'disabled' });
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`settings and file exchange remain actionable at ${viewport.width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto('/tests/fixtures/settings-ux.html');
    await selectSettingsCategory(page, 'AI 与助手');
    const catalog = page.getByRole('button', { name: '读取模型目录' });
    await expect(catalog).toBeDisabled();
    await expect(catalog).toHaveAccessibleDescription('请在连接配置中填写 API Key 并保存，再读取目录或测试模型。');
    await page.getByRole('tab', { name: '运行诊断', exact: true }).click();
    await expect(page.getByRole('button', { name: '发送无正文诊断' })).toHaveAccessibleDescription(
      '请填写 Public Key 和 Secret Key 并保存，再发送诊断。',
    );
    await page.getByRole('tab', { name: '网络搜索', exact: true }).click();
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('6');
    await page.getByRole('tab', { name: '模型管理', exact: true }).click();
    await page.locator('summary').filter({ hasText: '连接配置' }).click();
    await page.locator('.settings-workspace').evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.getByRole('button', { name: '保存更改' })).toBeInViewport();
    await expect(catalog).toHaveAccessibleDescription('先保存服务配置，再读取目录或运行测试。');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('settings.png') });

    await selectSettingsCategory(page, '数据管理');
    await page.getByRole('button', { name: '选择要导入的内容' }).click();
    const picker = page.getByRole('button', { name: '选择文件', exact: true });
    await expect(picker).toBeFocused();
    await expect(page.getByLabel('选择 Markdown 或 ZIP 文件')).toBeHidden();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: '取消', exact: true })).toBeFocused();
    const chooserPromise = page.waitForEvent('filechooser');
    await picker.click();
    const chooser = await chooserPromise;
    const file = { name: 'note.md', mimeType: 'text/markdown', buffer: Buffer.from('# Note') };
    await chooser.setFiles(file);
    await expect(page.getByRole('list', { name: '已选择的导入文件' })).toContainText('note.md');
    await expect(page.getByLabel('选择 Markdown 或 ZIP 文件')).toHaveValue('');
    await page.getByRole('button', { name: '预览导入' }).click();
    await expect(page.getByRole('button', { name: '确认导入' })).toBeEnabled();
    await page.getByLabel('选择 Markdown 或 ZIP 文件').setInputFiles(file);
    await expect(page.getByRole('button', { name: '确认导入' })).toHaveCount(0);
    await page.getByRole('button', { name: '预览导入' }).click();
    await expect(page.getByRole('button', { name: '确认导入' })).toBeEnabled();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('import-preview.png') });
    await page.getByRole('button', { name: '确认导入' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('未能确认导入结果');
    await expect(page.getByRole('button', { name: '确认导入' })).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, 'settingsUxAudit').importCommits)).toBe(1);
    await page.getByRole('button', { name: '取消', exact: true }).click();

    await page.evaluate(() => Reflect.get(window, 'settingsUxAudit').failNextTreeRead());
    await page.getByRole('button', { name: '选择要导出的页面' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无法加载页面列表');
    await page.getByRole('button', { name: '重试加载页面' }).click();
    const selection = page.getByRole('checkbox', { name: '示例页面', exact: true });
    await expect(selection).toBeVisible();
    await expect(page.getByRole('button', { name: '下载 ZIP' })).toBeDisabled();
    await selection.check();
    await expect(page.getByRole('button', { name: '下载 ZIP' })).toBeEnabled();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('export-selection.png') });
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

for (const width of [375, 1280]) {
  test(`all settings surfaces and save drafts work at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tests/fixtures/settings-ux.html?configured');
    await expect(page.getByRole('heading', { name: '外观与阅读' })).toBeVisible();
    if (width < 841) {
      await expect(page.getByRole('navigation', { name: '设置分类', exact: true })).toBeHidden();
      await page.locator('.settings-category-trigger').click();
      await page.getByRole('button', { name: 'AI 与助手', exact: true }).focus();
      await page.keyboard.press('Escape');
      await expect(page.locator('.settings-category-trigger')).toBeFocused();
      await expect(page.getByRole('navigation', { name: '设置分类', exact: true })).toBeHidden();
    }
    await page.screenshot({ path: info.outputPath(`general-${width}.png`), fullPage: true, animations: 'disabled' });
    await selectSettingsCategory(page, 'AI 与助手');
    await expect(page.getByRole('tab', { name: '模型管理' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.settings-model-count')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`models-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.locator('.settings-model-card summary').first().click();
    const modelId = page.getByRole('textbox', { name: '模型 ID', exact: true });
    await modelId.focus();
    await modelId.press('End');
    await modelId.pressSequentially('-draft');
    await expect(modelId).toHaveValue('example-model-draft');
    await expect(modelId).toBeFocused();
    await page.getByRole('button', { name: '取消更改' }).click();
    await page.getByRole('tab', { name: '网络搜索' }).click();
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('8');
    await page.getByRole('textbox', { name: '仅搜索这些域名（可留空）' }).fill('example.com\n');
    await page.screenshot({ path: info.outputPath(`search-${width}.png`), fullPage: true, animations: 'disabled' });
    await selectSettingsCategory(page, '通用');
    await expect(page.getByRole('button', { name: '取消更改' })).toBeEnabled();
    await page.getByRole('button', { name: '取消更改' }).click();
    await selectSettingsCategory(page, 'AI 与助手');
    await expect(page.getByRole('spinbutton', { name: '最多结果数' })).toHaveValue('5');
    await expect(page.getByRole('textbox', { name: '仅搜索这些域名（可留空）' })).toHaveValue('');
    expect(await page.evaluate(() => Reflect.get(window, 'settingsUxAudit').settingsSaves)).toBe(0);
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('0');
    await page.getByRole('tab', { name: '模型管理' }).click();
    await page.getByRole('button', { name: '保存更改' }).click();
    await expect(page.getByRole('tab', { name: '网络搜索' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('spinbutton', { name: '最多结果数' })).toBeFocused();
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('6');
    await page.getByRole('button', { name: '保存更改' }).click();
    await expect(page.getByRole('button', { name: '保存更改' })).toBeDisabled();
    expect(await page.evaluate(() => Reflect.get(window, 'settingsUxAudit').savedMaxResults)).toBe(6);
    await page.getByRole('tab', { name: '运行诊断' }).click();
    await expect(page.getByRole('checkbox', { name: '记录输入输出' })).not.toBeChecked();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: info.outputPath(`diagnostics-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await selectSettingsCategory(page, '数据管理');
    await expect(page.getByRole('button', { name: '选择要导出的页面' })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`data-${width}.png`), fullPage: true, animations: 'disabled' });
    await selectSettingsCategory(page, '连接与授权');
    await expect(page.getByText('我的 Mac · CLI')).toBeVisible();
    await expect(page.getByText('已过期')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: info.outputPath(`devices-${width}.png`), fullPage: true, animations: 'disabled' });
    await page.getByRole('button', { name: '撤销授权', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '保留授权' }).click();
    await expect(page.getByRole('button', { name: '撤销授权', exact: true })).toBeVisible();
  });
}

test('dark, large text, errors and empty states remain usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/tests/fixtures/settings-ux.html?settings-error&no-devices');
  await page.getByRole('button', { name: '深色', exact: true }).click();
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expectNoHorizontalOverflow(page);
  await selectSettingsCategory(page, 'AI 与助手');
  await expect(page.getByRole('alert')).toContainText('无法读取设置');
  await selectSettingsCategory(page, '数据管理');
  await expect(page.getByRole('button', { name: '选择要导入的内容' })).toBeEnabled();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: info.outputPath('data-dark-large-text.png'), fullPage: true, animations: 'disabled' });
  await selectSettingsCategory(page, '连接与授权');
  await expect(page.getByText(/尚未授权 CLI/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
