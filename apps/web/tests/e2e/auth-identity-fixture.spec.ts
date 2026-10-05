import { expect, type Page, test } from '@playwright/test';

// Actual app, storage events, Web Locks and IndexedDB; all HTTP is local fixture data.
test.use({ trace: 'off' });

test('separates two direct logins while keeping refresh rotation and each owner draft intact', async ({
  context,
  page,
}) => {
  let sequence = 0;
  const refreshOwners = new Map<string, string>();
  const accessOwners = new Map<string, string>();
  const writes: { owner: string; body: { rawText: string } }[] = [];
  const pair = (owner: string) => {
    const id = ++sequence;
    const accessToken = `fixture-access-${id}`;
    const refreshToken = `fixture-refresh-${id}`;
    accessOwners.set(accessToken, owner);
    refreshOwners.set(refreshToken, owner);
    return { tokenType: 'Bearer', accessToken, refreshToken, expiresIn: 900, refreshExpiresAt: '2099-01-01T00:00:00Z' };
  };
  await context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const credential = request.headers().authorization?.replace('Bearer ', '') ?? '';
    if (path === '/api/v1/auth/login') {
      await route.fulfill({ json: pair(request.postDataJSON().email === 'a@example.test' ? 'a' : 'b') });
      return;
    }
    if (path === '/api/v1/auth/refresh') {
      const owner = refreshOwners.get(credential);
      if (!owner) {
        await route.fulfill({ status: 401, json: {} });
        return;
      }
      refreshOwners.delete(credential);
      await route.fulfill({ json: pair(owner) });
      return;
    }
    const owner = accessOwners.get(credential);
    if (!owner) {
      await route.fulfill({ status: 401, json: {} });
      return;
    }
    if (path === '/api/v1/auth/me') {
      await route.fulfill({ json: { userId: owner, workspaceId: `workspace-${owner}` } });
      return;
    }
    if (path === '/api/v1/captures' && request.method() === 'POST') {
      writes.push({ owner, body: request.postDataJSON() });
      await route.fulfill({
        json: {
          captureId: 'new',
          revision: 1,
          previewStatus: 'pending',
          duplicateUrl: false,
          webPath: '/captures/new',
        },
      });
      return;
    }
    if (path === '/api/v1/captures/new') {
      await route.fulfill({ status: 404, json: {} });
      return;
    }
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  const login = async (target: Page, email: string) => {
    await target.goto('/login?redirect=%2Fcaptures');
    await target.getByLabel('邮箱').fill(email);
    await target.getByLabel('密码', { exact: true }).fill('fixture-only-password');
    await target.getByRole('button', { name: '登录', exact: true }).click();
    await target.waitForURL(url => url.pathname !== '/login');
    await target.goto('/captures');
    await expect(target.getByRole('button', { name: '新建收集', exact: true })).toBeVisible();
  };
  const compose = async (target: Page) => {
    await target.getByRole('button', { name: '新建收集', exact: true }).click();
    return target.getByRole('textbox', { name: '收集内容' });
  };
  await login(page, 'a@example.test');
  const inputA = await compose(page);
  await inputA.fill('A 的私有草稿');
  // Read native IndexedDB to prove a durable checkpoint before changing identity.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('dontskb-capture-drafts');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const rows = await new Promise<{ rawText: string }[]>((resolve, reject) => {
          const request = db.transaction('drafts').objectStore('drafts').getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return rows.some(row => row.rawText === 'A 的私有草稿');
      }),
    )
    .toBe(true);
  const other = await context.newPage();
  await other.goto('/captures'); // Rotates A's refresh credential in a real second tab.
  await expect(other.getByRole('button', { name: '新建收集', exact: true })).toBeVisible();
  await expect(inputA).toHaveValue('A 的私有草稿');
  await login(other, 'b@example.test'); // Direct /login, with no intervening logout.
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
  await expect(inputA).toHaveCount(0);
  const inputB = await compose(other);
  await expect(inputB).toHaveValue('');
  await inputB.fill('B 的新内容');
  await other.getByRole('button', { name: '保存', exact: true }).click();
  await expect(other.getByRole('button', { name: '已保存', exact: true })).toBeVisible();
  expect(writes).toEqual([{ owner: 'b', body: expect.objectContaining({ rawText: 'B 的新内容' }) }]);
  await login(page, 'a@example.test');
  await expect(await compose(page)).toHaveValue('A 的私有草稿');
});

test('upgrades one legacy credential across two new tabs without hiding a later replacement login', async ({
  context,
  page,
}) => {
  let currentRefresh = 'fixture-legacy-refresh';
  let rotations = 0;
  await context.route('**/auth-legacy-fixture', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Auth session fixture</title>' }),
  );
  await context.route('**/api/v1/auth/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/refresh') && route.request().headers().authorization !== `Bearer ${currentRefresh}`) {
      await route.fulfill({ status: 401, json: {} });
      return;
    }
    if (path.endsWith('/refresh')) rotations++;
    currentRefresh = `fixture-rotated-${rotations}`;
    await route.fulfill({
      json: {
        tokenType: 'Bearer',
        accessToken: `fixture-access-${rotations}`,
        expiresIn: 900,
        refreshToken: currentRefresh,
        refreshExpiresAt: '2099-01-01T00:00:00Z',
      },
    });
  });
  type Harness = Window & {
    fixtureSession: import('../../src/features/auth/auth-session').AuthSession;
    fixtureEvents: string[];
  };
  const loadSession = async (target: Page) =>
    target.evaluate(async () => {
      const modulePath = '/src/features/auth/auth-client.ts';
      const { authSession } = await import(modulePath);
      const harness = window as unknown as Harness;
      harness.fixtureSession = authSession;
      harness.fixtureEvents = [];
      authSession.subscribe((event: string) => harness.fixtureEvents.push(event));
    });
  await page.goto('/auth-legacy-fixture');
  await page.evaluate(() =>
    localStorage.setItem(
      'dontskb:auth:refresh:v1',
      JSON.stringify({ refreshToken: 'fixture-legacy-refresh', refreshExpiresAt: '2099-01-01T00:00:00Z' }),
    ),
  );
  await loadSession(page);
  const other = await context.newPage();
  await other.goto('/auth-legacy-fixture');
  await loadSession(other);
  expect(
    await Promise.all([
      page.evaluate(() => (window as unknown as Harness).fixtureSession.hasSession()),
      other.evaluate(() => (window as unknown as Harness).fixtureSession.hasSession()),
    ]),
  ).toEqual([true, true]);
  expect(rotations).toBe(2);
  for (const target of [page, other]) {
    expect(await target.evaluate(() => (window as unknown as Harness).fixtureEvents)).not.toContain('signed-out');
    expect(await target.evaluate(() => (window as unknown as Harness).fixtureSession.createSessionGuard()())).toBe(
      true,
    );
  }
  await other.evaluate(() =>
    (window as unknown as Harness).fixtureSession.signIn('b@example.test', 'fixture-password'),
  );
  await expect.poll(() => page.evaluate(() => (window as unknown as Harness).fixtureEvents)).toContain('signed-out');
  expect(await page.evaluate(() => (window as unknown as Harness).fixtureSession.hasSession())).toBe(false);
  expect(await other.evaluate(() => (window as unknown as Harness).fixtureSession.hasSession())).toBe(true);
});
