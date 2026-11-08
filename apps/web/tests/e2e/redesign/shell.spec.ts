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
const fixtureTitle = `外壳验证 ${Date.now()}`;
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await login(page);
  authStorage = (await page.context().storageState()).origins.flatMap(origin =>
    origin.localStorage.filter(item => item.name.startsWith('dontskb:backend:session:v1:')),
  );
  fixtureId = await page.evaluate(async title => {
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
          editor: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: crypto.randomUUID() } }] },
        },
      }),
    });
    if (!response.ok) throw new Error('Cannot seed shell test document');
    return (await response.json()).data.id as string;
  }, fixtureTitle);
  await page.close();
});
test.afterAll(async ({ browser }) => {
  if (!fixtureId) return;
  const page = await browser.newPage();
  await restoreAuth(page);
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
  }, fixtureId);
  expect(cleaned, 'Trash only the document created by this suite').toBe(true);
  await page.close();
});
test.beforeEach(async ({ page }) => {
  await restoreAuth(page);
});
async function openDocument(page: Page) {
  const row = page.getByRole('tree', { name: '工作区页面' }).getByRole('treeitem', { name: fixtureTitle, exact: true });
  await expect(row).toBeVisible();
  await row.locator('.page-link').click();
  await expect(page.getByRole('textbox', { name: '正文编辑器', exact: true })).toBeVisible();
  return fixtureTitle;
}
test('home at 1280px has a 232px sidebar and light/dark surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('heading', { name: /早上好|下午好|晚上好/ })).toBeVisible();
  const nav = page.getByRole('navigation', { name: '主导航', exact: true });
  await expect(nav.getByRole('link', { name: '知识库', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: '设置', exact: true })).toHaveCount(0);
  expect((await nav.locator('..').locator('..').boundingBox())!.width).toBeCloseTo(232, 0);
  const create = page.locator('main').getByRole('button', { name: '新建页面', exact: true }).first();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'light';
  });
  await expect(create).toHaveCSS('background-color', 'rgb(63, 122, 94)');
  await page.screenshot({ path: `${shots}/shell-home-light.png` });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect(create).toHaveCSS('background-color', 'rgb(124, 196, 160)');
  await page.screenshot({ path: `${shots}/shell-home-dark.png` });
});
test('document details share the right slot with Agent and Escape keeps the docked panel', async ({ page }) => {
  await openDocument(page);
  await page.keyboard.press('ControlOrMeta+Shift+i');
  const details = page.getByRole('complementary', { name: '页面详情', exact: true });
  await expect(details).toBeVisible();
  await expect.poll(async () => (await details.boundingBox())!.width).toBeCloseTo(340, 0);
  await page.keyboard.press('Escape');
  await expect(details).toBeVisible();
  await page.screenshot({ path: `${shots}/shell-document-details.png` });
  if (await page.getByRole('button', { name: '与 Agent 讨论这篇文章', exact: true }).count()) {
    await page.keyboard.press('ControlOrMeta+j');
    await expect(details).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Agent', exact: true })).toBeVisible();
  }
});
test('command palette searches pages and opens settings', async ({ page }) => {
  const title = await openDocument(page);
  expect(title.length).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('ControlOrMeta+k');
  const command = page.getByRole('dialog', { name: '命令面板' });
  await command.getByRole('combobox').fill(title.slice(0, 2));
  const result = command.getByRole('option').filter({ hasText: title }).first();
  await expect(result).toBeVisible();
  await result.focus();
  await page.screenshot({ path: `${shots}/shell-command.png` });
  await page.keyboard.press('Enter');
  await expect(command).toHaveCount(0);
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await command.getByRole('combobox').fill('设置');
  await expect(command.getByRole('option', { name: '设置', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings/);
});
test('sidebar shortcut collapses and the content trigger restores it', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+\\');
  const restore = page.getByRole('button', { name: '展开侧栏', exact: true });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(page.getByRole('button', { name: '折叠侧栏', exact: true })).toBeVisible();
});
test('1000px details are modal and restore the details trigger', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await openDocument(page);
  const trigger = page.getByRole('button', { name: '展开页面详情', exact: true });
  await trigger.focus();
  await page.keyboard.press('ControlOrMeta+Shift+i');
  await expect(page.getByRole('dialog', { name: '页面详情', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '页面详情', exact: true })).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
test('mobile home and drawer contain focus, inert the background and fit the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('navigation', { name: '主导航', exact: true })).toBeVisible();
  await page.screenshot({ path: `${shots}/shell-mobile-home.png` });
  const trigger = page.getByRole('button', { name: '打开侧栏', exact: true });
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: '侧栏导航', exact: true });
  await expect(drawer).toBeVisible();
  expect(await page.locator('.workspace-main').evaluate(el => Boolean(el.closest('[inert]')))).toBe(true);
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press(i < 15 ? 'Tab' : 'Shift+Tab');
    expect(await drawer.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.screenshot({ path: `${shots}/shell-mobile-drawer.png` });
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('reduced motion removes sidebar transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sidebar = page
    .getByRole('navigation', { name: '主导航', exact: true, includeHidden: true })
    .locator('..')
    .locator('..')
    .locator('..')
    .locator('..');
  await page.keyboard.press('ControlOrMeta+\\');
  await expect(sidebar).toHaveCSS('transition-duration', '0s');
});
