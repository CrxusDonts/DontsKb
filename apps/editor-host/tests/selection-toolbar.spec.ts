import { expect, test } from '@playwright/test';

const entry = new URL('../../flutter_client/assets/editor/index.html', import.meta.url).href;

test('the selection toolbar retains the chosen text while applying marks and a link', async ({ page }) => {
  await page.goto(entry);
  await page.evaluate(() => {
    window.dontskbReceive({
      type: 'open',
      session: 'formatting-test',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '具体方案' }], attrs: { blockId: 'format' } }],
      },
    });
  });
  const editor = page.locator('.tiptap');
  await editor.click();
  await editor.press('ControlOrMeta+a');
  const toolbar = page.getByRole('group', { name: '文字格式', exact: true });
  await toolbar.getByRole('button', { name: '下划线' }).click();
  await expect(editor.locator('u')).toHaveText('具体方案');
  await toolbar.getByRole('button', { name: '添加链接' }).click();
  const address = toolbar.getByRole('textbox', { name: '链接地址' });
  await expect(address).toBeFocused();
  await address.fill('javascript:invalid');
  await address.press('Enter');
  await expect(toolbar.getByRole('status')).toHaveText('请输入有效的 HTTP、HTTPS 或邮件链接');
  await expect(editor.locator('a')).toHaveCount(0);
  await address.fill('https://example.invalid/article');
  await address.press('Enter');
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.invalid/article');
  await expect(editor.locator('a u, u a')).toHaveText('具体方案');
  await expect(editor.locator('[data-blockid="format"]')).toHaveCount(1);
});
