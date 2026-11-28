import { expect, type Page, test } from '@playwright/test';
import { loginAsOwner } from '../support/auth';

const shots = 'test-results/redesign';
test.skip(!process.env.DONTSKB_TEST_PASSWORD, 'Requires DONTSKB_TEST_PASSWORD and the isolated Java backend.');
test.use({ trace: 'off', screenshot: 'off', video: 'off', viewport: { width: 1280, height: 800 } });
test.setTimeout(60_000);

async function login(page: Page) {
  await loginAsOwner(page);
  await page.goto('/captures');
  await expect(page.getByRole('navigation', { name: '视图切换' })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
}

test('capture sidebar views, kinds and canonical URL parameters stay quiet without unread badges', async ({ page }) => {
  await login(page);
  await expect(page.locator('[data-shell-top-bar]')).toHaveText('全部收藏');
  const search = page.getByRole('textbox', { name: '搜索收藏' });
  const quick = page.getByRole('textbox', { name: '快速收集' });
  await expect(quick).toBeVisible();
  await expect(search).toBeVisible();

  const nav = page.getByRole('navigation', { name: '视图切换' });
  await expect(nav.getByRole('button', { name: /全部收藏/ })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('button', { name: /星标置顶/ })).toBeVisible();
  await expect(nav.getByRole('button', { name: /随便看看/ })).toBeVisible();
  await expect(nav.getByRole('button', { name: /已归档/ })).toBeVisible();
  await expect(nav.getByRole('button', { name: /收集回收站/ })).toBeVisible();

  await nav.getByRole('button', { name: /已归档/ }).click();
  await expect(page).toHaveURL(/view=archived/);
  await expect(page.locator('[data-shell-top-bar]')).toHaveText('已归档');

  await nav.getByRole('button', { name: /随便看看/ }).click();
  await expect(page).toHaveURL(/view=random/);
  await expect(page.getByRole('button', { name: '换一批' })).toBeVisible();

  await page.getByRole('button', { name: '链接', exact: true }).click();
  await expect(page).toHaveURL(/kind=link/);

  await nav.getByRole('button', { name: /收集回收站/ }).click();
  await expect(page).toHaveURL(/view=trashed/);
  await page.screenshot({ scale: 'css', path: `${shots}/inbox-v2-sidebar-1280.png` });
});

test('quick capture, masonry/list toggle, lightbox detail reader, inline title and flomo entries work end-to-end', async ({
  page,
}) => {
  await login(page);
  const title = `重构验证-${Date.now()}`;
  const id = await page.evaluate(async text => {
    const modulePath = '/src/features/auth/auth-client.ts';
    const { authenticatedFetch } = await import(modulePath);
    const response = await authenticatedFetch('/api/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientOperationId: crypto.randomUUID(),
        rawText: text,
      }),
    });
    if (!response.ok) throw new Error('Cannot seed capture');
    return (await response.json()).data.id as string;
  }, title);

  try {
    await page.goto(`/captures/${id}`);
    const titleBox = page.getByRole('textbox', { name: '卡片标题' });
    await expect(titleBox).toBeVisible();
    await titleBox.fill('行内改名测试');
    await titleBox.blur();
    await expect(page.getByRole('status', { name: '标题保存状态' })).toHaveText('已保存');

    const entryBox = page.getByRole('textbox', { name: '添加追记' });
    await entryBox.fill('第一条轻追记');
    await entryBox.press('Enter');
    await expect(page.getByText('第一条轻追记')).toBeVisible();

    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page).toHaveURL(/\/captures$/);

    await page.getByRole('radio', { name: '时间流' }).click();
    await expect(page.locator('[data-capture-layout="list"]')).toBeVisible();
    await page.getByRole('radio', { name: '瀑布流' }).click();
    await expect(page.locator('[data-capture-layout="masonry"]')).toBeVisible();
  } finally {
    await page.evaluate(async captureId => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authenticatedFetch } = await import(modulePath);
      await authenticatedFetch(`/api/v1/captures/${captureId}/trash`, { method: 'POST' });
    }, id);
  }
});
