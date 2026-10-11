import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow } from './support/pure-style';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');

test('S01 general settings preserve the original navigation and content proportions', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/fixtures/settings-ux.html');
  await expect(page.getByRole('heading', { name: '界面外观与排版参数' })).toBeVisible();
  const navigation = (await page.locator('.page-tree').boundingBox())!;
  const categories = (await page.locator('.settings-sidebar').boundingBox())!;
  const content = (await page.locator('.settings-main').boundingBox())!;
  expect(navigation.width).toBe(256);
  expect(categories.x).toBe(280);
  expect(categories.width).toBe(220);
  expect(content.x).toBe(524);
  expect(content.width).toBe(732);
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
    await page.getByRole('button', { name: 'AI 与助手', exact: true }).click();
    const catalog = page.getByRole('button', { name: '读取模型目录' });
    await expect(catalog).toBeDisabled();
    await expect(catalog).toHaveAccessibleDescription('请在连接配置中填写 API Key 并保存，再读取目录或测试模型。');
    await page.getByRole('button', { name: '运行诊断', exact: true }).click();
    await expect(page.getByRole('button', { name: '发送无正文诊断' })).toHaveAccessibleDescription(
      '请填写 Public Key 和 Secret Key 并保存，再发送诊断。',
    );
    await page.getByRole('button', { name: '网络搜索', exact: true }).click();
    await page.getByRole('spinbutton', { name: '最多结果数' }).fill('6');
    await page.getByRole('button', { name: '模型管理', exact: true }).click();
    await page.locator('summary').filter({ hasText: '连接配置' }).click();
    await page.locator('.workspace-main').evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.getByRole('button', { name: '保存更改' })).toBeInViewport();
    await expect(catalog).toHaveAccessibleDescription('先保存服务配置，再读取目录或运行测试。');
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('settings.png') });

    await page.getByRole('button', { name: '数据管理', exact: true }).click();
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
