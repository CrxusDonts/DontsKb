import { expect, type Page, test } from '@playwright/test';
const shots = process.env.REDESIGN_SHOTS_DIR ?? 'test-results/redesign';
test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the isolated Java backend.');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('密码', { exact: true }).waitFor();
  // Avoid credentials in action diagnostics and artifacts.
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
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeAttached();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
}
let fixtureId: string;
let targetId: string;
const createdIds: string[] = [];
let authStorage: { name: string; value: string }[] = [];
async function restoreAuth(page: Page) {
  await page.addInitScript(
    ({ entries, origin }) => {
      if (location.origin === origin) for (const { name, value } of entries) localStorage.setItem(name, value);
    },
    { entries: authStorage, origin: new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5173').origin },
  );
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeAttached();
}
const fixtureTitle = `03-06 编辑页 ${Date.now()}`;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await login(page);
  authStorage = (await page.context().storageState()).origins.flatMap(origin =>
    origin.localStorage.filter(item => item.name.startsWith('dontskb:backend:session:v1:')),
  );
  async function seed(title: string, targetDocumentId?: string) {
    const id = await page.evaluate(
      async ({ title, targetDocumentId }) => {
        const modulePath = '/src/features/auth/auth-client.ts';
        const { authenticatedFetch } = await import(modulePath);
        const response = await authenticatedFetch('/api/v1/documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title,
            operationId: crypto.randomUUID(),
            content: {
              schemaVersion: 4,
              editor: {
                type: 'doc',
                content: [
                  ...(targetDocumentId
                    ? [
                        {
                          type: 'paragraph',
                          attrs: { blockId: crypto.randomUUID() },
                          content: [{ type: 'text', text: '打开即可编辑，选中文字调整格式，行首输入 / 插入内容。' }],
                        },
                      ]
                    : []),
                  {
                    type: 'paragraph',
                    attrs: { blockId: crypto.randomUUID() },
                    content: [{ type: 'text', text: '编辑页端到端验证正文' }],
                  },
                  ...(targetDocumentId
                    ? [
                        {
                          type: 'paragraph',
                          attrs: { blockId: crypto.randomUUID() },
                          content: [
                            {
                              type: 'internalLink',
                              attrs: { targetDocumentId, targetBlockId: null, label: '引用目标' },
                            },
                          ],
                        },
                      ]
                    : []),
                ],
              },
            },
          }),
        });
        if (!response.ok) throw new Error('Cannot seed shell test document');
        return (await response.json()).data.id as string;
      },
      { title, targetDocumentId },
    );
    createdIds.push(id);
    return id;
  }
  targetId = await seed(`${fixtureTitle} 引用目标`);
  fixtureId = await seed(fixtureTitle, targetId);
  await page.close();
});
test.afterAll(async ({ browser }) => {
  if (!createdIds.length) return;
  const page = await browser.newPage();
  await restoreAuth(page);
  for (const id of [...createdIds].reverse()) {
    const cleaned = await page.evaluate(async id => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      const detail = await authenticatedFetch(`/api/v1/documents/${id}`);
      const { data } = await detail.json();
      return (
        await authenticatedFetch(`/api/v1/documents/${id}/trash`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseRevision: data.revision }),
        })
      ).ok;
    }, id);
    expect(cleaned, 'Trash only the document created by this suite').toBe(true);
  }
  await page.close();
});
test.beforeEach(async ({ page }) => {
  await restoreAuth(page);
});
async function openDocument(page: Page) {
  await page.goto(`/documents/${fixtureId}`);
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  return editor;
}
async function selectText(page: Page) {
  const editor = page.getByRole('textbox', { name: '正文编辑器', exact: true });
  const paragraph = editor.locator('p').filter({ hasText: '编辑页端到端验证正文' }).first();
  await paragraph.click();
  await paragraph.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await expect(page.getByRole('toolbar', { name: '文字格式' })).toBeVisible();
}

test('opens editable, autosaves through the pending state and survives refresh', async ({ page }) => {
  const editor = await openDocument(page);
  await expect(page.getByRole('radio', { name: /^(浏览|编辑)$/ })).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: '编辑工具栏' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '编辑工具栏' })).toHaveCount(0);
  const saved = page.getByLabel('保存状态', { exact: true });
  await expect(saved).toHaveText('已保存');
  let releaseSave!: () => void;
  const gate = new Promise<void>(resolve => {
    releaseSave = resolve;
  });
  await page.route(`**/api/v1/documents/${fixtureId}`, async route => {
    if (route.request().method() === 'PATCH') await gate;
    await route.continue();
  });
  const marker = `持久化验证 ${Date.now()}`;
  try {
    await editor.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(marker);
    await expect(saved).toHaveText('保存中…');
  } finally {
    releaseSave();
  }
  await expect(saved).toHaveText('已保存');
  await page.reload();
  await expect(editor).toContainText(marker);
});

test('selection formatting, slash insertion and find remain available', async ({ page }) => {
  const editor = await openDocument(page);
  await selectText(page);
  await page.getByRole('toolbar', { name: '文字格式' }).getByRole('button', { name: '加粗', exact: true }).click();
  await expect(editor.locator('strong')).toContainText('编辑页端到端验证正文');
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() =>
      editor.evaluate(
        el => (el as HTMLElement & { editor: import('@tiptap/react').Editor }).editor.state.selection.empty,
      ),
    )
    .toBe(true);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await page.getByRole('option', { name: /提示块/ }).click();
  await expect(editor.getByRole('group', { name: '提示块', exact: true })).toBeVisible();
  await page.keyboard.insertText('提示块验证');
  await expect(editor).toContainText('编辑页端到端验证正文');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.getByRole('region', { name: '查找与替换' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
});

test('history checkpoint, review mode, focus and reference details work', async ({ page }) => {
  await openDocument(page);
  await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
  await page.getByRole('button', { name: '历史版本', exact: true }).click();
  await expect(page.getByRole('tab', { name: '历史', exact: true })).toHaveAttribute('aria-selected', 'true');
  const list = page.getByRole('list', { name: '版本记录' });
  await expect(list.getByRole('listitem').first()).toBeVisible();
  const count = await list.getByRole('listitem').count();
  // A checkpoint pins a real revision; ensure a new saved revision first.
  const title = page.getByRole('textbox', { name: '页面标题' });
  await title.fill(`${fixtureTitle} 已审阅`);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  await page.getByRole('button', { name: '保存当前版本', exact: true }).click();
  await expect(list.getByRole('listitem')).toHaveCount(count + 1);
  const trigger = page.getByRole('button', { name: '打开对比审阅', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '历史版本审阅', exact: true });
  await dialog.getByRole('radio', { name: '全文', exact: true }).click();
  await expect(dialog.getByRole('textbox', { name: '历史版本只读预览' })).toHaveAttribute('contenteditable', 'false');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.getByRole('button', { name: '1 个引用', exact: true }).click();
  await expect(page.getByRole('tab', { name: '引用', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('captures editor light, dark, mobile, more, history and slash states', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const editor = await openDocument(page);
  const title = page.getByRole('textbox', { name: '页面标题', exact: true });
  await title.fill(`${fixtureTitle} 截图`);
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(title).toHaveCSS('color', 'rgb(31, 42, 36)');
  await selectText(page);
  await page.screenshot({ path: `${shots}/editor-light.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(title).toHaveCSS('color', 'rgb(228, 235, 230)');
  await page.screenshot({ path: `${shots}/editor-dark.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(title).toHaveCSS('color', 'rgb(31, 42, 36)');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: `${shots}/editor-mobile.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
  await page.screenshot({ path: `${shots}/editor-more-menu.png` });
  await page.getByRole('button', { name: '导出此页', exact: true }).click();
  const exporting = page.getByRole('dialog', { name: '导出 Markdown 与附件' });
  await expect(exporting.getByRole('searchbox', { name: '搜索页面' })).toBeFocused();
  await expect(exporting.getByRole('checkbox', { name: `${fixtureTitle} 截图`, exact: true })).toBeChecked();
  await page.screenshot({ path: `${shots}/export-dialog.png`, animations: 'disabled' });
  await exporting.getByRole('button', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '更多页面操作', exact: true }).click();
  await page.getByRole('button', { name: '历史版本', exact: true }).click();
  await page.getByRole('button', { name: '打开对比审阅', exact: true }).click();
  const review = page.getByRole('dialog', { name: '历史版本审阅' });
  await expect(review).toBeVisible();
  await review.getByRole('list', { name: '版本记录' }).getByRole('button').last().click();
  await expect(review.locator('.version-comparison del').first()).toBeVisible();
  await page.screenshot({ path: `${shots}/editor-history-review.png` });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '收起页面详情', exact: true }).click();
  await editor.locator('p').first().click();
  await expect
    .poll(() =>
      editor.evaluate(
        el => (el as HTMLElement & { editor: import('@tiptap/react').Editor }).editor.state.selection.empty,
      ),
    )
    .toBe(true);
  await page.keyboard.press('End');
  await expect
    .poll(() =>
      editor.evaluate(el => {
        const { $from } = (el as HTMLElement & { editor: import('@tiptap/react').Editor }).editor.state.selection;
        return $from.parentOffset === $from.parent.content.size;
      }),
    )
    .toBe(true);
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(page.getByRole('listbox', { name: '插入块' })).toBeVisible();
  await expect(editor).toContainText('编辑页端到端验证正文');
  await page.screenshot({ path: `${shots}/editor-slash-menu.png` });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await expect(page.getByLabel('保存状态', { exact: true })).toHaveText('已保存');
});
