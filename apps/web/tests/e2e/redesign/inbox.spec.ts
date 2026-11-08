import { expect, test, type Page } from '@playwright/test';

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
  const sidebar = page.getByRole('navigation', { name: '收集箱筛选' });
  await expect(sidebar.getByRole('button', { name: /^未整理 \d+$/ })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: /^已整理 \d+$/ })).toBeVisible();
  await expect(sidebar.getByRole('button', { name: /^已归档 \d+$/ })).toBeVisible();
  await page.screenshot({ path: `${shots}/inbox-sidebar-light-1280.png` });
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
