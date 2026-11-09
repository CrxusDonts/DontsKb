import { expect, type Page, test } from '@playwright/test';

const shots = 'test-results/redesign';
test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the isolated Java backend.');
test.use({ trace: 'off', screenshot: 'off', video: 'off', viewport: { width: 1280, height: 800 } });
test.setTimeout(60_000);

async function login(page: Page) {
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
  await page.goto('/captures');
  await expect(page.getByRole('navigation', { name: '收集箱筛选' })).toBeVisible();
  // Only alter the browser view; do not write account preferences.
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
}

test('collection sidebar matches the light mockup and keeps filters in canonical URLs', async ({ page }) => {
  await login(page);
  await expect(page.locator('[data-shell-top-bar]')).toHaveText('未整理');
  await expect(page.getByRole('heading', { name: '未整理', exact: true })).toHaveCount(0);
  const search = page.getByRole('searchbox', { name: '搜索收集' });
  const quick = page.getByRole('textbox', { name: '快速收集' });
  await expect(quick).toBeVisible();
  await expect.poll(async () => {
    const a = (await search.boundingBox())!;
    const b = (await quick.boundingBox())!;
    return Math.abs(a.y + a.height / 2 - b.y - b.height / 2);
  }).toBeLessThanOrEqual(8);
  const sidebar = page.getByRole('navigation', { name: '收集箱筛选' });
  await expect(sidebar.getByRole('button', { name: /^未整理 \d+$/ })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: /^已整理 \d+$/ })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: /^已归档 \d+$/ })).toBeVisible();
  await page.screenshot({ scale: 'css', path: `${shots}/inbox-sidebar-light-1280.png` });
  await sidebar.getByRole('button', { name: /^已归档/ }).click();
  await expect(page).toHaveURL(/organizationState=archived/);
  await expect(page.locator('[data-shell-top-bar]')).toHaveText('已归档');
  await expect(page).toHaveTitle('收集箱');
  await sidebar.getByRole('button', { name: /^已整理/ }).click();
  await expect(page).toHaveURL(/organizationState=organized/);
  const kinds = sidebar.getByRole('radiogroup', { name: '按种类筛选' });
  await kinds.getByRole('radio', { name: '链接', exact: true }).click();
  await expect(kinds.getByRole('radio', { name: '链接', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page).toHaveURL(/kind=link/);
  const sources = sidebar.getByRole('radiogroup', { name: '按来源筛选' });
  await sources.getByRole('radio', { name: 'CLI', exact: true }).click();
  await expect(page).toHaveURL(/source=cli/);
  await sidebar.getByRole('button', { name: '收集回收站', exact: true }).click();
  await expect(page).toHaveURL(/trashed=true/);
  await expect(sidebar.getByRole('button', { name: '收集回收站', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('composition leaves the URL unchanged and unsaved detail blocks sidebar navigation', async ({ page }) => {
  await login(page);
  const search = page.getByRole('searchbox', { name: '搜索收集', exact: true });
  const initialURL = page.url();
  await search.dispatchEvent('compositionstart');
  await search.fill('收集箱组合输入');
  await expect(page).toHaveURL(initialURL);
  await search.dispatchEvent('compositionend', { data: '收集箱组合输入' });
  await expect.poll(() => new URL(page.url()).searchParams.get('query')).toBe('收集箱组合输入');

  const id = await page.evaluate(async title => {
    const modulePath = '/src/features/auth/auth-client.ts';
    const { authenticatedFetch } = await import(modulePath);
    const response = await authenticatedFetch('/api/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientOperationId: crypto.randomUUID(),
        rawText: title,
        userTitle: title,
        source: 'web',
        assetIds: [],
      }),
    });
    if (!response.ok) throw new Error('Cannot seed inbox departure test');
    return (await response.json()).data.id as string;
  }, `收集箱-侧栏验证-${Date.now()}`);
  try {
    await page.goto(`/captures/${id}`);
    await page.getByLabel('编辑标题和备注', { exact: true }).click();
    await page.getByRole('textbox', { name: '我的标题', exact: true }).fill('尚未保存的侧栏验证');
    await page.getByRole('searchbox', { name: '搜索收集', exact: true }).fill('拒绝搜索切换');
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(page.getByRole('searchbox', { name: '搜索收集', exact: true })).toHaveValue('');

    await page
      .getByRole('navigation', { name: '收集箱筛选' })
      .getByRole('button', { name: /^已整理/ })
      .click();
    await page.getByRole('button', { name: '继续编辑', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/captures/${id}$`));
    await expect(page.getByRole('textbox', { name: '我的标题', exact: true })).toHaveValue('尚未保存的侧栏验证');
    await page
      .getByRole('navigation', { name: '收集箱筛选' })
      .getByRole('button', { name: /^已整理/ })
      .click();
    await page.getByRole('button', { name: '仍然离开', exact: true }).click();
    await expect(page).toHaveURL(/\/captures\?organizationState=organized$/);
  } finally {
    const cleaned = await page.evaluate(async captureId => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      const response = await authenticatedFetch(`/api/v1/captures/${captureId}`);
      if (!response.ok) return false;
      const { data } = await response.json();
      return (
        await authenticatedFetch(`/api/v1/captures/${captureId}/trash`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseRevision: data.revision }),
        })
      ).ok;
    }, id);
    expect(cleaned, 'Only the fixture created by this inbox test is moved to trash').toBe(true);
  }
});

test('collection portal focuses on opening and preserves its form across panel breakpoints', async ({ page }) => {
  await page.goto('/tests/e2e/fixtures/collection-panel.html');
  await page.getByRole('button', { name: '打开收集详情', exact: true }).click();
  const input = page.getByRole('textbox', { name: '收集面板草稿', exact: true });
  await expect(input).toBeFocused();
  await input.fill('跨断点保留的收集草稿');
  const original = await input.elementHandle();
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.getByRole('dialog', { name: '收集详情', exact: true })).toBeVisible();
  await expect(input).toHaveValue('跨断点保留的收集草稿');
  expect(await original!.evaluate(node => node === document.querySelector('[aria-label="收集面板草稿"]'))).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('dialog', { name: '收集详情', exact: true })).toBeHidden();
  await expect(input).toHaveValue('跨断点保留的收集草稿');
  expect(await original!.evaluate(node => node === document.querySelector('[aria-label="收集面板草稿"]'))).toBe(true);
  await page.getByRole('button', { name: '关闭收集详情', exact: true }).click();
  await expect(input).toBeHidden();
});

async function settleVisuals(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          animation =>
            animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime),
        )
        .map(animation => animation.finished.catch(() => undefined)),
    ),
  );
}

test('quick capture shares a durable draft, fences IME, retries focus and matches list layouts', async ({ page }) => {
  await login(page);
  const created: string[] = [];
  const prefix = `收集箱验证 ${Date.now()}`;
  const quick = page.getByRole('textbox', { name: '快速收集', exact: true });
  const createResponse = () =>
    page.waitForResponse(
      response => new URL(response.url()).pathname === '/api/v1/captures' && response.request().method() === 'POST',
    );
  try {
    await expect(quick).toBeEnabled();
    await quick.fill(`${prefix} 共享草稿`);
    await page.getByRole('button', { name: '添加图片或文件', exact: true }).click();
    const composer = page.getByRole('dialog', { name: '收集', exact: true });
    await expect(composer.getByRole('textbox', { name: '收集内容', exact: true })).toHaveValue(`${prefix} 共享草稿`);
    await composer.getByRole('textbox', { name: '收集内容', exact: true }).fill(`${prefix} 对话框留下的正文`);
    await composer.getByRole('button', { name: '关闭收集', exact: true }).click();
    await page.getByRole('button', { name: '保留草稿并关闭', exact: true }).click();
    await expect(composer).toBeHidden();
    await expect(quick).toHaveValue(`${prefix} 对话框留下的正文`);
    await expect(page.getByRole('button', { name: '添加图片或文件', exact: true })).toBeFocused();
    await quick.fill(`${prefix} 输入法保护`);
    const posted: string[] = [];
    const observe = (request: import('@playwright/test').Request) => {
      if (new URL(request.url()).pathname === '/api/v1/captures' && request.method() === 'POST')
        posted.push(request.url());
    };
    page.on('request', observe);
    await quick.press('Shift+Enter');
    await expect(quick).toHaveValue(`${prefix} 输入法保护\n`);
    await quick.dispatchEvent('compositionstart');
    await quick.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
    await quick.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229 });
    await quick.dispatchEvent('compositionend');
    // Wait past the local checkpoint debounce; no create may be triggered by composition.
    await expect
      .poll(() =>
        quick.evaluate(async input => {
          const storePath = '/src/features/captures/capture-store.ts';
          const { CaptureStore } = await import(storePath);
          const storagePath = '/src/platform/storage-scope.ts';
          const { platformStorageName } = await import(storagePath);
          const authPath = '/src/features/auth/auth-client.ts';
          const { authenticatedFetch } = await import(authPath);
          const me = await (await authenticatedFetch('/api/v1/auth/me')).json();
          const store = new CaptureStore(platformStorageName('dontskb-backend-capture-drafts-v1'), {
            userId: me.data.id,
          });
          try {
            return (await store.latest())?.rawText === (input as HTMLTextAreaElement).value;
          } finally {
            store.close();
          }
        }),
      )
      .toBe(true);
    expect(posted).toHaveLength(0);
    page.off('request', observe);
    for (const [index, content] of [
      `${prefix} 想法：按问题组织阅读笔记`,
      `${prefix} 摘录：让零散材料逐步形成文章`,
    ].entries()) {
      await quick.fill(content);
      const response = createResponse();
      await quick.press('Enter');
      const receipt = await (await response).json();
      expect(receipt.code).toBe('success');
      created.push(receipt.data.id);
      await expect(quick).toHaveValue('');
      await expect(page.getByText('已收集', { exact: true })).toBeVisible();
      await expect(quick).toBeFocused();
      await expect(page.locator('[data-capture-id]').first()).toHaveAttribute('data-capture-id', receipt.data.id);
      expect(created).toHaveLength(index + 1);
    }
    const refresh = page.getByRole('button', { name: /有新内容，点击刷新|内容有更新，点击刷新/ });
    if (await refresh.isVisible()) await refresh.click();
    await expect(page.getByRole('link', { name: `打开卡片：${prefix} 想法：按问题组织阅读笔记` })).toBeVisible();
    await quick.fill('');
    await expect(page.getByText('已收集', { exact: true })).toBeHidden();
    await page.mouse.move(0, 0);
    await settleVisuals(page);
    const mainBounds = await page.getByRole('main').boundingBox();
    const quickBounds = await quick.locator('xpath=../..').boundingBox();
    expect(Math.round(quickBounds!.x - mainBounds!.x)).toBe(18);
    await page.screenshot({ scale: 'css', path: `${shots}/inbox-list-light-1280.png` });
    const checkbox = page.getByRole('checkbox', { name: `选择：${prefix} 想法：按问题组织阅读笔记`, exact: true });
    await expect(checkbox).toHaveCSS('opacity', '0');
    await checkbox.locator('xpath=..').hover();
    await expect(checkbox).toHaveCSS('opacity', '1');
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await page.mouse.move(0, 0);
    await settleVisuals(page);
    await page.screenshot({ scale: 'css', path: `${shots}/inbox-list-dark-1280.png` });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(quick).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.mouse.move(0, 0);
    await settleVisuals(page);
    await page.screenshot({ scale: 'css', path: `${shots}/inbox-list-light-375.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/captures?organizationState=archived');
    await expect(quick).toHaveCount(0);
    await page.goto('/captures?trashed=true');
    await expect(quick).toHaveCount(0);
  } finally {
    const cleaned = await page.evaluate(async ids => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      return Promise.all(
        ids.map(async id => {
          const response = await authenticatedFetch(`/api/v1/captures/${id}`);
          if (!response.ok) return false;
          const { data } = await response.json();
          return (
            await authenticatedFetch(`/api/v1/captures/${id}/trash`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: data.revision }),
            })
          ).ok;
        }),
      );
    }, created);
    expect(cleaned).toEqual(created.map(() => true));
  }
});

test('batch bar stays in the content surface and merge reviews ordered materials before confirmation', async ({
  page,
}) => {
  page.setDefaultTimeout(10_000);
  await login(page);
  const prefix = `收集箱-批量-${Date.now()}`;
  const ids = await page.evaluate(async title => {
    const path = '/src/features/auth/auth-client.ts';
    const { authenticatedFetch } = await import(path);
    const ids: string[] = [];
    for (const suffix of ['阅读笔记', '原始摘录']) {
      const response = await authenticatedFetch('/api/v1/captures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientOperationId: crypto.randomUUID(),
          rawText: `${title} ${suffix}\n保留原始内容供整理预览。`,
          userTitle: `${title} ${suffix}`,
          source: 'web',
          assetIds: [],
        }),
      });
      if (!response.ok) throw new Error('Cannot seed inbox batch test');
      ids.push((await response.json()).data.id);
    }
    return ids;
  }, prefix);
  try {
    await page.goto(`/captures?query=${encodeURIComponent(prefix)}`);
    const first = page.getByRole('checkbox', { name: `选择：${prefix} 阅读笔记`, exact: true });
    const second = page.getByRole('checkbox', { name: `选择：${prefix} 原始摘录`, exact: true });
    await first.focus();
    await first.check();
    await second.check();
    const bar = page.getByRole('group', { name: '批量整理操作' });
    await expect(bar.getByText('已选 2 张', { exact: true })).toBeVisible();
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-batch-light-1280.png`, scale: 'css' });
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(bar).toBeInViewport();
    const bounds = await bar.boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(359);
    const main = await page.getByRole('main').boundingBox();
    expect(Math.abs(main!.y + main!.height - bounds!.y - bounds!.height - 16)).toBeLessThanOrEqual(2);
    await expect(bar.getByRole('button', { name: '合并成新文章' })).toBeVisible();
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-batch-light-375.png`, scale: 'css' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await bar.getByRole('button', { name: '合并成新文章', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '整理材料', exact: true });
    await expect(dialog).toBeVisible();
    const title = dialog.getByRole('textbox', { name: '整理页面标题', exact: true });
    await title.fill(`${prefix} 合并草稿`);
    await title.dispatchEvent('compositionstart');
    await title.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
    await title.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229 });
    await expect(dialog.getByRole('heading', { name: '整理材料' })).toBeVisible();
    await title.dispatchEvent('compositionend');
    await dialog.getByRole('button', { name: `下移 ${prefix} 阅读笔记`, exact: true }).click();
    await expect(dialog.getByRole('listitem').first()).toContainText('原始摘录');
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-batch-materials-1280.png`, scale: 'css' });
    await dialog.getByRole('button', { name: '生成预览', exact: true }).click();
    const review = page.getByRole('dialog', { name: '确认整理页', exact: true });
    await expect(review.getByRole('button', { name: '确认生成页面', exact: true })).toBeEnabled();
    await expect(review.getByText(/保留原始内容供整理预览/).first()).toBeVisible();
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-batch-preview-1280.png`, scale: 'css' });
    await page.screenshot({ path: `${shots}/inbox-merge-dialog.png`, scale: 'css' });
    // Never confirm a merge or append against the shared owner account.
    await review.getByRole('button', { name: '返回调整', exact: true }).click();
    await page.getByRole('dialog', { name: '整理材料' }).getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '继续整理', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '整理材料' })).toBeVisible();
    await page.getByRole('dialog', { name: '整理材料' }).getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '放弃并离开', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '整理材料' })).toBeHidden();
    await expect(bar).toBeHidden();
    await first.check();
    await first.press('Escape');
    await expect(bar).toBeHidden();
    await expect(first).toBeFocused();
  } finally {
    const cleaned = await page.evaluate(async captureIds => {
      const path = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(path);
      return Promise.all(
        captureIds.map(async id => {
          const response = await authenticatedFetch(`/api/v1/captures/${id}`);
          if (!response.ok) return false;
          const { data } = await response.json();
          return (
            await authenticatedFetch(`/api/v1/captures/${id}/trash`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ baseRevision: data.revision }),
            })
          ).ok;
        }),
      );
    }, ids);
    expect(cleaned).toEqual(ids.map(() => true));
  }
});

test.describe('detail panel and full-page acceptance', () => {
  const prefix = `收集箱验证 ${Date.now()}`;
  let ids: string[] = [];
  let storage: { name: string; value: string }[] = [];
  async function restoreAuth(page: Page, expectSeed = true) {
    await page.addInitScript(
      ({ entries, origin }) => {
        if (location.origin === origin) for (const { name, value } of entries) localStorage.setItem(name, value);
      },
      { entries: storage, origin: new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5175').origin },
    );
    await page.goto(`/captures?query=${encodeURIComponent(prefix)}`);
    if (expectSeed)
      await expect(page.getByRole('link', { name: `打开卡片：${prefix} 想法`, exact: true })).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
    });
  }
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    try {
      await login(page);
      storage = (await page.context().storageState()).origins.flatMap(origin =>
        origin.localStorage.filter(item => item.name.startsWith('dontskb:backend:session:v1:')),
      );
      ids = [];
      for (const [name, text] of [
        ['想法', '按问题整理读书笔记。'],
        ['链接', 'https://example.com/two-systems'],
        ['摘录', '人在估计数值时会受到先前信息的影响。'],
      ]) {
        const id = await page.evaluate(
          async ({ title, text }) => {
            const path = '/src/features/auth/auth-client.ts';
            const { authenticatedFetch } = await import(path);
            const response = await authenticatedFetch('/api/v1/captures', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                clientOperationId: crypto.randomUUID(),
                userTitle: title,
                rawText: text,
                source: 'web',
                assetIds: [],
              }),
            });
            if (!response.ok) throw new Error('Cannot seed inbox detail acceptance');
            return (await response.json()).data.id as string;
          },
          { title: `${prefix} ${name}`, text },
        );
        ids.push(id);
      }
    } finally {
      await page.close();
    }
  });
  test.afterAll(async ({ browser }) => {
    if (!ids.length) return;
    const page = await browser.newPage();
    try {
      await restoreAuth(page, false);
      const cleaned = await page.evaluate(async ids => {
        const path = '/src/features/auth/auth-client.ts';
        const { authenticatedFetch } = await import(path);
        return Promise.all(
          ids.map(async id => {
            const response = await authenticatedFetch(`/api/v1/captures/${id}`);
            if (!response.ok) return false;
            const { data } = await response.json();
            if (data.trashedAt) return true;
            return (
              await authenticatedFetch(`/api/v1/captures/${id}/trash`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseRevision: data.revision }),
              })
            ).ok;
          }),
        );
      }, ids);
      expect(cleaned).toEqual(ids.map(() => true));
    } finally {
      await page.close();
    }
  });
  test('opens a 340px panel alongside selected cards, restores focus and supports modal close', async ({ page }) => {
    await restoreAuth(page);
    await page.getByRole('checkbox', { name: `选择：${prefix} 想法`, exact: true }).check();
    await page.getByRole('checkbox', { name: `选择：${prefix} 链接`, exact: true }).check();
    const card = page.getByRole('link', { name: `打开卡片：${prefix} 链接`, exact: true });
    const original = await card.elementHandle();
    await card.click();
    const panel = page.getByRole('complementary', { name: '收集详情', exact: true });
    await expect(panel).toBeVisible();
    await expect(card).toBeVisible();
    expect(await original!.evaluate(node => node.isConnected)).toBe(true);
    await expect.poll(async () => (await panel.boundingBox())!.width).toBe(340);
    await expect(page.getByRole('group', { name: '批量整理操作' })).toContainText('已选 2 张');
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-light.png`, scale: 'css' });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-dark.png`, scale: 'css' });
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(card).toBeFocused();
    await card.click();
    await page.getByLabel('编辑标题和备注', { exact: true }).click();
    const note = page.getByRole('textbox', { name: '我的备注', exact: true });
    await note.fill('跨断点的未保存备注');
    const inputNode = await note.elementHandle();
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(note).toHaveValue('跨断点的未保存备注');
    expect(await inputNode!.evaluate(node => node.isConnected)).toBe(true);
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(note).toHaveValue('跨断点的未保存备注');
    const sheet = page.getByRole('dialog', { name: '收集详情', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(':scope > [data-slot=sheet-close]')).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-slot="sheet-content"]'))))
      .toBe(true);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '继续编辑', exact: true }).click({ timeout: 10000 });
    await expect(page.getByRole('dialog', { name: '卡片修改尚未保存', exact: true })).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[aria-label="卡片详情"]'))))
      .toBe(true);
    await expect(note).toHaveValue('跨断点的未保存备注');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '仍然离开', exact: true }).click({ timeout: 10000 });
    await expect(sheet).toBeHidden();
    await expect(card).toBeFocused();
    await card.click();
    await expect(sheet).toBeVisible();
    await page.mouse.click(20, 400);
    await expect(sheet).toBeHidden();
    await expect(card).toBeFocused();
    await page.goto(`/captures/${ids[0]}`);
    await expect(page.getByRole('complementary', { name: '收集详情', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '整理成文章', exact: true }).click();
    const single = page.getByRole('dialog', { name: '整理成页面', exact: true });
    await expect(single).toBeVisible();
    await single.getByRole('button', { name: '生成预览', exact: true }).click();
    await expect(single.getByRole('button', { name: '创建页面', exact: true })).toBeEnabled();
    await single.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '放弃并离开', exact: true }).click();
    await expect(single).toBeHidden();
    await page.getByRole('button', { name: '追加到…', exact: true }).click();
    const append = page.getByRole('dialog', { name: '追加到文章', exact: true });
    await expect(append).toBeVisible();
    await expect(page.locator('[aria-label="批量整理操作"]')).toContainText('已选 1 张');
    await append.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(append).toBeHidden();
  });
  test('375px returns to the retained list scroll and focus', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 400 });
    await restoreAuth(page);
    const main = page.getByRole('main');
    await main.evaluate(el => {
      el.scrollTop = el.scrollHeight;
    });
    const card = page.getByRole('link', { name: `打开卡片：${prefix} 想法`, exact: true });
    await card.scrollIntoViewIfNeeded();
    const top = await main.evaluate(el => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await card.click();
    await expect(card).toBeHidden();
    await expect(page.getByRole('button', { name: '返回收集箱', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 800 });
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-mobile-detail.png`, scale: 'css' });
    await page.setViewportSize({ width: 375, height: 400 });
    await page.getByRole('button', { name: '返回收集箱', exact: true }).click();
    await expect(card).toBeFocused();
    await expect.poll(() => main.evaluate(el => el.scrollTop)).toBe(top);
    await page.setViewportSize({ width: 375, height: 800 });
    await settleVisuals(page);
    await page.screenshot({ path: `${shots}/inbox-mobile.png`, scale: 'css' });
  });
});
