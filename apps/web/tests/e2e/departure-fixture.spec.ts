import { expect, type Page, test } from '@playwright/test';
import { enterEditMode } from './support/edit-mode';

test.skip(process.env.E2E_LAYOUT_FIXTURE !== 'true', 'Requires isolated Vite fixture');
const title = (page: Page) => page.getByRole('textbox', { name: '页面标题' });
const editor = (page: Page) => page.getByRole('textbox', { name: '正文编辑器' });
const other = (page: Page) =>
  page.getByRole('region', { name: '页面' }).getByRole('button', { name: '另一页面', exact: true });
for (const action of ['switch', 'create', 'back', 'forward', 'logout']) {
  test(`failed IndexedDB keeps edits on rejected ${action}, explicit discard allows departure`, async ({ page }) => {
    await page.goto('/tests/e2e/fixtures/departure.html');
    await enterEditMode(page);
    await expect(title(page)).toHaveValue('原页面');
    if (action === 'back' || action === 'forward') {
      await other(page).click();
      await enterEditMode(page);
      await expect(title(page)).toHaveValue('另一页面');
      if (action === 'forward') {
        await page.evaluate(() => history.back());
        await enterEditMode(page);
        await expect(title(page)).toHaveValue('原页面');
      }
    }
    const originalTitle = await title(page).inputValue();
    const originalUrl = page.url();
    await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
    await page.getByRole('button', { name: '启用草稿写入故障' }).click();
    await editor(page).fill('未持久化的修改');
    const trigger = async () => {
      if (action === 'switch') await other(page).click();
      if (action === 'create') await page.getByRole('button', { name: '新建页面', exact: true }).click();
      if (action === 'back') await page.evaluate(() => history.back());
      if (action === 'forward') await page.evaluate(() => history.forward());
      if (action === 'logout') {
        if (!(await page.getByRole('menuitem', { name: '退出登录', exact: true }).isVisible())) {
          await page.getByRole('button', { name: '账户与设置' }).click();
        }
        await page.getByRole('menuitem', { name: '退出登录', exact: true }).click();
      }
    };
    await trigger();
    await expect(page.getByRole('dialog', { name: '修改尚未安全保存' })).toContainText('修改尚未安全保存');
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(title(page)).toHaveValue(originalTitle);
    await expect(page).toHaveURL(originalUrl);
    await expect(editor(page)).toHaveText('未持久化的修改');
    await trigger();
    await page.getByRole('button', { name: '仍然离开', exact: true }).click();
    if (action === 'logout') await expect(title(page)).toHaveCount(0);
    else {
      if (action !== 'create') await enterEditMode(page);
      await expect(title(page)).not.toHaveValue(originalTitle);
    }
  });
}

test('pending page creation disables body and title until final navigation', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await expect(title(page)).toHaveValue('原页面');
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '延迟创建响应' }).click();
  await page.getByRole('button', { name: '新建页面', exact: true }).click();
  await expect(title(page)).not.toBeEditable();
  await expect(editor(page)).toHaveAttribute('contenteditable', 'false');
  await page.getByRole('button', { name: '完成创建响应' }).click();
  await expect(title(page)).toHaveValue('');
  await expect(title(page)).toHaveAttribute('placeholder', '未命名页面');
  await expect(title(page)).toBeFocused();
  await expect(title(page)).toBeEditable();
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
});

test('cached page switching stays responsive while checkpoint metadata is pending', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await expect(title(page)).toHaveValue('原页面');
  await other(page).click();
  await enterEditMode(page);
  await expect(title(page)).toHaveValue('另一页面');

  await page.getByRole('button', { name: '延迟检查点' }).click();
  await page.getByRole('region', { name: '页面' }).getByRole('button', { name: '原页面', exact: true }).click();
  await enterEditMode(page);

  await expect(title(page)).toHaveValue('原页面');
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '完成检查点' }).click();
});

test('retrying IndexedDB cleanup does not write an acknowledged revision twice', async ({ page }) => {
  await page.addInitScript(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === 'sessions') {
        IDBObjectStore.prototype.delete = remove;
        throw new DOMException('Fixture cleanup failure', 'UnknownError');
      }
      return remove.call(this, key);
    };
  });
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await editor(page).fill('服务器已经收到的正文');
  const alert = page.getByRole('alert').filter({ hasText: '本地草稿清理失败' });
  await expect(alert).toContainText('修改已保存到服务器');
  await expect(page.locator('#controls')).toHaveAttribute('data-saved-revision', '2');
  await alert.getByRole('button', { name: '重试清理草稿' }).click();
  await expect(alert).toHaveCount(0);
  await other(page).click();
  await expect(title(page)).toHaveValue('另一页面');
  await expect(page.locator('#controls')).toHaveAttribute('data-saved-revision', '2');
});

test('desktop close preserves a local draft when the server is offline', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await expect(title(page)).toHaveValue('原页面');
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '模拟断网' }).click();
  await editor(page).fill('断网时继续写入的正文');
  await page.getByRole('button', { name: '模拟桌面退出' }).click();
  await expect(page.getByText('桌面已退出', { exact: true })).toBeVisible();
  const draftText = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('dontskb-document-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string>((resolve, reject) => {
        const request = database
          .transaction('sessions')
          .objectStore('sessions')
          .index('documentId')
          .get('fixture-parent');
        request.onsuccess = () => resolve(JSON.stringify(request.result?.content));
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  });
  expect(draftText).toContain('断网时继续写入的正文');
});

test('desktop close freezes input while checkpoint is pending', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await expect(title(page)).toHaveValue('原页面');
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '延迟检查点' }).click();
  await editor(page).fill('等待检查点的修改');
  await page.getByRole('button', { name: '模拟桌面退出' }).click();
  await expect(page.locator('#root')).toHaveJSProperty('inert', true);
  await page.keyboard.type('must not enter the document');
  await expect(editor(page)).not.toContainText('must not enter the document');
  await expect(page.getByText('桌面已退出', { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:release-checkpoint')));
  await expect(page.getByText('桌面已退出', { exact: true })).toBeVisible();
});

test('desktop close cancellation preserves unprotected edits and restores input', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
  await page.getByRole('button', { name: '启用草稿写入故障' }).click();
  await editor(page).fill('未持久化的桌面修改');
  await page.getByRole('button', { name: '模拟桌面退出' }).click();
  await expect(page.getByRole('dialog', { name: '修改尚未安全保存' })).toContainText('修改尚未安全保存');
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(page.locator('#root')).toHaveJSProperty('inert', false);
  await expect(editor(page)).toHaveText('未持久化的桌面修改');
  await expect(page.getByText('桌面已退出', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '模拟桌面退出' }).click();
  await page.getByRole('button', { name: '仍然离开', exact: true }).click();
  await expect(page.getByText('桌面已退出', { exact: true })).toBeVisible();
});

test('desktop resource reload keeps unprotected edits when departure is cancelled', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await page.getByRole('button', { name: '启用草稿写入故障' }).click();
  await editor(page).fill('资源更新时的未保存正文');
  await page.getByRole('button', { name: '模拟资源失效' }).click();
  await expect(editor(page)).toHaveText('资源更新时的未保存正文');
  await expect(page.getByText('桌面已重新加载', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '保存并重新加载' }).click();
  await page.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(editor(page)).toHaveText('资源更新时的未保存正文');
  await expect(page.locator('#root')).toHaveJSProperty('inert', false);
  await expect(page.getByText('桌面已重新加载', { exact: true })).toHaveCount(0);
});

test('desktop resource reload waits for persistence before replacing a session', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/departure.html');
  await enterEditMode(page);
  await page.getByRole('button', { name: '延迟检查点' }).click();
  await editor(page).fill('更新前安全保存的正文');
  await page.getByRole('button', { name: '模拟资源失效' }).click();
  await page.getByRole('button', { name: '保存并重新加载' }).click();
  await expect(page.locator('#root')).toHaveJSProperty('inert', true);
  await expect(page.getByText('桌面已重新加载', { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:release-checkpoint')));
  await expect(page.getByText('桌面已重新加载', { exact: true })).toBeVisible();
});
